use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_bookings ADD COLUMN payment_option varchar(8) NOT NULL DEFAULT 'legacy'
            CHECK (payment_option IN ('legacy', 'qris', 'cash'));

        ALTER TABLE rental_payments ADD COLUMN amount bigint;
        UPDATE rental_payments p SET amount = b.amount FROM rental_bookings b WHERE b.id = p.booking_id;
        ALTER TABLE rental_payments ALTER COLUMN amount SET NOT NULL, ADD CHECK (amount > 0);

        CREATE TABLE rental_cash_receipts (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            booking_id bigint NOT NULL UNIQUE REFERENCES rental_bookings(id),
            recorded_by bigint NOT NULL REFERENCES users(id),
            amount bigint NOT NULL CHECK (amount > 0),
            received_at bigint NOT NULL
        );
        CREATE INDEX rental_cash_receipts_period ON rental_cash_receipts (received_at);

        CREATE OR REPLACE VIEW rental_finance_entries AS
        SELECT 'payment'::text AS kind, b.id, r.branch_id, branch.name AS branch,
               (to_timestamp(p.verified_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS entry_date,
               p.verified_at AS occurred_at, r.name AS label, customer.name AS party,
               p.method AS category, p.reference, p.amount + b.discount AS gross,
               b.discount, p.amount, COALESCE(operator.name, 'Midtrans Sandbox')::varchar(255) AS recorded_by,
               NULL::text AS void_reason, NULL::text AS voided_by,
               CASE WHEN b.payment_option = 'qris' THEN 'deposit' ELSE 'full' END AS payment_stage
        FROM rental_payments p
        JOIN rental_bookings b ON b.id = p.booking_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        JOIN users customer ON customer.id = b.user_id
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
               c.received_at, r.name, customer.name, 'cash', ('CASH-' || c.id)::varchar(120),
               c.amount + CASE WHEN b.payment_option = 'cash' THEN b.discount ELSE 0 END,
               CASE WHEN b.payment_option = 'cash' THEN b.discount ELSE 0 END, c.amount, operator.name,
               NULL::text, NULL::text,
               CASE WHEN b.payment_option = 'qris' THEN 'balance' ELSE 'full' END
        FROM rental_cash_receipts c
        JOIN rental_bookings b ON b.id = c.booking_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        JOIN users customer ON customer.id = b.user_id
        JOIN users operator ON operator.id = c.recorded_by;

        CREATE VIEW rental_booking_payables AS
        SELECT b.id, r.name AS product, u.name AS customer, br.name AS branch, r.branch_id,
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
        JOIN rental_branches br ON br.id = r.branch_id JOIN users u ON u.id = b.user_id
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
