use crate::models::{RentalProduct, User};
use laravel::db;
use laravel::prelude::*;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct Entry {
    product: u64,
    starts_at: i64,
    #[validate(min_value(1), max_value(30))]
    duration: i32,
    #[validate(min_value(1), max_value(999))]
    quantity: i32,
}
pub async fn store(Authenticated(user): Authenticated<User>, Valid(input): Valid<Entry>) -> laravel::Result<Redirect> {
    if user.role != "customer" {
        return Err(laravel::abort(403));
    }
    let now = laravel::now().timestamp().as_millisecond();
    let p = RentalProduct::find(input.product).await?.or_abort(404)?;
    let start = input.starts_at;
    if !p.active || start <= now || start > now + 366 * 86400000 || (p.unit == "jam" && input.duration > 24) {
        invalid!(starts_at=>"Jadwal tidak valid.");
    }
    let end = start + i64::from(input.duration) * p.period_millis();
    db::query!("INSERT INTO rental_waitlist(user_id,product_id,starts_at,ends_at,quantity) VALUES({user.id},{p.id},{start},{end},{input.quantity})
         ON CONFLICT(user_id,product_id,starts_at,ends_at,quantity) DO UPDATE SET notified_at=NULL").insert().await?;
    Ok(Redirect::to("/rental?tab=tunggu"))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Redirect> {
    db::query!("DELETE FROM rental_waitlist WHERE id={id} AND user_id={user.id}")
        .delete()
        .await?;
    Ok(Redirect::back())
}
