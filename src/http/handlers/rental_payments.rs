use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::config::services::Midtrans;
use crate::models::{RentalActivity, RentalBooking, RentalPayment, RentalQrisOrder, User};

#[laravel::input]
#[validate(authenticated)]
pub struct PaymentInput {
    #[validate(required, max_length(25))]
    method: String,
    #[validate(required, max_length(120))]
    reference: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<PaymentInput>,
) -> laravel::Result<Redirect> {
    if !matches!(input.method.as_str(), "transfer_bank" | "qris" | "virtual_account") {
        invalid!(method => "Pilih metode pembayaran yang tersedia.");
    }
    let reference = input.reference.trim();
    if reference.is_empty() {
        invalid!(reference => "Masukkan referensi pembayaran.");
    }
    db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id) & RentalBooking::user_id.eq(Some(user.id)))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        if booking.payment_option != "legacy" {
            invalid!(method => "Ikuti metode pembayaran yang sudah dipilih pada booking.");
        }
        let now = laravel::now().timestamp().as_millisecond();
        if booking.effective_status(now) != "pending" {
            invalid!(reference => "Booking ini tidak dapat menerima pembayaran.");
        }
        if RentalQrisOrder::blocks_other_payment(id).await? {
            invalid!(reference => "Booking ini sedang menggunakan QRIS Midtrans. Cek status QRIS di detail booking.");
        }
        let payment = RentalPayment::query()
            .filter(RentalPayment::booking_id.eq(id))
            .first()
            .await?;
        if input.method == "qris"
            && laravel::config().section::<Midtrans>().sandbox_key().is_some()
            && payment.as_ref().is_none_or(|payment| payment.method != "qris")
        {
            invalid!(method => "Gunakan tombol Bayar dengan QRIS di detail booking.");
        }
        if let Some(mut payment) = payment {
            update!(payment {
                method: &input.method,
                amount: booking.amount,
                reference: reference,
                submitted_at: now,
                rejected_at: None::<i64>,
                rejected_by: None::<u64>,
                rejection_reason: None::<String>,
            })
            .await?;
        } else {
            create!(RentalPayment {
                booking_id: id,
                method: &input.method,
                amount: booking.amount,
                reference: reference,
                submitted_at: now,
            })
            .await?;
            update!(booking {
                payment_due_at: (now + 86_400_000).min(booking.starts_at)
            })
            .await?;
        }
        RentalActivity::record(user.id, Some(id), "Referensi pembayaran diterima").await
    })
    .await?;
    Ok(Redirect::to("/dashboard"))
}

pub async fn update(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Redirect> {
    if !user.manages_rentals() {
        return Err(laravel::abort(403));
    }
    review(&user, id, None, ReviewDecision::Verify).await?;
    Ok(Redirect::to("/dashboard"))
}

pub(super) enum ReviewDecision<'a> {
    Verify,
    RequestRevision(&'a str),
}

pub(super) async fn review(
    user: &User,
    id: u64,
    submission: Option<i64>,
    decision: ReviewDecision<'_>,
) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        let now = laravel::now().timestamp().as_millisecond();
        if booking.payment_option != "legacy" {
            invalid!(action => "Pembayaran booking ini mengikuti alur QRIS atau Tunai di cabang.");
        }
        if booking.effective_status(now) != "pending" || booking.starts_at <= now {
            invalid!(action => "Booking sudah diproses atau batas konfirmasi lewat.");
        }
        let Some(mut payment) = RentalPayment::query()
            .filter(RentalPayment::booking_id.eq(id))
            .first()
            .await?
        else {
            invalid!(action => "Pelanggan belum mengirim referensi pembayaran.");
        };
        if payment.provider != "manual" {
            invalid!(action => "Pembayaran QRIS ini dikonfirmasi melalui Midtrans.");
        }
        if submission.is_some_and(|timestamp| timestamp != payment.submitted_at) {
            invalid!(action => "Referensi telah diperbarui. Muat ulang dan tinjau kiriman terbaru.");
        }
        if payment.rejected_at.is_some() {
            invalid!(action => "Pelanggan perlu mengirim ulang referensi pembayaran.");
        }
        if let ReviewDecision::RequestRevision(reason) = decision {
            update!(payment {
                rejected_at: Some(now),
                rejected_by: Some(user.id),
                rejection_reason: Some(reason),
            })
            .await?;
            return RentalActivity::record(user.id, Some(id), "Perbaikan referensi pembayaran diminta").await;
        }
        let method = &payment.method;
        let reference = &payment.reference;
        db::query!("SELECT 1 FROM pg_advisory_xact_lock(hashtext({method}), hashtext(lower({reference})))")
            .select_one()
            .await?;
        let duplicate = db::query!(
            "SELECT count(*) FROM rental_payments
             WHERE method = {method} AND lower(reference) = lower({reference}) AND verified_at IS NOT NULL"
        )
        .scalar::<i64>()
        .await?
        .unwrap_or(0);
        if duplicate != 0 {
            invalid!(action => "Referensi pembayaran sudah digunakan.");
        }
        update!(payment {
            verified_at: Some(now),
            verified_by: Some(user.id)
        })
        .await?;
        update!(booking { status: "confirmed" }).await?;
        RentalActivity::record(user.id, Some(id), "Pembayaran diverifikasi").await
    })
    .await
}
