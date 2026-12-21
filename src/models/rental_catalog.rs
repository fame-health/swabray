use laravel::model::model;

#[model]
pub struct RentalBranch {
    pub id: u64,
    pub name: String,
    pub city: String,
    pub address: Option<String>,
    pub maps_url: Option<String>,
}

#[model]
pub struct RentalCategory {
    pub id: u64,
    pub name: String,
}

#[model]
pub struct RentalVoucher {
    pub id: u64,
    pub code: String,
    pub discount_percent: i32,
    #[default]
    pub active: bool,
    pub expires_at: Option<i64>,
    pub deleted_at: Option<i64>,
}

impl RentalVoucher {
    pub async fn for_booking(code: &str, now: i64) -> laravel::Result<Result<Self, &'static str>> {
        const UNAVAILABLE: &str =
            "Kode voucher tidak ditemukan atau sudah tidak aktif. Cek kodenya, atau hapus untuk lanjut.";

        let code = code.trim().to_ascii_uppercase();
        if code.is_empty() || code.len() > 20 {
            return Ok(Err(UNAVAILABLE));
        }
        let voucher = Self::query()
            .filter(Self::code.eq(code) & Self::active.eq(true) & Self::deleted_at.is_null())
            .first()
            .await?;
        Ok(match voucher {
            Some(voucher) if voucher.expires_at.is_some_and(|expires_at| expires_at <= now) => {
                Err("Voucher ini sudah kedaluwarsa. Pakai kode lain, atau hapus untuk lanjut.")
            }
            Some(voucher) => Ok(voucher),
            None => Err(UNAVAILABLE),
        })
    }
}
