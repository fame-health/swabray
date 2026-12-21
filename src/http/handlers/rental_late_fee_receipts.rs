use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBooking, User};

#[laravel::input]
#[validate(authenticated)]
pub struct LateFeeReceipt {
    #[validate(min_value(1))]
    amount: i64,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<LateFeeReceipt>,
) -> laravel::Result<Redirect> {
    if !user.handles_rentals() {
        return Err(laravel::abort(403));
    }
    db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        user.check_branch(booking.product_id).await?;
        if booking.late_fee_amount != input.amount {
            invalid!(amount => "Nominal harus sama dengan denda yang tercatat. Muat ulang detail booking.");
        }
        if booking.late_fee_paid_at.is_some() {
            return Ok(());
        }
        if booking.status != "checked_out" {
            invalid!(amount => "Catat pengembalian barang sebelum menerima denda tunai.");
        }
        let now = laravel::now().timestamp().as_millisecond();
        update!(booking {
            late_fee_paid_at: Some(now),
            late_fee_paid_by: Some(user.id)
        })
        .await?;
        RentalActivity::record(user.id, Some(id), "Denda keterlambatan diterima tunai").await
    })
    .await?;
    Ok(Redirect::to(format!("/dashboard?section=Booking&booking={id}")))
}
