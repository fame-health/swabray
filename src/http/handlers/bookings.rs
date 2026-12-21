use laravel::auth::Auth;
use laravel::db;
use laravel::inertia;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{
    BookingSettings, RentalActivity, RentalBooking, RentalPayment, RentalProduct, RentalQrisOrder, RentalVoucher, User,
};

#[laravel::input]
#[validate(anyone)]
pub struct NewBooking {
    #[validate(required, max_length(40))]
    product: String,
    #[validate(required, max_length(36))]
    request_id: String,
    #[validate(min_value(1))]
    starts_at: i64,
    #[validate(min_value(1), max_value(30))]
    duration: i32,
    #[validate(min_value(1), max_value(999))]
    quantity: i32,
    #[validate(max_length(20).message("Kode voucher terlalu panjang. Cek kodenya, atau hapus untuk lanjut."))]
    voucher: Option<String>,
    #[validate(required.message("Pilih cara bayar untuk melanjutkan."), max_length(8).message("Pilih QRIS atau Tunai di cabang."))]
    payment_option: String,
    deposit_rate: Option<i32>,
    late_fee_rate: Option<i32>,
    #[validate(max_length(10))]
    catalog_date: Option<String>,
    #[validate(max_length(80))]
    customer_name: Option<String>,
    #[validate(max_length(40))]
    customer_phone: Option<String>,
    #[serde(default)]
    start_now: bool,
    #[serde(default)]
    pay_in_full: bool,
    #[serde(default)]
    #[validate(max_items(8), distinct)]
    extras: Vec<u64>,
    bundle: Option<u64>,
    zone: Option<u64>,
    #[validate(max_length(250))]
    address: Option<String>,
    #[serde(default)]
    #[validate(min_value(0), max_value(1000000))]
    points: i32,
    expected_amount: Option<i64>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewBooking>,
) -> laravel::Result<Redirect> {
    if user.role != "customer" {
        return Err(laravel::abort(403));
    }
    let booking = persist(&user, &input, None).await?;
    if booking.payment_option == "qris" {
        inertia::flash("booked_qris_id", booking.id)?;
    }
    Ok(Redirect::to("/dashboard"))
}

pub async fn store_from_catalog(auth: Auth<User>, Valid(input): Valid<NewBooking>) -> laravel::Result<Redirect> {
    let Some(user) = auth.user().await? else {
        invalid!(catalog_login => "Masuk untuk melanjutkan booking.");
    };
    if user.role != "customer" {
        invalid!(catalog_role => "Gunakan akun pelanggan untuk membuat booking.");
    }
    let booking = persist(&user, &input, None).await?;
    inertia::flash("catalog_booking_id", booking.id)?;
    inertia::flash(
        "catalog_payment",
        serde_json::json!({
            "option": booking.payment_option,
            "deposit_rate": booking.deposit_rate,
            "due": booking.qris_amount(),
            "remaining": booking.amount - booking.qris_amount(),
            "due_at": booking.payment_due_at,
        }),
    )?;
    Ok(super::welcome::catalog_redirect(input.catalog_date.as_deref()))
}

pub async fn store_walk_in(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewBooking>,
) -> laravel::Result<Redirect> {
    if !user.handles_rentals() {
        return Err(laravel::abort(403));
    }
    let Some(name) = input
        .customer_name
        .as_deref()
        .map(str::trim)
        .filter(|name| !name.is_empty())
    else {
        invalid!(customer_name => "Masukkan nama pelanggan.");
    };
    let booking = persist(&user, &input, Some(name)).await?;
    Ok(Redirect::to(format!(
        "/dashboard?section=Booking&booking={}",
        booking.id
    )))
}

