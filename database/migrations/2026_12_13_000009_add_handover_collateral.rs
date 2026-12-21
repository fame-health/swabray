use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "
        ALTER TABLE rental_handovers
            ADD COLUMN collateral jsonb NOT NULL DEFAULT '[]'::jsonb,
            ADD CHECK (
                jsonb_typeof(collateral) = 'array'
                AND jsonb_array_length(collateral) <= 4
                AND (kind = 'pickup' OR collateral = '[]'::jsonb)
            );
        "
    )
    .unprepared()
    .await?;
    Ok(())
}
