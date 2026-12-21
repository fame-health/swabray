use laravel::db::{self, Transaction};

pub async fn migrate(tx: &mut Transaction<'_>) -> laravel::Result<()> {
    db::query!(
        tx,
        "ALTER TABLE rental_branches
         ADD COLUMN address varchar(500),
         ADD COLUMN maps_url varchar(2048)"
    )
    .statement()
    .await?;
    Ok(())
}
