use laravel::model::{BelongsTo, model};
use laravel::time::Timestamp;
use serde::Serialize;

use super::{RentalProduct, User};

#[model]
pub struct RentalBooking {
    pub id: u64,
    pub request_id: String,
    pub user_id: Option<u64>,
    pub walk_in_name: Option<String>,
    pub walk_in_phone: Option<String>,
    pub booked_by: Option<u64>,
    #[default]
    pub walk_in_start_now: bool,
    pub product_id: u64,
    pub voucher_id: Option<u64>,
    pub starts_at: i64,
    pub ends_at: i64,
    pub duration: i32,
    pub quantity: i32,
    pub unit_price: i64,
    #[default]
    pub extra_rate: i64,
    #[default]
    pub delivery_fee: i64,
    pub destination: Option<String>,
    #[default]
    pub points: i32,
    #[default]
    pub extension_periods: i32,
    #[default]
    pub discount: i64,
    pub amount: i64,
    #[default]
    pub deposit_rate: i32,
    #[default]
    pub late_fee_rate: i32,
    #[default]
    pub late_fee_amount: i64,
    pub late_fee_paid_at: Option<i64>,
    pub late_fee_paid_by: Option<u64>,
    #[default]
    pub payment_option: String,
    pub payment_due_at: i64,
    #[default]
    pub status: String,
    pub created_at: Timestamp,
    #[belongs_to]
    pub user: BelongsTo<Option<User>>,
    #[belongs_to]
    pub product: BelongsTo<RentalProduct>,
}

#[model]
pub struct RentalPayment {
    pub id: u64,
    pub booking_id: u64,
    pub method: String,
    #[default]
    pub provider: String,
    pub amount: i64,
    pub reference: String,
    pub submitted_at: i64,
    pub verified_at: Option<i64>,
    pub verified_by: Option<u64>,
    pub rejected_at: Option<i64>,
    pub rejected_by: Option<u64>,
    pub rejection_reason: Option<String>,
}

#[model]
pub struct RentalCashReceipt {
    pub id: u64,
    pub booking_id: u64,
    pub recorded_by: u64,
    pub amount: i64,
    pub received_at: i64,
}

#[model]
pub struct RentalHandover {
    pub id: u64,
    pub booking_id: u64,
    pub staff_id: u64,
    pub kind: String,
    pub notes: String,
    pub photo: Option<String>,
    #[default]
    pub collateral: serde_json::Value,
    pub recorded_at: i64,
}

#[model]
pub struct RentalReview {
    pub id: u64,
    pub booking_id: u64,
    pub rating: i32,
    pub comment: String,
    pub created_at: Timestamp,
}

#[model(table = "rental_activity")]
pub struct RentalActivity {
    pub id: u64,
    pub actor_id: Option<u64>,
    pub booking_id: Option<u64>,
    pub label: String,
    pub recorded_at: i64,
}

#[derive(laravel::db::FromRow, Serialize)]
pub struct BookingSettings {
    pub deposit_rate: i32,
    pub late_fee_rate: i32,
}

impl BookingSettings {
    pub async fn current() -> laravel::Result<Self> {
        use laravel::prelude::*;
        laravel::db::query!("SELECT deposit_rate, late_fee_rate FROM rental_booking_settings WHERE id = 1")
            .select_one_as()
            .await?
            .or_abort(500)
    }
}

impl RentalBooking {
    pub fn late_fee_at(&self, returned_at: i64) -> laravel::Result<i64> {
        if returned_at <= self.ends_at || self.late_fee_rate == 0 {
            return Ok(0);
        }
        let delay = returned_at - self.ends_at;
        let period = (self.ends_at - self.starts_at) / i64::from(self.duration);
        let periods = delay / period + i64::from(delay % period != 0);
        let fee = i128::from(self.unit_price * i64::from(self.quantity) + self.extra_rate)
            * i128::from(self.late_fee_rate)
            * i128::from(periods);
        i64::try_from((fee + 99) / 100).map_err(|_| laravel::abort(422))
    }

    pub fn qris_amount(&self) -> i64 {
        if self.payment_option == "qris" {
            (self.amount * i64::from(self.deposit_rate) + 99) / 100
        } else {
            self.amount
        }
    }

    pub async fn paid_amount(&self) -> laravel::Result<i64> {
        let id = self.id;
        Ok(laravel::db::query!(
            "SELECT COALESCE((SELECT amount FROM rental_payments WHERE booking_id = {id} AND verified_at IS NOT NULL), 0)
                  + COALESCE((SELECT amount FROM rental_cash_receipts WHERE booking_id = {id}), 0)"
        ).scalar::<i64>().await?.unwrap_or(0))
    }

    pub fn effective_status(&self, now: i64) -> &str {
        if self.status == "pending" && self.payment_due_at <= now {
            "expired"
        } else {
            &self.status
        }
    }

    pub async fn reserved_peak(product_id: u64, start: i64, end: i64, now: i64) -> laravel::Result<i64> {
        use laravel::db;

        let peak = db::query!("SELECT rental_reserved_peak({product_id}, {start}, {end}, {now})")
            .scalar::<i64>()
            .await?;
        Ok(peak.unwrap_or(0))
    }
}

impl RentalActivity {
    pub async fn record(actor_id: impl Into<Option<u64>>, booking_id: Option<u64>, label: &str) -> laravel::Result<()> {
        use laravel::db;
        let actor_id = actor_id.into();
        let now = laravel::now().timestamp().as_millisecond();
        db::query!(
            "INSERT INTO rental_activity (actor_id, booking_id, label, recorded_at)
             VALUES ({actor_id}, {booking_id}, {label}, {now})"
        )
        .insert()
        .await?;
        Ok(())
    }
}
