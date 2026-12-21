use laravel::db;
use laravel::inertia;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBooking, RentalCashReceipt, RentalQrisOrder, User};

use super::finance::FinanceQuery;

#[laravel::input]
#[validate(authenticated)]
pub struct CashReceipt {
    #[validate(min_value(1))]
    amount: i64,
    #[serde(default)]
    from_finance: bool,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Query(filters): Query<FinanceQuery>,
    Valid(input): Valid<CashReceipt>,
) -> laravel::Result<Redirect> {
    if !user.handles_rentals() || (input.from_finance && !user.manages_rentals()) {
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
        if !user.manages_rentals() && booking.booked_by != Some(user.id) {
            return Err(laravel::abort(403));
        }
        if let Some(receipt) = RentalCashReceipt::query()
            .filter(RentalCashReceipt::booking_id.eq(id))
            .first()
            .await?
        {
            if receipt.amount != input.amount {
                invalid!(amount => "Penerimaan tunai sudah tercatat. Muat ulang detail booking.");
            }
            return Ok(());
        }
        let now = laravel::now().timestamp().as_millisecond();
        let paid = booking.paid_amount().await?;
        let label = match (booking.payment_option.as_str(), booking.effective_status(now)) {
            ("cash", "pending") if paid == 0 => "Pembayaran tunai diterima di cabang",
            ("qris", "confirmed") => {
                let order = RentalQrisOrder::query()
                    .filter(RentalQrisOrder::booking_id.eq(id))
                    .first()
                    .await?;
                if !order.is_some_and(|order| order.status == "paid") || paid != booking.qris_amount() {
                    invalid!(amount => "Pastikan DP QRIS sudah terverifikasi sebelum mencatat pelunasan.");
                }
                "Pelunasan tunai diterima di cabang"
            }
            _ => invalid!(amount => "Booking ini tidak dapat menerima pembayaran tunai."),
        };
        let remaining = booking.amount - paid;
        if remaining <= 0 || input.amount != remaining {
            invalid!(amount => "Nominal harus sama dengan sisa tagihan booking. Muat ulang detail pembayaran.");
        }
        create!(RentalCashReceipt {
            booking_id: id,
            recorded_by: user.id,
            amount: remaining,
            received_at: now,
        })
        .await?;
        if booking.status == "pending" {
            update!(booking { status: "confirmed" }).await?;
        }
        RentalActivity::record(user.id, Some(id), label).await
    })
    .await?;
    inertia::flash("finance_notice", "Pembayaran tunai tercatat. Booking sudah lunas.")?;
    Ok(if input.from_finance {
        filters.redirect()
    } else {
        Redirect::to(format!("/dashboard?booking={id}"))
    })
}
