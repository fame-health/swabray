use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        CREATE TABLE rental_booking_settings (
            id integer PRIMARY KEY CHECK (id = 1),
            deposit_rate integer NOT NULL CHECK (deposit_rate BETWEEN 1 AND 100),
            late_fee_rate integer NOT NULL CHECK (late_fee_rate BETWEEN 0 AND 100)
        );
        INSERT INTO rental_booking_settings (id, deposit_rate, late_fee_rate) VALUES (1, 20, 10);

        ALTER TABLE rental_bookings
            ADD COLUMN deposit_rate integer NOT NULL DEFAULT 20 CHECK (deposit_rate BETWEEN 1 AND 100),
            ADD COLUMN late_fee_rate integer NOT NULL DEFAULT 0 CHECK (late_fee_rate BETWEEN 0 AND 100),
            ADD COLUMN late_fee_amount bigint NOT NULL DEFAULT 0 CHECK (late_fee_amount >= 0),
            ADD COLUMN late_fee_paid_at bigint,
            ADD COLUMN late_fee_paid_by bigint REFERENCES users(id),
            ADD CONSTRAINT rental_late_fee_payment CHECK (
                (late_fee_paid_at IS NULL AND late_fee_paid_by IS NULL)
                OR (late_fee_paid_at IS NOT NULL AND late_fee_paid_by IS NOT NULL AND late_fee_amount > 0)
            );

        CREATE VIEW rental_finance_ledger AS
        SELECT * FROM rental_finance_entries
        UNION ALL
        SELECT 'payment', b.id, r.branch_id, br.name,
               (to_timestamp(b.late_fee_paid_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date,
               b.late_fee_paid_at, 'Denda keterlambatan · ' || r.name,
               COALESCE(b.walk_in_name, customer.name), 'cash', 'DENDA-' || b.id,
               b.late_fee_amount, 0, b.late_fee_amount, operator.name, NULL, NULL, 'late_fee'
        FROM rental_bookings b
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches br ON br.id = r.branch_id
        LEFT JOIN users customer ON customer.id = b.user_id
        JOIN users operator ON operator.id = b.late_fee_paid_by
        WHERE b.late_fee_paid_at IS NOT NULL;

        CREATE VIEW rental_finance_payables AS
        SELECT due.id, due.product, due.customer, due.branch, due.branch_id,
               due.booking_status, due.payment_option, due.starts_at, due.payment_due_at, due.outstanding,
               CASE WHEN due.booking_status = 'pending' AND due.payment_option = 'qris'
                    THEN (b.amount * b.deposit_rate + 99) / 100 ELSE due.amount END AS amount,
               due.method, due.reference, due.submitted_at, due.rejection_reason, due.stage
        FROM rental_booking_payables due
        JOIN rental_bookings b ON b.id = due.id
        UNION ALL
        SELECT b.id, r.name, COALESCE(b.walk_in_name, customer.name), br.name, r.branch_id,
               b.status, b.payment_option, b.starts_at, h.recorded_at,
               b.late_fee_amount, b.late_fee_amount, 'cash', NULL, NULL, NULL, 'late_fee'
        FROM rental_bookings b
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches br ON br.id = r.branch_id
        LEFT JOIN users customer ON customer.id = b.user_id
        JOIN rental_handovers h ON h.booking_id = b.id AND h.kind = 'return'
        WHERE b.status = 'checked_out' AND b.late_fee_amount > 0 AND b.late_fee_paid_at IS NULL;
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
