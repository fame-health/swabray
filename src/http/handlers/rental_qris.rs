use laravel::config::Section;
use laravel::db;
use laravel::inertia;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;
use serde_json::json;

use crate::config::services::Midtrans;
use crate::models::{RentalActivity, RentalBooking, RentalPayment, RentalQrisOrder, User};
use crate::services::midtrans::{self, GatewayError, Transaction};

#[laravel::input]
#[validate(anyone)]
pub struct Notification {
    #[validate(required, max_length(50))]
    order_id: String,
    #[validate(required, max_length(8))]
    status_code: String,
    #[validate(required, max_length(24))]
    gross_amount: String,
    #[validate(required, max_length(128))]
    signature_key: String,
}

#[laravel::query]
pub struct QrisQuery {
    catalog: Option<bool>,
    date: Option<String>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Query(query): Query<QrisQuery>,
    config: Section<Midtrans>,
) -> laravel::Result<Redirect> {
    if user.role != "customer" && !user.handles_rentals() {
        return Err(laravel::abort(403));
    }
    let Some(key) = config.sandbox_key() else {
        invalid!(qris => "QRIS Sandbox belum dikonfigurasi oleh admin.");
    };
    let order = db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        user.check_branch(booking.product_id).await?;
        authorize_payment(&user, &booking)?;
        let now = laravel::now().timestamp().as_millisecond();
        if booking.payment_option == "cash" {
            invalid!(qris => "Pembayaran booking ini dilakukan langsung di cabang.");
        }
        if let Some(order) = RentalQrisOrder::query()
            .filter(RentalQrisOrder::booking_id.eq(id))
            .first()
            .await?
        {
            return Ok(order);
        }
        if booking.effective_status(now) != "pending" {
            invalid!(qris => "Batas pembayaran booking sudah lewat atau booking telah diproses.");
        }
        if RentalPayment::query()
            .filter(RentalPayment::booking_id.eq(id))
            .first()
            .await?
            .is_some()
        {
            invalid!(qris => "Booking ini sudah memiliki referensi pembayaran lain.");
        }
        let ordered_at = now / 1_000 * 1_000;
        let cutoff = if booking.walk_in_start_now {
            booking.payment_due_at
        } else {
            booking.starts_at
        };
        let expires_at = (ordered_at + 900_000).min(cutoff / 1_000 * 1_000);
        if expires_at - now < 20_000 {
            invalid!(qris => "Waktu untuk membuat kode QR sudah habis.");
        }
        let settlement_deadline = if booking.walk_in_start_now {
            expires_at + 120_000
        } else {
            (expires_at + 120_000).min(booking.starts_at)
        };
        update!(booking {
            payment_due_at: settlement_deadline
        })
        .await?;
        let order_id = format!("SBR-Q-{}", laravel::str::uuid().simple());
        create!(RentalQrisOrder {
            booking_id: id,
            order_id: order_id,
            amount: booking.qris_amount(),
            created_at_ms: ordered_at,
            expires_at: expires_at,
        })
        .await
    })
    .await?;
    if order.status == "creating" {
        let now = laravel::now().timestamp().as_millisecond();
        if now >= order.expires_at {
            invalid!(qris => "Masa berlaku kode QR sudah habis.");
        }
        let transaction = match midtrans::charge(key, &order).await {
            Ok(transaction) => transaction,
            Err(error) => return gateway_error(error),
        };
        apply(&order, &transaction).await?;
    }
    redirect_after_payment(query, &order, user.handles_rentals()).await
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Query(query): Query<QrisQuery>,
    config: Section<Midtrans>,
) -> laravel::Result<Redirect> {
    let booking = RentalBooking::find(id).await?.or_abort(404)?;
    user.check_branch(booking.product_id).await?;
    authorize_payment(&user, &booking)?;
    let order = RentalQrisOrder::query()
        .filter(RentalQrisOrder::booking_id.eq(id))
        .first()
        .await?
        .or_abort(404)?;
    let Some(key) = config.sandbox_key() else {
        invalid!(qris => "Server Key Sandbox belum dikonfigurasi oleh admin.");
    };
    let transaction = match midtrans::status(key, &order.order_id).await {
        Ok(Some(transaction)) => transaction,
        Ok(None) => invalid!(qris => "Midtrans belum menemukan transaksi ini. Coba tampilkan kode QR kembali."),
        Err(error) => return gateway_error(error),
    };
    apply(&order, &transaction).await?;
    redirect_after_payment(query, &order, user.handles_rentals()).await
}

