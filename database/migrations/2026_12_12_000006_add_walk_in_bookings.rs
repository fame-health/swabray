use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_bookings
            ALTER COLUMN user_id DROP NOT NULL,
            ADD COLUMN walk_in_name varchar(80),
            ADD COLUMN walk_in_phone varchar(40),
            ADD COLUMN booked_by bigint REFERENCES users(id),
            ADD CONSTRAINT rental_bookings_customer_source CHECK (
                (user_id IS NOT NULL AND walk_in_name IS NULL AND walk_in_phone IS NULL AND booked_by IS NULL)
                OR (user_id IS NULL AND walk_in_name IS NOT NULL AND booked_by IS NOT NULL AND payment_option = 'cash')
            );
        CREATE UNIQUE INDEX rental_walk_in_requests ON rental_bookings (booked_by, request_id)
            WHERE user_id IS NULL;

        CREATE OR REPLACE VIEW rental_finance_entries AS
        SELECT 'payment'::text AS kind, b.id, r.branch_id, branch.name AS branch,
               (to_timestamp(p.verified_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS entry_date,
               p.verified_at AS occurred_at, r.name AS label, COALESCE(b.walk_in_name, customer.name)::varchar(255) AS party,
               p.method AS category, p.reference, p.amount + b.discount AS gross,
               b.discount, p.amount, COALESCE(operator.name, 'Midtrans Sandbox')::varchar(255) AS recorded_by,
               NULL::text AS void_reason, NULL::text AS voided_by,
               CASE WHEN b.payment_option = 'qris' THEN 'deposit' ELSE 'full' END AS payment_stage
        FROM rental_payments p
        JOIN rental_bookings b ON b.id = p.booking_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        LEFT JOIN users customer ON customer.id = b.user_id
        LEFT JOIN users operator ON operator.id = p.verified_by
        WHERE p.verified_at IS NOT NULL
        UNION ALL
        SELECT 'expense', e.id, e.branch_id, COALESCE(branch.name, 'Pusat'), e.spent_on,
               (extract(epoch FROM (e.spent_on::timestamp AT TIME ZONE 'Asia/Jakarta')) * 1000)::bigint,
               e.description, NULL, e.category, NULL, 0, 0, e.amount, operator.name,
               e.void_reason, void_operator.name, NULL::text
        FROM rental_expenses e
        LEFT JOIN rental_branches branch ON branch.id = e.branch_id
        JOIN users operator ON operator.id = e.recorded_by
        LEFT JOIN users void_operator ON void_operator.id = e.voided_by
        UNION ALL
        SELECT 'payment', b.id, r.branch_id, branch.name,
               (to_timestamp(c.received_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date,
               c.received_at, r.name, COALESCE(b.walk_in_name, customer.name)::varchar(255), 'cash', ('CASH-' || c.id)::varchar(120),
               c.amount + CASE WHEN b.payment_option = 'cash' THEN b.discount ELSE 0 END,
               CASE WHEN b.payment_option = 'cash' THEN b.discount ELSE 0 END, c.amount, operator.name,
               NULL::text, NULL::text,
               CASE WHEN b.payment_option = 'qris' THEN 'balance' ELSE 'full' END
        FROM rental_cash_receipts c
        JOIN rental_bookings b ON b.id = c.booking_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        LEFT JOIN users customer ON customer.id = b.user_id
        JOIN users operator ON operator.id = c.recorded_by;

        CREATE OR REPLACE VIEW rental_booking_payables AS
        SELECT b.id, r.name AS product, COALESCE(b.walk_in_name, u.name)::varchar(255) AS customer, br.name AS branch, r.branch_id,
               b.status AS booking_status, b.payment_option, b.starts_at,
               CASE WHEN b.status = 'confirmed' THEN b.starts_at ELSE b.payment_due_at END AS payment_due_at,
               b.amount - CASE WHEN p.verified_at IS NOT NULL THEN p.amount ELSE 0 END AS outstanding,
               CASE WHEN b.status = 'confirmed' THEN b.amount - p.amount
                    WHEN b.payment_option = 'qris' THEN (b.amount + 4) / 5 ELSE b.amount END AS amount,
               CASE WHEN b.status = 'confirmed' OR b.payment_option = 'cash' THEN 'cash'
                    WHEN b.payment_option = 'qris' OR q.id IS NOT NULL THEN 'qris' ELSE p.method END AS method,
               CASE WHEN b.status = 'confirmed' THEN NULL ELSE p.reference END AS reference,
               CASE WHEN b.status = 'confirmed' THEN NULL ELSE p.submitted_at END AS submitted_at,
               p.rejection_reason,
               CASE WHEN b.status = 'confirmed' OR b.payment_option = 'cash' THEN 'cash'
                    WHEN p.rejected_at IS NOT NULL THEN 'revision'
                    WHEN p.id IS NOT NULL THEN 'review' ELSE 'waiting' END AS stage
        FROM rental_bookings b
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches br ON br.id = r.branch_id LEFT JOIN users u ON u.id = b.user_id
        LEFT JOIN rental_payments p ON p.booking_id = b.id
        LEFT JOIN rental_qris_orders q ON q.booking_id = b.id
        LEFT JOIN rental_cash_receipts c ON c.booking_id = b.id
        WHERE c.id IS NULL AND q.status IS DISTINCT FROM 'review'
          AND ((b.status = 'pending' AND p.verified_at IS NULL)
               OR (b.status = 'confirmed' AND b.payment_option = 'qris' AND q.status = 'paid'
                   AND p.verified_at IS NOT NULL AND p.amount < b.amount));
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
