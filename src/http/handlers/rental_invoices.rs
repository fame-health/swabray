use laravel::db;
use laravel::http::Download;
use laravel::prelude::*;

use crate::models::User;
use crate::services::invoice::{Invoice, render};

pub async fn show(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Download> {
    let user_id = user.id;
    let manager = user.manages_rentals();
    let staff = user.role == "staff";
    let invoice: Invoice = db::query!(
        "
        SELECT b.id, COALESCE(b.walk_in_name, u.name) AS customer, r.name||coalesce((SELECT ' + '||string_agg(ex.name,' + ')
             FROM rental_extras e JOIN rental_products ex ON e.product_id=ex.id WHERE e.booking_id=b.id),'') AS product,
               branch.name AS branch, branch.city, b.starts_at, b.ends_at, b.quantity, b.duration,
               CASE WHEN (b.ends_at - b.starts_at) / b.duration = 3600000 THEN 'jam' ELSE 'hari' END AS unit,
               b.unit_price, b.discount, b.amount, b.payment_option, b.late_fee_amount, b.late_fee_paid_at,
               b.extra_rate,b.delivery_fee,(b.unit_price*b.quantity+b.extra_rate)*b.extension_periods AS extension,
               p.amount AS online_amount, p.verified_at, c.amount AS cash_amount, c.received_at
        FROM rental_bookings b
        LEFT JOIN users u ON u.id = b.user_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        LEFT JOIN rental_payments p ON p.booking_id = b.id AND p.verified_at IS NOT NULL
        LEFT JOIN rental_cash_receipts c ON c.booking_id = b.id
        LEFT JOIN rental_qris_orders q ON q.booking_id = b.id
        WHERE b.id = {id}
          AND ({manager} OR b.user_id = {user_id} OR ({staff} AND b.booked_by = {user_id}
             AND ({user.staff_branch_id}::bigint IS NULL OR r.branch_id={user.staff_branch_id})))
          AND b.status IN ('confirmed', 'checked_in', 'in_use', 'checked_out', 'completed')
          AND COALESCE(p.amount, 0) + COALESCE(c.amount, 0) >= b.amount
          AND (b.payment_option <> 'qris' OR q.status = 'paid')
          AND (b.late_fee_amount = 0 OR b.late_fee_paid_at IS NOT NULL)
        "
    )
    .select_one_as()
    .await?
    .or_abort(404)?;
    Ok(Download::new(
        format!("Invoice-SewaBray-SB-{id}.pdf"),
        render(&invoice)?,
    ))
}