fn authorize_payment(user: &User, booking: &RentalBooking) -> laravel::Result<()> {
    if (user.role == "customer" && booking.user_id == Some(user.id))
        || (booking.booked_by.is_some()
            && (user.manages_rentals() || (user.handles_rentals() && booking.booked_by == Some(user.id))))
    {
        return Ok(());
    }
    Err(laravel::abort(404))
}

async fn redirect_after_payment(
    query: QrisQuery,
    order: &RentalQrisOrder,
    operator: bool,
) -> laravel::Result<Redirect> {
    if operator {
        return Ok(Redirect::to(format!(
            "/dashboard?section=Booking&booking={}",
            order.booking_id
        )));
    }
    if query.catalog != Some(true) {
        return Ok(Redirect::to("/dashboard"));
    }
    let order = RentalQrisOrder::find(order.id).await?.or_abort(404)?;
    inertia::flash(
        "catalog_qris",
        json!({
            "id": order.booking_id,
            "qris_status": order.status,
            "qris_url": order.qr_url,
            "qris_expires_at": order.expires_at,
            "qris_review_reason": order.review_reason,
        }),
    )?;
    Ok(super::welcome::catalog_redirect(query.date.as_deref()))
}

pub async fn notify(
    config: Section<Midtrans>,
    Valid(input): Valid<Notification>,
) -> laravel::Result<Json<serde_json::Value>> {
    let key = config.sandbox_key().or_abort(503)?;
    let secret = config
        .signature_secret_key
        .as_deref()
        .map(str::trim)
        .filter(|key| !key.is_empty())
        .or_abort(503)?;
    if !midtrans::signed(
        secret,
        &input.order_id,
        &input.status_code,
        &input.gross_amount,
        &input.signature_key,
    ) {
        return Err(laravel::abort(403));
    }
    if let Some(order) = RentalQrisOrder::query()
        .filter(RentalQrisOrder::order_id.eq(&input.order_id))
        .first()
        .await?
    {
        let transaction = midtrans::status(key, &order.order_id)
            .await
            .map_err(|_| laravel::abort(503))?
            .or_abort(503)?;
        apply(&order, &transaction).await?;
    }
    Ok(Json(json!({ "received": true })))
}

