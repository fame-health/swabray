use laravel::db;
use laravel::model::{create, update};
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBooking, RentalBranch, RentalCategory, RentalProduct, User};

#[laravel::input]
#[validate(authenticated)]
pub struct InventoryInput {
    #[validate(min_value(0), max_value(999))]
    stock: i32,
    #[validate(min_value(1), max_value(100000000))]
    price: i64,
    maintenance: bool,
    active: Option<bool>,
}

#[laravel::input]
#[validate(authenticated)]
pub struct NewProduct {
    #[validate(required, max_length(120))]
    name: String,
    #[validate(required, exists(RentalBranch::id))]
    branch_id: u64,
    #[validate(required, exists(RentalCategory::id))]
    category_id: u64,
    #[validate(required, max_length(100))]
    location: String,
    #[validate(max_length(1000))]
    description: Option<String>,
    #[validate(required, max_length(4))]
    unit: String,
    #[validate(min_value(1), max_value(100000000))]
    price: i64,
    #[validate(min_value(0), max_value(999))]
    stock: i32,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<NewProduct>,
) -> laravel::Result<Redirect> {
    let vendor = (!user.manages_rentals()).then_some(user.id);
    if vendor.is_some()
        && (user.role != "customer"
            || db::query!(
                "SELECT EXISTS(SELECT 1 FROM rental_vendors WHERE user_id={user.id}
        AND status='approved' AND branch_id={input.branch_id})"
            )
            .scalar::<bool>()
            .await?
                != Some(true))
    {
        return Err(laravel::abort(403));
    }
    if !matches!(input.unit.as_str(), "jam" | "hari") {
        invalid!(unit => "Pilih sewa per jam atau per hari.");
    }

    db::transaction(async |_| {
        let product = create!(RentalProduct {
            slug: laravel::str::uuid().to_string(),
            branch_id: input.branch_id,
            vendor_id: vendor,
            category_id: input.category_id,
            name: input.name.trim(),
            description: input.description.as_deref().unwrap_or_default().trim(),
            location: input.location.trim(),
            unit: &input.unit,
            price: input.price,
            stock: input.stock,
        })
        .await?;
        let label = format!("Barang {} ditambahkan ke cabang", product.name);
        RentalActivity::record(user.id, None, &label).await
    })
    .await?;
    Ok(Redirect::to(if vendor.is_some() {
        "/rental?tab=mitra"
    } else {
        "/dashboard"
    }))
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<InventoryInput>,
) -> laravel::Result<Redirect> {
    db::transaction(async |_| {
        let mut product = RentalProduct::query()
            .filter(RentalProduct::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        if !user.manages_rentals() && (user.role!="customer" || product.vendor_id!=Some(user.id)) {
            return Err(laravel::abort(403));
        }
        let now = laravel::now().timestamp().as_millisecond();
        let previous=format!("stok {} → {}, tarif {} → {}",product.stock,input.stock,product.price,input.price);
        let busy=db::query!("SELECT count(*) FROM rental_units u WHERE product_id={id} AND NOT retired AND (serviced OR EXISTS (
            SELECT 1 FROM rental_assignments a JOIN rental_bookings b ON b.id=a.booking_id WHERE unit_id=u.id AND b.status IN ('checked_in','in_use')))").scalar::<i64>().await?.unwrap_or(0);
        if i64::from(input.stock)<busy {invalid!(stock=>"Unit masih disewa atau diservis.")}
        let reserved = RentalBooking::reserved_peak(id, now, i64::MAX, now).await?;
        if i64::from(input.stock) < reserved {
            invalid!(stock => "Stok tidak boleh lebih kecil dari jumlah unit yang sudah dipesan.");
        }
        update!(product {
            stock: input.stock,
            price: input.price,
            maintenance: input.maintenance,
            active: input.active.unwrap_or(product.active),
        })
        .await?;
        let label = format!("Inventaris {} diperbarui · {previous}", product.name);
        RentalActivity::record(user.id, None, &label).await
    })
    .await?;
    Ok(Redirect::to(if user.manages_rentals() {
        "/dashboard"
    } else {
        "/rental?tab=mitra"
    }))
}
