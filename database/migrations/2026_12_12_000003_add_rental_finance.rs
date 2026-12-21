use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_payments
            ADD COLUMN rejected_at bigint,
            ADD COLUMN rejected_by bigint REFERENCES users(id),
            ADD COLUMN rejection_reason varchar(240),
            ADD CHECK (
                (rejected_at IS NULL AND rejected_by IS NULL AND rejection_reason IS NULL)
                OR (rejected_at IS NOT NULL AND rejected_by IS NOT NULL AND rejection_reason IS NOT NULL
                    AND verified_at IS NULL)
            );

        CREATE INDEX rental_payments_verified_period ON rental_payments (verified_at)
            WHERE verified_at IS NOT NULL;
        CREATE INDEX rental_bookings_payment_queue ON rental_bookings (payment_due_at, id)
            WHERE status = 'pending';

        CREATE TABLE rental_expenses (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            request_id varchar(36) NOT NULL,
            branch_id bigint REFERENCES rental_branches(id),
            recorded_by bigint NOT NULL REFERENCES users(id),
            spent_on date NOT NULL,
            category varchar(30) NOT NULL CHECK (
                category IN ('operasional', 'perawatan', 'transportasi', 'pemasaran', 'lainnya')
            ),
            description varchar(200) NOT NULL,
            amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 1000000000000),
            created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
            voided_at timestamptz,
            voided_by bigint REFERENCES users(id),
            void_reason varchar(240),
            UNIQUE (recorded_by, request_id),
            CHECK (
                (voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL)
                OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)
            )
        );
        CREATE INDEX rental_expenses_spent_on ON rental_expenses (spent_on, id);

        CREATE VIEW rental_finance_entries AS
        SELECT 'payment'::text AS kind, b.id, r.branch_id, branch.name AS branch,
               (to_timestamp(p.verified_at / 1000.0) AT TIME ZONE 'Asia/Jakarta')::date AS entry_date,
               p.verified_at AS occurred_at, r.name AS label, customer.name AS party,
               p.method AS category, p.reference, b.amount + b.discount AS gross,
               b.discount, b.amount, operator.name AS recorded_by,
               NULL::text AS void_reason, NULL::text AS voided_by
        FROM rental_payments p
        JOIN rental_bookings b ON b.id = p.booking_id
        JOIN rental_products r ON r.id = b.product_id
        JOIN rental_branches branch ON branch.id = r.branch_id
        JOIN users customer ON customer.id = b.user_id
        JOIN users operator ON operator.id = p.verified_by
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
