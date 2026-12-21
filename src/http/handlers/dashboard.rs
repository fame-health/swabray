use laravel::db;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use serde::Serialize;

use crate::config::services::Midtrans;
use crate::models::{BookingSettings, RentalBranch, RentalCategory, RentalProduct, User};

use super::finance;

#[laravel::query]
pub struct DashboardQuery {
    product: Option<String>,
    date: Option<String>,
    section: Option<String>,
    booking: Option<u64>,
}

#[derive(db::FromRow, Serialize)]
struct BookingRow {
    id: u64,
    product: String,
    customer: String,
    walk_in: bool,
    walk_in_phone: Option<String>,
    can_record_cash: bool,
    city: String,
    branch: String,
    branch_address: Option<String>,
    branch_maps_url: Option<String>,
    quantity: i32,
    period_rate: i64,
    delivery_fee: i64,
    destination: Option<String>,
    starts_at: i64,
    ends_at: i64,
    amount: Option<i64>,
    payment_due_at: i64,
    payment_option: String,
    deposit_rate: i32,
    deposit_due: Option<i64>,
    paid_amount: Option<i64>,
    cash_due: bool,
    paid_in_full: bool,
    late_fee_rate: i32,
    late_fee_amount: i64,
    late_fee_paid_at: Option<i64>,
    rental_unit: String,
    status: String,
    payment_reference: Option<String>,
    payment_method: Option<String>,
    payment_rejection: Option<String>,
    qris_status: Option<String>,
    qris_order_id: Option<String>,
    qris_url: Option<String>,
    qris_expires_at: Option<i64>,
    qris_review_reason: Option<String>,
    #[db(json)]
    collateral: Vec<String>,
    reviewed: bool,
}

#[derive(db::FromRow, Serialize)]
struct Metrics {
    total: i64,
    awaiting_payment: i64,
    active: i64,
    completed: i64,
    revenue: Option<i64>,
}

#[derive(db::FromRow, Serialize)]
struct OverviewDay {
    date: String,
    income: i64,
    bookings: i64,
    pending: i64,
    active: i64,
    completed: i64,
}

#[derive(db::FromRow, Serialize)]
struct ActivityRow {
    id: u64,
    booking_id: Option<u64>,
    label: String,
    recorded_at: i64,
    actor: Option<String>,
}

