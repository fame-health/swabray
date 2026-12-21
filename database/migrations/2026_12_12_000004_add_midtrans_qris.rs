use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        CREATE TABLE rental_qris_orders (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            booking_id bigint NOT NULL UNIQUE REFERENCES rental_bookings(id),
            order_id varchar(50) NOT NULL UNIQUE,
            transaction_id varchar(64) UNIQUE,
            amount bigint NOT NULL CHECK (amount > 0),
            status varchar(16) NOT NULL DEFAULT 'creating' CHECK (
                status IN ('creating', 'pending', 'paid', 'expired', 'failed', 'review')
            ),
            qr_url text,
            created_at_ms bigint NOT NULL,
            expires_at bigint NOT NULL CHECK (expires_at > created_at_ms),
            settled_at bigint,
            review_reason varchar(200),
            CHECK ((status = 'review') = (review_reason IS NOT NULL))
        );
        CREATE INDEX rental_qris_orders_review ON rental_qris_orders (id DESC) WHERE status = 'review';

        ALTER TABLE rental_payments
            ADD COLUMN provider varchar(20) NOT NULL DEFAULT 'manual',
            DROP CONSTRAINT rental_payments_check,
            ADD CONSTRAINT rental_payments_verification_actor CHECK (
                (provider = 'manual' AND ((verified_at IS NULL) = (verified_by IS NULL)))
                OR (provider = 'midtrans_qris' AND method = 'qris' AND verified_at IS NOT NULL AND verified_by IS NULL)
            );

        CREATE OR REPLACE VIEW rental_finance_entries AS
        SELECT 'payment'::text AS kind, b.id, r.branch_id, branch.name AS branch,
               (to_timestamp(p.verified_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS entry_date,
               p.verified_at AS occurred_at, r.name AS label, customer.name AS party,
               p.method AS category, p.reference, b.amount + b.discount AS gross,
               b.discount, b.amount, COALESCE(operator.name, 'Midtrans Sandbox')::varchar(255) AS recorded_by,
               NULL::text AS void_reason, NULL::text AS voided_by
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
               e.void_reason, void_operator.name
        FROM rental_expenses e
        LEFT JOIN rental_branches branch ON branch.id = e.branch_id
        JOIN users operator ON operator.id = e.recorded_by
        LEFT JOIN users void_operator ON void_operator.id = e.voided_by;
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
