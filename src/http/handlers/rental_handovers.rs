use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBooking, RentalHandover, RentalQrisOrder, User};

#[laravel::input]
#[validate(authenticated)]
pub struct HandoverInput {
    #[validate(required, max_length(20))]
    action: String,
    #[validate(max_length(500))]
    notes: Option<String>,
    #[serde(default)]
    #[validate(max_items(4), distinct, each(one_of("ktp", "ktm", "sim", "other")))]
    collateral: Vec<String>,
    #[validate(max_length(60))]
    other_collateral: Option<String>,
    #[serde(default)]
    #[validate(max_items(1007), distinct)]
    units: Vec<u64>,
    #[validate(max_length(700000))]
    photo: Option<String>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<HandoverInput>,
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
        let (status, handover, label) = match (booking.status.as_str(), input.action.as_str()) {
            ("confirmed", "pickup") => ("checked_in", Some("pickup"), "Pengambilan dicatat"),
            ("checked_in", "start") => ("in_use", None, "Penyewaan dimulai"),
            ("in_use", "return") => ("checked_out", Some("return"), "Pengembalian dicatat"),
            ("checked_out", "complete") => ("completed", None, "Serah terima selesai"),
            _ => invalid!(action => "Tindakan ini tidak berlaku untuk status saat ini."),
        };
        if handover == Some("pickup") && booking.payment_option != "legacy" {
            if booking.paid_amount().await? < booking.amount {
                invalid!(action => "Selesaikan pelunasan di cabang sebelum mengambil barang.");
            }
            if booking.payment_option == "qris" {
                let order = RentalQrisOrder::query()
                    .filter(RentalQrisOrder::booking_id.eq(id))
                    .first()
                    .await?;
                if !order.is_some_and(|order| order.status == "paid") {
                    invalid!(action => "Status QRIS perlu diperiksa Finance sebelum serah terima.");
                }
            }
        }
        if status == "completed" && booking.late_fee_amount > 0 && booking.late_fee_paid_at.is_none() {
            invalid!(action => "Catat pembayaran denda sebelum menyelesaikan serah terima.");
        }
        let mut late_fee_amount = booking.late_fee_amount;
        if let Some(kind) = handover {
            let notes = input.notes.as_deref().unwrap_or_default().trim();
            if notes.is_empty() {
                invalid!(notes => "Catat kondisi barang sebelum melanjutkan.");
            }
            let recorded_at = laravel::now().timestamp().as_millisecond();
            if kind == "return" {
                late_fee_amount = booking.late_fee_at(recorded_at)?;
            }
            let collateral = if kind == "pickup" {
                pickup_collateral(&input)?
            } else {
                Vec::new()
            };
            if kind == "pickup" {
                super::rental_units::assign(id, &input.units).await?;
            } else if !input.units.is_empty() {
                let scans = &input.units;
                let found = db::query!(
                    "SELECT count(*) FROM rental_assignments WHERE booking_id={id} AND unit_id IN ({...scans})"
                )
                .scalar::<i64>()
                .await?;
                if found != Some(scans.len() as i64) {
                    invalid!(units=>"QR bukan milik booking ini.")
                }
            }
            if let Some(photo) = &input.photo
                && !photo.strip_prefix("data:image/jpeg;base64,/9j/").is_some_and(|data| {
                    data.len() > 20 && data.bytes().all(|c| c.is_ascii_alphanumeric() || b"+/=".contains(&c))
                })
            {
                invalid!(photo=>"Gunakan foto JPEG yang valid.");
            }
            create!(RentalHandover {
                booking_id: id,
                staff_id: user.id,
                kind: kind,
                photo: input.photo.as_deref(),
                notes: notes,
                collateral: serde_json::json!(collateral),
                recorded_at: recorded_at,
            })
            .await?;
        }
        update!(booking {
            status: status,
            late_fee_amount: late_fee_amount
        })
        .await?;
        RentalActivity::record(user.id, Some(id), label).await
    })
    .await?;
    Ok(Redirect::to("/dashboard"))
}

fn pickup_collateral(input: &HandoverInput) -> laravel::Result<Vec<String>> {
    let mut labels = Vec::new();
    for (kind, label) in [("ktp", "KTP"), ("ktm", "KTM"), ("sim", "SIM")] {
        if input.collateral.iter().any(|selected| selected == kind) {
            labels.push(label.to_owned());
        }
    }
    if input.collateral.iter().any(|selected| selected == "other") {
        let Some(label) = input
            .other_collateral
            .as_deref()
            .map(str::trim)
            .filter(|label| !label.is_empty())
        else {
            invalid!(other_collateral => "Isi jenis jaminan lainnya.");
        };
        labels.push(format!("Lainnya · {label}"));
    }
    Ok(labels)
}