#[laravel::auth::page(home)]
pub async fn show(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<DashboardQuery>,
) -> laravel::Result<Page> {
    let now = laravel::now().timestamp().as_millisecond();
    let manager = user.manages_rentals();
    let staff = user.role == "staff";
    let customer_id = user.id;
    let scope = user.staff_branch_id.filter(|_| staff);
    let show_prices = !staff;

    let metrics: Metrics = db::query!(
        "
        SELECT count(*) AS total,
               count(*) FILTER (WHERE (b.status = 'pending' AND b.payment_due_at > {now})
                   OR (b.status = 'confirmed' AND b.payment_option = 'qris' AND p.amount < b.amount AND c.id IS NULL)) AS awaiting_payment,
               count(*) FILTER (WHERE b.status IN ('confirmed', 'checked_in', 'in_use', 'checked_out')) AS active,
               count(*) FILTER (WHERE b.status = 'completed') AS completed,
               CASE WHEN {manager} THEN COALESCE(SUM(CASE WHEN p.verified_at IS NOT NULL THEN p.amount ELSE 0 END
                    + COALESCE(c.amount, 0) + (b.unit_price*b.quantity+b.extra_rate)*b.extension_periods
                    + CASE WHEN b.late_fee_paid_at IS NOT NULL THEN b.late_fee_amount ELSE 0 END), 0)::bigint END AS revenue
        FROM rental_bookings b
        LEFT JOIN rental_payments p ON p.booking_id = b.id
        LEFT JOIN rental_cash_receipts c ON c.booking_id = b.id
        WHERE {manager} OR ({staff} AND ({scope}::bigint IS NULL OR EXISTS(SELECT 1 FROM rental_products p2 WHERE p2.id=b.product_id AND p2.branch_id={scope})) AND (b.booked_by = {customer_id} OR b.status IN ('confirmed', 'checked_in', 'in_use', 'checked_out', 'completed')))
              OR (NOT {staff} AND b.user_id = {customer_id})
        "
    )
    .select_one_as()
    .await?
    .or_abort(500)?;

    let bookings = db::query!(
        "
        SELECT b.id, r.name||coalesce((SELECT ' + '||string_agg(ex.name,' + ') FROM rental_extras e JOIN rental_products ex ON e.product_id=ex.id WHERE e.booking_id=b.id),'') AS product,
               CASE WHEN {show_prices} OR b.booked_by={customer_id} THEN b.unit_price*b.quantity+b.extra_rate ELSE 0 END AS period_rate,
               b.delivery_fee,b.destination, COALESCE(b.walk_in_name, u.name) AS customer,
               b.user_id IS NULL AS walk_in,
               CASE WHEN {manager} OR b.booked_by = {customer_id} THEN b.walk_in_phone END AS walk_in_phone,
               ({manager} OR ({staff} AND b.booked_by IS NOT DISTINCT FROM {customer_id})) AS can_record_cash,
               branch.city, branch.name AS branch,
               branch.address AS branch_address, branch.maps_url AS branch_maps_url, b.quantity,
               b.starts_at, b.ends_at, CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN b.amount END AS amount,
               b.payment_due_at, b.payment_option, b.deposit_rate,
               CASE WHEN ({show_prices} OR b.booked_by = {customer_id}) AND b.payment_option = 'qris'
                    THEN (b.amount * b.deposit_rate + 99) / 100 END AS deposit_due,
               CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN COALESCE(c.amount, 0) + CASE WHEN p.verified_at IS NOT NULL THEN p.amount ELSE 0 END END AS paid_amount,
               COALESCE(due.stage = 'cash' AND (b.status = 'confirmed' OR b.payment_due_at > {now}), false) AS cash_due,
               (COALESCE(c.amount, 0) + CASE WHEN p.verified_at IS NOT NULL THEN p.amount ELSE 0 END >= b.amount
                AND (b.payment_option <> 'qris' OR q.status IS NOT DISTINCT FROM 'paid')) AS paid_in_full,
               b.late_fee_rate, b.late_fee_amount, b.late_fee_paid_at,
               CASE WHEN (b.ends_at - b.starts_at) / b.duration = 3600000 THEN 'jam' ELSE 'hari' END AS rental_unit,
               CASE WHEN b.status = 'pending' AND b.payment_due_at <= {now} THEN 'expired' ELSE b.status END AS status,
               CASE WHEN {show_prices} THEN p.reference END AS payment_reference,
               CASE WHEN {show_prices} THEN p.method END AS payment_method,
               CASE WHEN {show_prices} THEN p.rejection_reason END AS payment_rejection,
               CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN q.status END AS qris_status,
               CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN q.order_id END AS qris_order_id,
               CASE WHEN ({show_prices} OR b.booked_by = {customer_id}) AND q.expires_at > {now} THEN q.qr_url END AS qris_url,
               CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN q.expires_at END AS qris_expires_at,
               CASE WHEN {show_prices} OR b.booked_by = {customer_id} THEN q.review_reason END AS qris_review_reason,
               COALESCE(pickup.collateral, '[]'::jsonb) AS collateral,
               EXISTS (SELECT 1 FROM rental_reviews review WHERE review.booking_id = b.id) AS reviewed
        FROM rental_bookings b
        LEFT JOIN users u ON u.id = b.user_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        LEFT JOIN rental_payments p ON p.booking_id = b.id
        LEFT JOIN rental_cash_receipts c ON c.booking_id = b.id
        LEFT JOIN rental_qris_orders q ON q.booking_id = b.id
        LEFT JOIN rental_handovers pickup ON pickup.booking_id = b.id AND pickup.kind = 'pickup'
        LEFT JOIN rental_booking_payables due ON due.id = b.id
        WHERE {manager} OR ({staff} AND ({scope}::bigint IS NULL OR r.branch_id={scope}) AND (b.booked_by = {customer_id} OR b.status IN ('confirmed', 'checked_in', 'in_use', 'checked_out', 'completed')))
              OR (NOT {staff} AND b.user_id = {customer_id})
        ORDER BY (b.id IS NOT DISTINCT FROM {filters.booking}) DESC, b.id DESC
        LIMIT 50
        "
    )
    .select_as::<BookingRow>()
    .await?;

    let activity = if user.role == "super_admin" {
        db::query!(
            "SELECT a.id, a.booking_id, a.label, a.recorded_at, u.name AS actor
             FROM rental_activity a LEFT JOIN users u ON u.id = a.actor_id
             ORDER BY a.id DESC LIMIT 30"
        )
        .select_as::<ActivityRow>()
        .await?
    } else {
        Vec::new()
    };

    let branches = RentalBranch::query().order_by(RentalBranch::name.asc()).get().await?;
    let categories = if manager {
        RentalCategory::query()
            .order_by(RentalCategory::name.asc())
            .get()
            .await?
    } else {
        Vec::new()
    };
    let mut inventory = RentalProduct::inventory(None, user.handles_rentals()).await?;
    if let Some(branch) = scope {
        inventory.retain(|p| p.branch_id == branch);
    }
    let overview = if manager { overview(now).await? } else { Vec::new() };
    Ok(inertia::render(
        "Dashboard",
        props! {
            account => serde_json::json!({ "name": user.name, "role": user.role }),
            metrics => metrics,
            bookings => bookings,
            inventory => inventory,
            branches => branches,
            categories => categories,
            activity => activity,
            overview => overview,
            selectedProduct => filters.product,
            selectedDate => filters.date,
            selectedSection => filters.section,
            selectedBooking => filters.booking,
            qrisEnabled => laravel::config().section::<Midtrans>().sandbox_key().is_some(),
            bookingSettings => BookingSettings::current().await?,
        },
    ))
}

