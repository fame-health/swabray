use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "ALTER TABLE rental_vouchers
            ADD COLUMN creation_request_id varchar(36) UNIQUE,
            ADD COLUMN expires_at bigint,
            ADD COLUMN deleted_at bigint"
    )
    .unprepared()
    .await?;
    Ok(())
}