async fn apply(original: &RentalQrisOrder, transaction: &Transaction) -> laravel::Result<()> {
    db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(original.booking_id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        let mut order = RentalQrisOrder::find(original.id).await?.or_abort(404)?;
        if order.status == "review" {
            return Ok(());
        }
        if transaction.order_id != order.order_id
            || transaction.payment_type != "qris"
            || laravel::str::Uuid::parse_str(&transaction.transaction_id).is_err()
            || order
                .transaction_id
                .as_deref()
                .is_some_and(|id| id != transaction.transaction_id)
            || transaction.rupiah() != Some(order.amount)
            || booking.payment_option == "cash"
            || booking.qris_amount() != order.amount
        {
            return flag(
                &mut order,
                "Identitas atau nominal transaksi Midtrans berbeda dari booking.",
            )
            .await;
        }
        if matches!(
            transaction.transaction_status.as_str(),
            "refund" | "partial_refund" | "chargeback" | "partial_chargeback"
        ) {
            return flag(
                &mut order,
                "Midtrans melaporkan pengembalian dana atau sengketa transaksi.",
            )
            .await;
        }
        if order.status == "paid" {
            return Ok(());
        }
        let transaction_id = Some(transaction.transaction_id.as_str());
        match transaction.transaction_status.as_str() {
            "pending" if matches!(order.status.as_str(), "creating" | "pending") => {
                let qr_url = transaction.qr_url().or_else(|| order.qr_url.clone());
                update!(order {
                    status: "pending",
                    transaction_id: transaction_id,
                    qr_url: qr_url
                })
                .await?;
            }
            "expire" => {
                update!(order {
                    status: "expired",
                    transaction_id: transaction_id,
                    qr_url: None::<String>
                })
                .await?;
            }
            "deny" | "cancel" | "failure" => {
                update!(order {
                    status: "failed",
                    transaction_id: transaction_id,
                    qr_url: None::<String>
                })
                .await?;
            }
            "settlement"
                if transaction.status_code == "200"
                    && transaction
                        .fraud_status
                        .as_deref()
                        .is_none_or(|status| status.eq_ignore_ascii_case("accept")) =>
            {
                let now = laravel::now().timestamp().as_millisecond();
                let paid_at = transaction.paid_at().unwrap_or(now);
                let another_payment = RentalPayment::query()
                    .filter(RentalPayment::booking_id.eq(booking.id))
                    .first()
                    .await?
                    .is_some();
                if another_payment
                    || booking.effective_status(now) != "pending"
                    || (!booking.walk_in_start_now && booking.starts_at <= now)
                    || paid_at > order.expires_at
                    || paid_at < order.created_at_ms
                {
                    update!(order {
                        transaction_id: transaction_id,
                        settled_at: Some(paid_at)
                    })
                    .await?;
                    return flag(
                        &mut order,
                        "Pembayaran diterima saat booking sudah melewati batas atau memiliki pembayaran lain.",
                    )
                    .await;
                }
                create!(RentalPayment {
                    booking_id: booking.id,
                    method: "qris",
                    provider: "midtrans_qris",
                    amount: order.amount,
                    reference: &order.order_id,
                    submitted_at: order.created_at_ms,
                    verified_at: Some(paid_at),
                })
                .await?;
                update!(booking { status: "confirmed" }).await?;
                update!(order {
                    status: "paid",
                    transaction_id: transaction_id,
                    settled_at: Some(paid_at),
                    qr_url: None::<String>
                })
                .await?;
                RentalActivity::record(
                    None::<u64>,
                    Some(booking.id),
                    if booking.payment_option == "qris" && order.amount < booking.amount {
                        "DP QRIS terverifikasi oleh Midtrans Sandbox"
                    } else {
                        "Pembayaran QRIS terverifikasi oleh Midtrans Sandbox"
                    },
                )
                .await?;
            }
            "settlement" => return flag(&mut order, "Status settlement Midtrans memerlukan pemeriksaan.").await,
            _ => {}
        }
        Ok(())
    })
    .await
}

async fn flag(order: &mut RentalQrisOrder, reason: &str) -> laravel::Result<()> {
    update!(order {
        status: "review",
        review_reason: Some(reason),
        qr_url: None::<String>
    })
    .await?;
    RentalActivity::record(
        None::<u64>,
        Some(order.booking_id),
        "Transaksi QRIS memerlukan pemeriksaan Finance",
    )
    .await
}

fn gateway_error(error: GatewayError) -> laravel::Result<Redirect> {
    let message = match error {
        GatewayError::Unauthorized => "Midtrans menolak akses. Periksa Server Key Sandbox dan izin Core API.",
        GatewayError::Rejected => "Midtrans menolak pembuatan QRIS. Periksa aktivasi metode QRIS di Sandbox.",
        GatewayError::Unavailable => "Midtrans belum bisa dihubungi. Coba lagi dengan booking yang sama.",
    };
    invalid!(qris => message);
}