async fn overview(now: i64) -> laravel::Result<Vec<OverviewDay>> {
    let today = finance::today()?;
    db::query!(
        "
        WITH calendar AS (
            SELECT {today}::date - days_ago AS day FROM generate_series(0, 29) AS days_ago
        ), booked AS (
            SELECT (created_at AT TIME ZONE 'Asia/Jakarta')::date AS day,
                   COUNT(*) AS bookings,
                   COUNT(*) FILTER (WHERE status = 'pending' AND payment_due_at > {now}) AS pending,
                   COUNT(*) FILTER (WHERE status IN ('confirmed', 'checked_in', 'in_use', 'checked_out')) AS active,
                   COUNT(*) FILTER (WHERE status = 'completed') AS completed
            FROM rental_bookings
            WHERE created_at >= (({today}::date - 29)::timestamp AT TIME ZONE 'Asia/Jakarta')
              AND created_at < (({today}::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')
            GROUP BY 1
        ), received AS (
            SELECT entry_date AS day, SUM(amount)::bigint AS income
            FROM rental_finance_ledger
            WHERE kind = 'payment' AND entry_date BETWEEN {today}::date - 29 AND {today}::date
            GROUP BY entry_date
        )
        SELECT c.day::text AS date, COALESCE(r.income, 0) AS income,
               COALESCE(b.bookings, 0) AS bookings, COALESCE(b.pending, 0) AS pending,
               COALESCE(b.active, 0) AS active, COALESCE(b.completed, 0) AS completed
        FROM calendar c
        LEFT JOIN booked b ON b.day = c.day
        LEFT JOIN received r ON r.day = c.day
        ORDER BY c.day
        "
    )
    .select_as::<OverviewDay>()
    .await
}
