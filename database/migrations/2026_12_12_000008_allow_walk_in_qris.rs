use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_bookings
            DROP CONSTRAINT rental_bookings_customer_source,
            ADD COLUMN walk_in_start_now boolean NOT NULL DEFAULT false
                CHECK (NOT walk_in_start_now OR booked_by IS NOT NULL),
            ADD CONSTRAINT rental_bookings_customer_source CHECK (
                (user_id IS NOT NULL AND walk_in_name IS NULL AND walk_in_phone IS NULL AND booked_by IS NULL)
                OR (user_id IS NULL AND walk_in_name IS NOT NULL AND booked_by IS NOT NULL
                    AND payment_option IN ('cash', 'qris'))
            );
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
