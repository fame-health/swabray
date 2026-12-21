use laravel::{db, time::Timestamp};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use super::{Reply, unsafe_text};
use crate::models::{BookingSettings, chatbot::now_ms};

#[derive(Deserialize, Default)]
#[serde(deny_unknown_fields)]
pub struct Lookup {
    pub intent: String,
    pub keywords: String,
    pub budget: Option<i64>,
    pub start: Option<String>,
    pub duration: i32,
}

#[derive(db::FromRow, Serialize)]
pub struct Card {
    pub slug: String,
    pub name: String,
    pub category: String,
    pub image_key: Option<String>,
    pub city: String,
    pub unit: String,
    pub price: i64,
    pub available: i64,
    description: String,
    branch: String,
    stock: i32,
    maintenance: bool,
}

impl Lookup {
    pub async fn products(&self) -> laravel::Result<Vec<Card>> {
        let now = now_ms();
        let start = if let Some(start) = &self.start {
            if start.len() != 16 {
                return Err(laravel::abort(422));
            }
            format!("{start}:00+07:00")
                .parse::<Timestamp>()
                .map_err(|_| laravel::abort(422))?
                .as_millisecond()
        } else {
            now
        };
        let duration = self.duration;
        let budget = self.budget.unwrap_or(3_000_000_000);
        if !(now..=now + 366 * 86_400_000).contains(&start)
            || !(1..=30).contains(&duration)
            || !(1..=3_000_000_000).contains(&budget)
            || self.keywords.chars().count() > 90
            || self.keywords.contains('\0')
        {
            return Err(laravel::abort(422));
        }
        let search = self.keywords.trim().to_lowercase();
        let mut products=db::query!("WITH matches AS (
            SELECT p.id,p.name,p.slug,p.image_key,p.unit,p.stock,p.maintenance,b.city,b.name AS branch,c.name AS category,
                left(p.description,350) AS description,rental_rate(p.id,{start}) AS price,
                CASE WHEN p.maintenance THEN 0::bigint ELSE greatest(0,p.stock-rental_reserved_peak(
                    p.id,{start},{start}::bigint+{duration}::integer*CASE WHEN p.unit='jam' THEN 3600000::bigint ELSE 86400000::bigint END,{now})) END AS available
            FROM rental_products p JOIN rental_branches b ON b.id=p.branch_id JOIN rental_categories c ON c.id=p.category_id
            WHERE p.active AND (p.unit<>'jam' OR {duration}<=24)
            AND NOT EXISTS (SELECT 1 FROM unnest(string_to_array({search},' ')) term
                WHERE strpos(lower(concat_ws(' ',p.name,p.slug,p.description,p.location,c.name,b.city,b.name)),term)=0)
        ) SELECT * FROM matches WHERE price*{duration}<={budget} ORDER BY (available>0) DESC,price,id LIMIT 4")
            .select_as::<Card>().await?;
        products.retain(|card| {
            !unsafe_text(&format!(
                "{} {} {} {} {}",
                card.name, card.description, card.branch, card.city, card.category
            ))
        });
        Ok(products)
    }
}

pub async fn bookings(user: Option<u64>, number: Option<i64>) -> laravel::Result<Reply> {
    let Some(user) = user else {
        return Ok(
            Reply::text("Masuk terlebih dahulu untuk melihat status booking milikmu.")
                .link("/login")
                .private(),
        );
    };
    let orders = db::query!(
        "SELECT concat('SB-',b.id,' · ',p.name,' — ',CASE b.status
        WHEN 'pending' THEN 'menunggu pembayaran' WHEN 'confirmed' THEN 'dikonfirmasi'
        WHEN 'checked_in' THEN 'sudah diambil' WHEN 'in_use' THEN 'sedang disewa'
        WHEN 'checked_out' THEN 'dikembalikan' WHEN 'completed' THEN 'selesai'
        WHEN 'cancelled' THEN 'dibatalkan' WHEN 'expired' THEN 'kedaluwarsa' ELSE 'lihat dashboard' END,
        ', mulai ',to_char(to_timestamp(b.starts_at/1000.0) AT TIME ZONE 'Asia/Jakarta','DD-MM-YYYY HH24:MI'),' WIB')
        FROM rental_bookings b JOIN rental_products p ON p.id=b.product_id
        WHERE b.user_id={user} AND ({number}::bigint IS NULL OR b.id={number}) ORDER BY b.id DESC LIMIT 3"
    )
    .select_as::<String>()
    .await?;
    let answer = if orders.is_empty() {
        "Tidak ada booking yang cocok di akunmu.".to_owned()
    } else {
        format!("Status booking di akunmu\n{}", orders.join("\n"))
    };
    Ok(Reply::text(&answer).link("/dashboard?section=Booking").private())
}

