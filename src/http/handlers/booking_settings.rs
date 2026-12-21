use laravel::inertia::{Page, props};
use laravel::prelude::*;
use laravel::{db, inertia};

use crate::models::{BookingSettings, RentalActivity, RentalVoucher, User};

use super::finance;

#[laravel::input]
#[validate(authenticated)]
pub struct SettingsInput {
    #[validate(min_value(1).message("DP QRIS minimal 1%."), max_value(100).message("DP QRIS maksimal 100%."))]
    deposit_rate: i32,
    #[validate(min_value(0).message("Tarif denda minimal 0%."), max_value(100).message("Tarif denda maksimal 100%."))]
    late_fee_rate: i32,
}

pub async fn edit(Authenticated(user): Authenticated<User>) -> laravel::Result<Page> {
    finance::authorize(&user)?;
    let settings = BookingSettings::current().await?;
    let vouchers = RentalVoucher::query()
        .filter(RentalVoucher::deleted_at.is_null())
        .order_by(RentalVoucher::id.desc())
        .get()
        .await?;
    Ok(inertia::render(
        "Settings",
        props! {
            account => serde_json::json!({ "name": user.name, "role": user.role }),
            settings => settings,
            vouchers => vouchers,
            now => laravel::now().timestamp().as_millisecond(),
        },
    ))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<SettingsInput>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let SettingsInput {
        deposit_rate,
        late_fee_rate,
    } = input;
    db::transaction(async |_| {
        db::query!("UPDATE rental_booking_settings SET deposit_rate = {deposit_rate}, late_fee_rate = {late_fee_rate} WHERE id = 1")
            .update()
            .await?;
        RentalActivity::record(user.id, None, &format!("Pengaturan booking diperbarui: DP {deposit_rate}%, denda {late_fee_rate}%")).await
    })
    .await?;
    inertia::flash("settings_notice", "Pengaturan booking berhasil disimpan.")?;
    Ok(Redirect::to("/admin/settings"))
}
