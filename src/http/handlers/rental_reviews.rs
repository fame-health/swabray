use laravel::db;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBooking, RentalReview, User};

#[laravel::input]
#[validate(authenticated)]
pub struct ReviewInput {
    #[validate(min_value(1), max_value(5))]
    rating: i32,
    #[validate(max_length(500))]
    comment: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<ReviewInput>,
) -> laravel::Result<Redirect> {
    db::transaction(async |_| {
        let booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id) & RentalBooking::user_id.eq(Some(user.id)))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        if booking.status != "completed"
            || RentalReview::query()
                .filter(RentalReview::booking_id.eq(id))
                .first()
                .await?
                .is_some()
        {
            invalid!(action => "Booking ini belum selesai atau sudah memiliki ulasan.");
        }
        create!(RentalReview {
            booking_id: id,
            rating: input.rating,
            comment: input.comment.trim(),
        })
        .await?;
        RentalActivity::record(user.id, Some(id), "Ulasan ditambahkan").await
    })
    .await?;
    Ok(Redirect::to("/dashboard"))
}