async fn persist(actor: &User, input: &NewBooking, walk_in_name: Option<&str>) -> laravel::Result<RentalBooking> {
    if laravel::str::Uuid::parse_str(&input.request_id).is_err() {
        invalid!(request_id => "Muat ulang formulir booking.");
    }
    if !matches!(input.payment_option.as_str(), "qris" | "cash") {
        invalid!(payment_option => "Pilih QRIS atau Tunai di cabang.");
    }
    if input.pay_in_full && (walk_in_name.is_none() || input.payment_option != "qris") {
        invalid!(payment_option => "QRIS lunas tersedia untuk booking langsung di cabang.");
    }

    let user_id = walk_in_name.is_none().then_some(actor.id);
    let booked_by = walk_in_name.map(|_| actor.id);
    let walk_in_phone = walk_in_name
        .and(input.customer_phone.as_deref())
        .map(str::trim)
        .filter(|phone| !phone.is_empty());
    let immediate = walk_in_name.is_some() && input.start_now;

    db::transaction(async |_| {
        let items = RentalProduct::query()
            .filter(RentalProduct::slug.eq(&input.product) | RentalProduct::id.is_in(&input.extras))
            .order_by(RentalProduct::id.asc()).lock_for_update().get().await?;
        let product = items.iter().find(|p| p.slug==input.product).or_abort(404)?;
        actor.check_branch(product.id).await?;
        let owner = if user_id.is_some() {
            RentalBooking::user_id.eq(user_id)
        } else {
            RentalBooking::booked_by.eq(booked_by)
        };
        if let Some(existing) = RentalBooking::query()
            .filter(owner & RentalBooking::request_id.eq(&input.request_id))
            .first()
            .await?
        {
            return Ok(existing);
        }
        let now = laravel::now().timestamp().as_millisecond();
        if let Some(member) = user_id {
            User::query().filter(User::id.eq(member)).lock_for_update().first().await?.or_abort(404)?;
            if db::query!("SELECT EXISTS(SELECT 1 FROM rental_blocks WHERE user_id={member} AND lifted_at IS NULL)")
                .scalar::<bool>().await? == Some(true) {
                invalid!(product => "Akun ini dibatasi untuk pemesanan baru. Hubungi admin.");
            }
        }
        let starts_at = if immediate { now } else { input.starts_at };
        if (!immediate && starts_at <= now) || starts_at > now + 366 * 86_400_000 {
            invalid!(starts_at => "Pilih jadwal mendatang dalam 12 bulan.");
        }
        if product.unit == "jam" && input.duration > 24 {
            invalid!(duration => "Durasi sewa per jam maksimal 24 jam.");
        }
        if product.maintenance || !product.active {
            invalid!(product => "Barang ini sedang tidak bisa disewa.");
        }
        let end = starts_at + i64::from(input.duration) * product.period_millis();
        let reserved = RentalBooking::reserved_peak(product.id, starts_at, end, now).await?;
        if reserved + i64::from(input.quantity) > i64::from(product.stock) {
            invalid!(quantity => "Unit tidak cukup untuk jadwal tersebut. Pilih waktu atau jumlah lain.");
        }
        let voucher = if let Some(code) = input.voucher.as_deref().map(str::trim).filter(|code| !code.is_empty()) {
            match RentalVoucher::for_booking(code, now).await? {
                Ok(voucher) => Some(voucher),
                Err(message) => invalid!(voucher => message),
            }
        } else {
            None
        };
        if items.len()!=input.extras.len()+1 {
            invalid!(extras => "Barang tambahan tidak valid.");
        }
        let price=rate(product.id,starts_at).await?;
        let mut extra_rate=0;
        let mut lines=Vec::new();
        for item in items.iter().filter(|p| p.id!=product.id) {
            if !item.active || item.maintenance || item.branch_id!=product.branch_id || item.unit!=product.unit
                || item.vendor_id!=product.vendor_id || RentalBooking::reserved_peak(item.id,starts_at,end,now).await?>=i64::from(item.stock) {
                invalid!(extras => "Barang tambahan tidak tersedia pada jadwal tersebut.");
            }
            let line_price=rate(item.id,starts_at).await?;
            extra_rate+=line_price;
            lines.push((item.id,line_price));
        }
        let periods=i64::from(input.duration);
        let subtotal = (price * i64::from(input.quantity)+extra_rate)*periods;
        let mut discount = voucher.as_ref().map_or(0, |item| subtotal * i64::from(item.discount_percent) / 100);
        if let Some(bundle) = input.bundle {
            if lines.len()!=1 || voucher.is_some() || input.quantity!=1 {
                invalid!(bundle => "Paket berlaku untuk satu pasang barang tanpa voucher.");
            }
            let extra=lines[0].0;
            let Some(percent)=db::query!("SELECT percent FROM rental_bundles WHERE id={bundle} AND product_id={product.id} AND extra_id={extra}")
                .scalar::<i32>().await? else {invalid!(bundle=>"Paket tidak tersedia.")};
            discount=subtotal*i64::from(percent)/100;
        }
        if input.points>0 {
            let balance=db::query!("SELECT rental_points({user_id},{now})").scalar::<i64>().await?.unwrap_or(0);
            let redeem=i64::from(input.points)*100;
            if user_id.is_none() || i64::from(input.points)>balance || redeem>=subtotal-discount {
                invalid!(points=>"Poin tidak cukup atau melebihi nilai sewa.");
            }
            discount+=redeem;
        }
        let (delivery_fee,destination)=if let Some(zone)=input.zone {
            let Some(address)=input.address.as_deref().filter(|v| !v.trim().is_empty()) else {invalid!(address=>"Isi alamat pengiriman.")};
            let Some(area)=db::query!("SELECT name, km::bigint*per_km AS fee FROM rental_delivery_zones WHERE id={zone} AND branch_id={product.branch_id}")
                .select_one_as::<Delivery>().await? else {invalid!(zone=>"Zona pengiriman tidak tersedia.")};
            (area.fee,Some(format!("{} · {address}",area.name)))
        } else {(0,None)};
        let amount=subtotal-discount+delivery_fee;
        if input.expected_amount.is_some_and(|expected|expected!=amount) {
            invalid!(product=>"Tarif berubah. Cek kembali jadwal dan total sewa.");
        }
        let settings = BookingSettings::current().await?;
        if (input.payment_option == "qris"
            && !input.pay_in_full
            && input.deposit_rate.is_some_and(|rate| rate != settings.deposit_rate))
            || input.late_fee_rate.is_some_and(|rate| rate != settings.late_fee_rate)
        {
            invalid!(booking_settings => "Ketentuan DP atau denda berubah. Perbarui halaman untuk melihat tarif terbaru.");
        }
        let payment_due_at = if immediate {
            now + 15 * 60_000
        } else if input.payment_option == "cash" {
            starts_at
        } else {
            (now + 15 * 60_000).min(starts_at)
        };
        let booking = create!(RentalBooking {
            request_id: &input.request_id,
            user_id: user_id,
            walk_in_name: walk_in_name,
            walk_in_phone: walk_in_phone,
            booked_by: booked_by,
            walk_in_start_now: immediate,
            product_id: product.id,
            voucher_id: voucher.map(|item| item.id),
            starts_at: starts_at,
            ends_at: end,
            duration: input.duration,
            quantity: input.quantity,
            unit_price: price,
            extra_rate: extra_rate,
            points: input.points,
            delivery_fee: delivery_fee,
            destination: destination,
            discount: discount,
            deposit_rate: if input.pay_in_full { 100 } else { settings.deposit_rate },
            late_fee_rate: settings.late_fee_rate,
            amount: amount,
            payment_option: &input.payment_option,
            payment_due_at: payment_due_at,
        })
        .await?;
        for (item,line_price) in lines {
            db::query!("INSERT INTO rental_extras(booking_id,product_id,price) VALUES({booking.id},{item},{line_price})").insert().await?;
        }
        let label = if walk_in_name.is_some() {
            "Booking langsung dicatat di cabang"
        } else {
            "Booking dibuat"
        };
        RentalActivity::record(actor.id, Some(booking.id), label).await?;
        Ok(booking)
    })
    .await
}

