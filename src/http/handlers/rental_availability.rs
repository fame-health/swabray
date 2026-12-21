use laravel::auth::Auth;
use laravel::db;
use laravel::prelude::*;
use laravel::time::{Timestamp, civil::Date};
use serde::Serialize;

use crate::models::{RentalProduct, User};

#[laravel::query]
pub struct Calendar {
    #[validate(max_length(40))]
    product: String,
    date: Date,
    #[validate(max_value(1439))]
    minute: u32,
    #[validate(min_value(1), max_value(30))]
    duration: i32,
    #[validate(max_length(170))]
    extras: Option<String>,
    immediate: Option<bool>,
}

#[derive(db::FromRow, Serialize)]
struct Slot {
    kind: String,
    index: i32,
    available: i64,
}

#[derive(db::FromRow, Serialize)]
struct Options {
    price: i64,
    points: i64,
    #[db(json)]
    extras: serde_json::Value,
    #[db(json)]
    bundles: serde_json::Value,
    #[db(json)]
    zones: serde_json::Value,
}

pub async fn show(auth: Auth<User>, Query(input): Query<Calendar>) -> laravel::Result<Response> {
    let member = auth.user().await?.map(|u| u.id);
    let product = RentalProduct::query()
        .filter(RentalProduct::slug.eq(&input.product) & RentalProduct::active.eq(true))
        .first()
        .await?
        .or_abort(404)?;
    let now = laravel::now().timestamp().as_millisecond();
    let day = format!("{}T00:00:00+07:00", input.date)
        .parse::<Timestamp>()
        .map_err(|_| laravel::abort(422))?
        .as_millisecond();
    if day < now - 86_400_000 || day > now + 366 * 86_400_000 || (product.unit == "jam" && input.duration > 24) {
        return Err(laravel::abort(422));
    }
    let month = day - (i64::from(input.date.day()) - 1) * 86_400_000;
    let days = i32::from(input.date.days_in_month());
    let offset = i64::from(input.minute) * 60_000;
    let start = if input.immediate.unwrap_or(false) {
        now
    } else {
        day + offset
    };
    let length = i64::from(input.duration) * product.period_millis();
    let extras = input.extras.unwrap_or_default();
    if extras.split(',').count() > 8 || !extras.bytes().all(|c| c.is_ascii_digit() || c == b',') {
        return Err(laravel::abort(422));
    }
    let id = product.id;
    let branch = product.branch_id;
    let unit = &product.unit;
    let slots = db::query!(
        "WITH slots(kind,idx,t) AS (
            SELECT 'day',n, {month}::bigint+n*86400000::bigint+{offset} FROM generate_series(0,{days}::integer-1) n
            UNION ALL SELECT 'hour',n,{day}::bigint+n*3600000::bigint FROM generate_series(0,23) n
            UNION ALL SELECT 'selected',0,{start}::bigint
         ), items AS (
            SELECT id,stock,maintenance FROM rental_products
            WHERE id={id} OR (active AND branch_id={branch} AND unit={unit} AND id::text=ANY(string_to_array({extras},',')))
         )
         SELECT kind,idx AS index, CASE WHEN t<{now} OR t>{now}::bigint+31622400000 THEN -1
            WHEN bool_or(maintenance OR (id<>{id} AND stock<=rental_reserved_peak(id,t,t+{length},{now}))) THEN 0
            ELSE greatest(0,max(stock-rental_reserved_peak(id,t,t+{length},{now})) FILTER(WHERE id={id})) END AS available
         FROM slots CROSS JOIN items GROUP BY kind,idx,t ORDER BY kind,idx"
    ).select_as::<Slot>().await?;
    let options = db::query!(
        "SELECT rental_rate({id},{start}) AS price, rental_points({member},{now}) AS points,
        coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'price',rental_rate(p.id,{start}),
            'available',greatest(0,p.stock-rental_reserved_peak(p.id,{start},{start}::bigint+{length},{now}))) ORDER BY name)
            FROM rental_products p WHERE branch_id={branch} AND unit={unit} AND active AND NOT maintenance AND id<>{id}
            AND vendor_id IS NOT DISTINCT FROM {product.vendor_id}::bigint),'[]') AS extras,
        coalesce((SELECT jsonb_agg(to_jsonb(rb)) FROM rental_bundles rb WHERE product_id={id}),'[]') AS bundles,
        coalesce((SELECT jsonb_agg(to_jsonb(z)) FROM rental_delivery_zones z WHERE branch_id={branch}),'[]') AS zones"
    ).select_one_as::<Options>().await?.or_abort(500)?;
    Ok(
        Json(serde_json::json!({"slots":slots,"options":options,"start":start,"end":start+length}))
            .with_header("cache-control", "private, no-store")
            .into_response(),
    )
}
