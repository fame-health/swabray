use crate::models::{RentalBranch, RentalCategory, User};
use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;

#[derive(db::FromRow)]
struct Data {
    #[db(json)]
    data: serde_json::Value,
}

#[laravel::query]
pub struct Search {
    tab: Option<String>,
    q: Option<String>,
    filter: Option<String>,
    page: Option<u32>,
}

pub async fn index(Authenticated(user): Authenticated<User>, Query(input): Query<Search>) -> laravel::Result<Page> {
    let id = user.id;
    let now = laravel::now().timestamp().as_millisecond();
    let manager = user.manages_rentals();
    let operator = user.handles_rentals();
    let branch = user.staff_branch_id.filter(|_| user.role == "staff");
    let customer = user.role == "customer";
    let tab = match input.tab.as_deref() {
        Some("unit") if operator => "unit",
        Some("akun") if manager => "akun",
        Some("aktivitas") if manager => "aktivitas",
        Some("harga") if manager => "harga",
        Some("tunggu") if customer => "tunggu",
        Some("pengajuan") if manager || customer => "pengajuan",
        Some("mitra") if manager || customer => "mitra",
        _ if user.role == "staff" => "unit",
        _ => "ringkasan",
    };
    let search = input.q.unwrap_or_default().trim().chars().take(100).collect::<String>();
    let filter = input.filter.unwrap_or_default();
    let page = input.page.unwrap_or(1).max(1);
    let size: i64 = if tab == "ringkasan" && customer { 5 } else { 8 };
    let offset = i64::from(page - 1) * size;
    let show_products = (manager && matches!(tab, "ringkasan" | "harga")) || (customer && tab == "mitra");
    let data=db::query!("SELECT jsonb_build_object(
        'points',CASE WHEN {customer} THEN rental_points({id},{now}) ELSE 0 END,'phone',{user.whatsapp}::text,
        'pending',(SELECT count(*) FROM rental_changes c JOIN rental_bookings b ON b.id=c.booking_id
            WHERE c.status='pending' AND ({manager} OR b.user_id={id})),
        'waitingCount',(SELECT count(*) FROM rental_waitlist w WHERE w.user_id={id} AND w.starts_at>{now}),
        'notices',(SELECT jsonb_agg(t) FROM (SELECT key,body,created_ms,count(*) OVER() AS total_rows
            FROM rental_notices WHERE {customer} AND {tab}='ringkasan' AND user_id={id}
            AND position(lower({search}) in lower(body))>0 ORDER BY created_ms DESC,key LIMIT {size} OFFSET {offset}) t),
        'waiting',(SELECT jsonb_agg(t) FROM (SELECT w.id,p.name,p.slug,p.branch_id,p.active,br.name AS branch,
            w.starts_at,w.ends_at,w.quantity,w.notified_at,count(*) OVER() AS total_rows,
            to_char(to_timestamp(w.starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta','YYYY-MM-DD') AS date,
            to_char(to_timestamp(w.starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta','HH24:MI') AS time,
            (w.ends_at-w.starts_at)/CASE WHEN p.unit='jam' THEN 3600000 ELSE 86400000 END AS duration
            FROM rental_waitlist w JOIN rental_products p ON p.id=w.product_id JOIN rental_branches br ON br.id=p.branch_id
            WHERE {tab}='tunggu' AND w.user_id={id} AND w.starts_at>{now}
            AND position(lower({search}) in lower(p.name))>0
            AND ({filter}='' OR {filter}=CASE WHEN w.notified_at IS NULL THEN 'waiting' ELSE 'notified' END)
            ORDER BY w.starts_at,w.id LIMIT {size} OFFSET {offset}) t),
        'changes',(SELECT jsonb_agg(t) FROM (SELECT c.*,u.name AS customer,p.name,count(*) OVER() AS total_rows
            FROM rental_changes c JOIN rental_bookings b ON b.id=c.booking_id
            JOIN rental_products p ON p.id=b.product_id JOIN users u ON u.id=b.user_id
            WHERE {tab}='pengajuan' AND ({manager} OR b.user_id={id})
            AND ({filter}='' OR c.status={filter}) AND position(lower({search}) in lower(p.name||' SB-'||b.id||' '||u.name))>0
            ORDER BY (c.status='pending') DESC,c.id DESC LIMIT {size} OFFSET {offset}) t),
        'vendors',(SELECT jsonb_agg(t) FROM (SELECT v.user_id,v.name,v.branch_id,v.status,count(*) OVER() AS total_rows
            FROM rental_vendors v JOIN rental_branches br ON br.id=v.branch_id
            WHERE {tab}='mitra' AND ({manager} OR v.user_id={id})
            AND (NOT {manager} OR (({filter}='' OR v.status={filter}) AND position(lower({search}) in lower(v.name||' '||br.name))>0))
            ORDER BY (v.status='pending') DESC,v.user_id DESC LIMIT {size} OFFSET CASE WHEN {manager} THEN {offset} ELSE 0 END) t),
        'units',(SELECT jsonb_agg(t) FROM (SELECT u.*,p.name,br.name AS branch,count(*) OVER() AS total_rows,
            (SELECT string_agg('SB-'||a.booking_id,', ' ORDER BY a.booking_id DESC) FROM rental_assignments a WHERE a.unit_id=u.id) AS history,
            (SELECT jsonb_agg(r ORDER BY r.id DESC) FROM rental_repairs r WHERE r.unit_id=u.id) AS repairs
            FROM rental_units u JOIN rental_products p ON p.id=u.product_id JOIN rental_branches br ON br.id=p.branch_id
            WHERE {tab}='unit' AND {operator} AND ({branch}::bigint IS NULL OR p.branch_id={branch})
            AND ({filter}='' OR {filter}=CASE WHEN u.retired THEN 'retired' WHEN u.serviced THEN 'service' ELSE 'active' END)
            AND CASE WHEN lower({search}) ~ '^u-[0-9]+$' THEN lower({search})='u-'||u.id
                ELSE position(lower({search}) in lower(p.name||' U-'||u.id||' '||br.name))>0 END
            ORDER BY u.retired,u.serviced DESC,u.id LIMIT {size} OFFSET {offset}) t),
        'products',(SELECT jsonb_agg(t) FROM (SELECT p.id,p.name,p.branch_id,p.vendor_id,v.name AS vendor_name,p.unit,p.price,p.stock,p.active,p.maintenance,
            coalesce(stats.orders,0) AS orders,coalesce(stats.income,0) AS income,coalesce(stats.usage,0) AS usage,
            coalesce((SELECT sum(r.cost-r.compensation) FROM rental_repairs r JOIN rental_units u ON u.id=r.unit_id
                WHERE u.product_id=p.id AND r.opened_at>{now}::bigint-2592000000),0) AS costs
            FROM rental_products p LEFT JOIN rental_vendors v ON v.user_id=p.vendor_id LEFT JOIN LATERAL (
                SELECT count(*) AS orders,
                    sum(round((b.amount-b.delivery_fee+ (b.unit_price*b.quantity+b.extra_rate)*b.extension_periods)::numeric
                        *l.price*l.quantity/(b.unit_price*b.quantity+b.extra_rate))) AS income,
                    round(100*sum((least(b.ends_at,{now})-greatest(b.starts_at,{now}::bigint-2592000000))*l.quantity)::numeric/
                        (2592000000*greatest(1,p.stock)),1) AS usage
                FROM rental_lines l JOIN rental_bookings b ON b.id=l.booking_id WHERE l.product_id=p.id
                    AND b.status='completed' AND b.ends_at>{now}::bigint-2592000000 AND b.starts_at<{now}
            ) stats ON true WHERE {show_products} AND ({manager} OR p.vendor_id={id}) ORDER BY income DESC,p.id) t),
        'offers',(SELECT jsonb_agg(t) FROM (
            SELECT r.id,'rate' AS kind,p.name||' · '||r.starts_on||' – '||r.ends_on||CASE WHEN r.weekend THEN ' · Sabtu/Minggu' ELSE '' END AS name,price_rule AS value
                FROM (SELECT *,price AS price_rule FROM rental_rates) r JOIN rental_products p ON p.id=r.product_id WHERE {manager} AND {tab}='harga'
            UNION ALL SELECT b.id,'bundle',b.name||' · '||p.name||' + '||e.name,b.percent FROM rental_bundles b
                JOIN rental_products p ON p.id=b.product_id JOIN rental_products e ON e.id=b.extra_id WHERE {manager} AND {tab}='harga'
            UNION ALL SELECT z.id,'zone',b.name||' · '||z.name||' · '||z.km||' km',z.km::bigint*z.per_km FROM rental_delivery_zones z
                JOIN rental_branches b ON b.id=z.branch_id WHERE {manager} AND {tab}='harga') t),
        'members',(SELECT jsonb_agg(t) FROM (SELECT u.id,u.name,u.email,u.role,u.staff_branch_id,count(*) OVER() AS total_rows,
            (SELECT jsonb_agg(jsonb_build_object('reason',reason,'since',blocked_at,'until',lifted_at) ORDER BY blocked_at DESC)
                FROM rental_blocks WHERE user_id=u.id) AS blocks
            FROM users u WHERE {tab}='akun' AND {manager} AND u.id<>{id} AND u.role<>'super_admin'
            AND ({filter}='' OR u.role={filter} OR ({filter}='blocked' AND EXISTS(
                SELECT 1 FROM rental_blocks WHERE user_id=u.id AND lifted_at IS NULL)))
            AND position(lower({search}) in lower(u.name||' '||u.email))>0 ORDER BY u.id DESC LIMIT {size} OFFSET {offset}) t),
        'activity',(SELECT jsonb_agg(t) FROM (SELECT a.id,a.booking_id,a.label,a.recorded_at,u.name,count(*) OVER() AS total_rows
            FROM rental_activity a LEFT JOIN users u ON u.id=a.actor_id WHERE {tab}='aktivitas' AND {manager} AND
            position(lower({search}) in lower(a.label||' '||coalesce(u.name,'Sistem')||' '||coalesce('SB-'||a.booking_id,'')))>0
            ORDER BY a.id DESC LIMIT {size} OFFSET {offset}) t)
        ) AS data").select_one_as::<Data>().await?.or_abort(500)?.data;
    let branches = RentalBranch::query().order_by(RentalBranch::name.asc()).get().await?;
    let categories = RentalCategory::query()
        .order_by(RentalCategory::name.asc())
        .get()
        .await?;
    Ok(inertia::render(
        "Rental",
        props! {
            account=>serde_json::json!({"name":user.name,"role":user.role}),
            data=>data,branches=>branches,categories=>categories,
            tab=>tab, query=>serde_json::json!({"page":page,"size":size,"q":search,"filter":filter})
        },
    ))
}

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Response> {
    let operator = user.handles_rentals();
    let branch = user.staff_branch_id.filter(|_| user.role == "staff");
    let data=db::query!("SELECT jsonb_build_object(
        'photos',(SELECT jsonb_agg(jsonb_build_object('kind',kind,'photo',photo,'notes',notes) ORDER BY id)
          FROM rental_handovers WHERE booking_id=b.id),
        'units',(SELECT jsonb_agg(a.unit_id) FROM rental_assignments a WHERE a.booking_id=b.id)
        ) AS data FROM rental_bookings b JOIN rental_products p ON p.id=b.product_id
        WHERE b.id={id} AND (b.user_id={user.id} OR ({operator} AND ({branch}::bigint IS NULL OR p.branch_id={branch})))")
        .select_one_as::<Data>().await?.or_abort(404)?.data;
    Ok(Json(data)
        .with_header("cache-control", "private, no-store")
        .into_response())
}