#[derive(db::FromRow)]
struct Delivery {
    name: String,
    fee: i64,
}

async fn rate(id: u64, start: i64) -> laravel::Result<i64> {
    db::query!("SELECT rental_rate({id},{start})")
        .scalar::<i64>()
        .await?
        .or_abort(404)
}

pub async fn destroy(Authenticated(user): Authenticated<User>, Params(id): Params<u64>) -> laravel::Result<Redirect> {
    db::transaction(async |_| {
        let mut booking = RentalBooking::query()
            .filter(RentalBooking::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        user.check_branch(booking.product_id).await?;
        if booking.user_id != Some(user.id)
            && !(booking.user_id.is_none() && (user.manages_rentals() || booking.booked_by == Some(user.id)))
        {
            return Err(laravel::abort(404));
        }
        if RentalQrisOrder::blocks_other_payment(id).await? {
            invalid!(action => "Cek status QRIS sebelum melanjutkan pembatalan booking.");
        }
        if booking.status != "pending"
            || RentalPayment::query()
                .filter(RentalPayment::booking_id.eq(id))
                .first()
                .await?
                .is_some()
        {
            invalid!(action => "Booking sudah diproses atau memiliki referensi pembayaran.");
        }
        update!(booking { status: "cancelled" }).await?;
        RentalActivity::record(user.id, Some(id), "Booking dibatalkan").await
    })
    .await?;
    Ok(Redirect::to("/dashboard"))
}
