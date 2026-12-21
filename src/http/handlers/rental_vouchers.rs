use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia};

use crate::models::{RentalActivity, RentalVoucher, User};

use super::finance;

const DAY_MS: i64 = 86_400_000;

#[laravel::query]
pub struct VoucherPreview {
    code: Option<String>,
}

pub async fn show(Query(input): Query<VoucherPreview>) -> laravel::Result<Response> {
    let now = laravel::now().timestamp().as_millisecond();
    let response = match RentalVoucher::for_booking(input.code.as_deref().unwrap_or_default(), now).await? {
        Ok(voucher) => serde_json::json!({ "discount_percent": voucher.discount_percent }),
        Err(message) => serde_json::json!({ "message": message }),
    };
    Ok(Json(response).with_header("cache-control", "no-store").into_response())
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewVoucher {
    #[validate(min_value(1).message("Diskon minimal 1%."), max_value(99).message("Diskon maksimal 99%."))]
    discount_percent: i32,
    #[validate(required, max_length(36))]
    request_id: String,
    #[validate(max_length(20))]
    code: Option<String>,
    #[validate(min_value(1).message("Masa aktif minimal 1 hari."), max_value(365).message("Masa aktif maksimal 365 hari."))]
    duration_days: Option<i32>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct UpdatedVoucher {
    #[validate(required, max_length(20))]
    code: String,
    #[validate(min_value(1).message("Diskon minimal 1%."), max_value(99).message("Diskon maksimal 99%."))]
    discount_percent: i32,
    #[validate(min_value(1).message("Masa aktif minimal 1 hari."), max_value(365).message("Masa aktif maksimal 365 hari."))]
    duration_days: Option<i32>,
    active: bool,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewVoucher>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let Ok(request_id) = laravel::str::Uuid::parse_str(&input.request_id) else {
        invalid!(request_id => "Klik Buat kode kembali.");
    };
    let code = match input.code.as_deref() {
        Some(code) => normalize_code(code)?,
        None => format!("SB-{}", &request_id.simple().to_string()[..12]).to_ascii_uppercase(),
    };
    let request_id = request_id.to_string();
    let discount = input.discount_percent;
    let expires_at =
        laravel::now().timestamp().as_millisecond() + i64::from(input.duration_days.unwrap_or(30)) * DAY_MS;

    let created_code = db::transaction(async |_| {
        let id = db::query!(
            "INSERT INTO rental_vouchers (code, discount_percent, expires_at, creation_request_id)
             VALUES ({code}, {discount}, {expires_at}, {request_id}) ON CONFLICT DO NOTHING RETURNING id"
        )
        .scalar::<u64>()
        .await?;
        if id.is_some() {
            RentalActivity::record(
                user.id,
                None,
                &format!("Voucher {code} dibuat dengan diskon {discount}%"),
            )
            .await?;
            return Ok(code);
        }

        if let Some(existing) = db::query!(
            "SELECT code FROM rental_vouchers WHERE creation_request_id = {request_id} AND deleted_at IS NULL"
        )
        .scalar::<String>()
        .await?
        {
            return Ok(existing);
        }
        if input.code.is_some() {
            invalid!(code => "Kode voucher sudah pernah digunakan. Pilih kode lain.");
        }
        invalid!(request_id => "Kode ini sudah tercatat. Klik Buat voucher kembali.");
    })
    .await?;

    inertia::flash("generated_voucher", created_code)?;
    Ok(Redirect::to("/admin/settings"))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<UpdatedVoucher>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let code = normalize_code(&input.code)?;
    db::transaction(async |_| {
        let mut voucher = RentalVoucher::query()
            .filter(RentalVoucher::id.eq(id) & RentalVoucher::deleted_at.is_null())
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        let expires_at = input.duration_days.map_or(voucher.expires_at, |days| {
            Some(laravel::now().timestamp().as_millisecond() + i64::from(days) * DAY_MS)
        });
        let result = update!(voucher {
            code: &code,
            discount_percent: input.discount_percent,
            active: input.active,
            expires_at: expires_at,
        })
        .await;
        if result.as_ref().is_err_and(db::is_unique_violation) {
            invalid!(code => "Kode voucher sudah pernah digunakan. Pilih kode lain.");
        }
        result?;
        RentalActivity::record(user.id, None, &format!("Voucher {code} diperbarui")).await
    })
    .await?;
    inertia::flash("voucher_notice", format!("Voucher {code} diperbarui."))?;
    Ok(Redirect::to("/admin/settings"))
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let code = db::transaction(async |_| {
        let mut voucher = RentalVoucher::query()
            .filter(RentalVoucher::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        if voucher.deleted_at.is_none() {
            update!(voucher {
                active: false,
                deleted_at: Some(laravel::now().timestamp().as_millisecond())
            })
            .await?;
            RentalActivity::record(user.id, None, &format!("Voucher {} dihapus", voucher.code)).await?;
        }
        Ok(voucher.code)
    })
    .await?;
    inertia::flash("voucher_notice", format!("Voucher {code} dihapus."))?;
    Ok(Redirect::to("/admin/settings"))
}

fn normalize_code(code: &str) -> laravel::Result<String> {
    let code = code.trim().to_ascii_uppercase();
    if !(3..=20).contains(&code.len())
        || !code.starts_with(|character: char| character.is_ascii_alphanumeric())
        || !code
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_'))
    {
        invalid!(code => "Gunakan 3–20 karakter. Awali dengan huruf atau angka, lalu gunakan huruf, angka, tanda hubung, atau garis bawah.");
    }
    Ok(code)
}