pub const GUIDE: &str = "Pilih produk di katalog, tentukan jadwal dan durasi, lalu masuk untuk booking. Periksa total sewa, gunakan voucher jika ada, dan selesaikan pembayaran. Tunjukkan kode booking saat pengambilan dan kembalikan sesuai jadwal.";

pub async fn rules() -> laravel::Result<String> {
    let settings = BookingSettings::current().await?;
    Ok(format!(
        "DP QRIS {}% jika opsi ini tersedia. Pelunasan di cabang. Denda keterlambatan {}% per periode sewa. Durasi maksimal 24 jam atau 30 hari sesuai satuan produk.",
        settings.deposit_rate, settings.late_fee_rate
    ))
}

pub async fn branches() -> laravel::Result<Vec<String>> {
    db::query!("SELECT concat_ws(' · ',name,city,address) FROM rental_branches ORDER BY name,id LIMIT 30")
        .select_as::<String>()
        .await
}

pub async fn profile() -> laravel::Result<Value> {
    let branches = branches()
        .await?
        .into_iter()
        .filter(|s| !unsafe_text(s))
        .collect::<Vec<_>>();
    Ok(
        json!({"usaha":"SewaBray, platform sewa barang dan ruangan per jam atau hari",
        "cara_sewa":GUIDE,"ketentuan":rules().await?,"cabang":branches}),
    )
}

pub async fn local(question: &str, previous: Option<&str>) -> laravel::Result<Option<Reply>> {
    if question.contains("cara sewa") || question.contains("cara booking") || question.contains("cara menyewa") {
        return Ok(Some(Reply::text(GUIDE).link("/#cara-sewa")));
    }
    if ["uang muka", "denda", "dp ", "qris"]
        .iter()
        .any(|t| question.contains(t))
    {
        return Ok(Some(Reply::text(&rules().await?).link("/#cara-sewa")));
    }
    if ["alamat", "lokasi cabang", "daftar cabang"]
        .iter()
        .any(|t| question.contains(t))
    {
        let list = branches().await?;
        return Ok((!list.is_empty()).then(|| Reply::text(&list.join("\n")).link("/#katalog")));
    }
    if [
        "syarat",
        "ketentuan",
        "kebijakan",
        "refund",
        "jam buka",
        "jam operasional",
        "promo",
        "akhir pekan",
        "besok",
        "lusa",
        "tanggal",
        "anggaran",
        "bujet",
        "budget",
        "di bawah",
    ]
    .iter()
    .any(|t| question.contains(t))
    {
        return Ok(None);
    }
    let terms = question
        .split(|c: char| !c.is_alphanumeric())
        .filter(|s| s.chars().count() >= 3)
        .filter(|t| {
            ![
                "ada",
                "saya",
                "ini",
                "yang",
                "sewa",
                "bisa",
                "mau",
                "apa",
                "berapa",
                "harga",
                "stok",
                "tersedia",
                "untuk",
                "cari",
                "pilihan",
                "rekomendasi",
            ]
            .contains(t)
        })
        .take(10)
        .collect::<Vec<_>>()
        .join(" ");
    let found=db::query!("SELECT term FROM unnest(string_to_array({terms},' ')) term
        WHERE EXISTS(SELECT 1 FROM rental_products p JOIN rental_categories c ON c.id=p.category_id
        JOIN rental_branches b ON p.branch_id=b.id WHERE active AND term=ANY(string_to_array(lower(concat_ws(' ',p.name,p.slug,c.name,b.city)),' ')))
        ORDER BY length(term) DESC,term LIMIT 3").select_as::<String>().await?;
    let mut query = found.join(" ");
    if query.is_empty()
        && ["stok", "harganya", "tersedia", "yang itu", "lokasinya"]
            .iter()
            .any(|s| question.contains(s))
    {
        query = previous.unwrap_or_default().to_owned();
    }
    if query.is_empty()
        && !["lihat katalog", "rekomendasi sewa", "produk apa"]
            .iter()
            .any(|s| question.contains(s))
    {
        return Ok(None);
    }
    let products = Lookup {
        keywords: query,
        duration: 1,
        ..Default::default()
    }
    .products()
    .await?;
    if products.is_empty() {
        return Ok(None);
    }
    Ok(Some(Reply::text("Berikut tarif dan sisa unit mulai sekarang untuk satu periode sewa. Pilih produk untuk memeriksa tanggal lain.")
        .products(products)))
}
