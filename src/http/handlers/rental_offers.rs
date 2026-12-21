use crate::models::{RentalActivity, User};
use laravel::db;
use laravel::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct Offer {
    #[validate(one_of("rate", "bundle", "zone"))]
    kind: String,
    #[validate(max_length(80))]
    name: Option<String>,
    target: u64,
    extra: Option<u64>,
    #[validate(min_value(1), max_value(100000000))]
    value: i32,
    #[validate(min_value(1), max_value(500))]
    km: Option<i32>,
    starts: Option<Date>,
    ends: Option<Date>,
    #[serde(default)]
    weekend: bool,
}

pub async fn store(Authenticated(user): Authenticated<User>, Valid(input): Valid<Offer>) -> laravel::Result<Redirect> {
    super::finance::authorize(&user)?;
    let id = input.target;
    let value = input.value;
    let name = input.name.as_deref().unwrap_or_default().trim();
    db::transaction(async |_|{
        let created=match input.kind.as_str(){
            "rate"=>{
                let (Some(start),Some(end))=(input.starts,input.ends) else {invalid!(starts=>"Pilih rentang tanggal tarif.")};
                if end<start {invalid!(ends=>"Periksa tanggal akhir.")}
                db::query!("INSERT INTO rental_rates(product_id,starts_on,ends_on,weekend,price)
                    SELECT id,{start},{end},{input.weekend},{value} FROM rental_products WHERE id={id} RETURNING id").scalar::<u64>().await?
            }
            "bundle"=>{
                if value>90 || name.is_empty(){invalid!(value=>"Isi nama dan diskon 1–90%.")}
                db::query!("INSERT INTO rental_bundles(product_id,extra_id,name,percent)
                    SELECT p.id,e.id,{name},{value} FROM rental_products p JOIN rental_products e ON e.branch_id=p.branch_id
                    AND e.unit=p.unit AND e.vendor_id IS NOT DISTINCT FROM p.vendor_id AND e.id<>p.id
                    WHERE p.id={id} AND e.id={input.extra} RETURNING id").scalar::<u64>().await?
            }
            _=>{
                if name.is_empty() || input.km.is_none() {invalid!(name=>"Isi nama zona dan jarak.")}
                db::query!("INSERT INTO rental_delivery_zones(branch_id,name,km,per_km)
                    SELECT id,{name},{input.km},{value} FROM rental_branches WHERE id={id} RETURNING id").scalar::<u64>().await?
            }
        };
        let Some(offer)=created else {invalid!(target=>"Periksa cabang, mitra, satuan durasi, dan barang yang dipilih.")};
        RentalActivity::record(user.id,None,&format!("Tambah {} #{offer} · nilai {value}",input.kind)).await
    }).await?;
    Ok(Redirect::back())
}

#[laravel::input]
#[validate(authenticated)]
pub struct Remove {
    #[validate(one_of("rate", "bundle", "zone"))]
    kind: String,
}
pub async fn destroy(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<Remove>,
) -> laravel::Result<Redirect> {
    super::finance::authorize(&user)?;
    db::transaction(async |_| {
        match input.kind.as_str() {
            "rate" => db::query!("DELETE FROM rental_rates WHERE id={id}").delete().await?,
            "bundle" => db::query!("DELETE FROM rental_bundles WHERE id={id}").delete().await?,
            _ => {
                db::query!("DELETE FROM rental_delivery_zones WHERE id={id}")
                    .delete()
                    .await?
            }
        };
        RentalActivity::record(user.id, None, &format!("Hapus {} #{id}", input.kind)).await
    })
    .await?;
    Ok(Redirect::back())
}
