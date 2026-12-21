use crate::models::{RentalActivity, User};
use laravel::db;
use laravel::prelude::*;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct Repair {
    #[validate(required, max_length(250))]
    notes: String,
    #[validate(min_value(0), max_value(1000000000))]
    cost: i64,
    #[validate(min_value(0), max_value(1000000000))]
    compensation: i64,
    finish: bool,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<Repair>,
) -> laravel::Result<Redirect> {
    super::finance::authorize(&user)?;
    db::transaction(async |_|{
        let now=laravel::now().timestamp().as_millisecond();
        let ready=db::query!("SELECT NOT EXISTS(SELECT 1 FROM rental_assignments a JOIN rental_bookings b ON b.id=a.booking_id
            WHERE unit_id=u.id AND b.status IN ('checked_in','in_use')) FROM rental_units u JOIN rental_products p ON p.id=u.product_id
            WHERE u.id={id} AND NOT retired AND u.serviced={input.finish} FOR UPDATE OF p,u").scalar::<bool>().await?;
        if ready!=Some(true) {invalid!(notes=>"Unit sedang dipakai atau statusnya berubah.")}
        if input.finish {
            db::query!("UPDATE rental_repairs SET closed_at={now} WHERE unit_id={id} AND closed_at IS NULL").update().await?;
        } else {
            db::query!("INSERT INTO rental_repairs(unit_id,notes,cost,compensation,opened_at) VALUES({id},{input.notes},{input.cost},{input.compensation},{now})").insert().await?;
        }
        db::query!("UPDATE rental_units SET serviced=NOT serviced,condition={input.notes} WHERE id={id}").update().await?;
        RentalActivity::record(user.id,None,&format!("Kondisi unit U-{id} · {}",input.notes)).await
    }).await?;
    Ok(Redirect::back())
}

#[derive(db::FromRow)]
struct Line {
    product_id: u64,
    quantity: i32,
}

pub async fn assign(booking: u64, scans: &[u64]) -> laravel::Result<()> {
    let lines = db::query!(
        "SELECT l.product_id,l.quantity FROM rental_lines l JOIN rental_products p ON l.product_id=p.id
        WHERE l.booking_id={booking} ORDER BY p.id FOR UPDATE OF p"
    )
    .select_as::<Line>()
    .await?;
    let mut matched = 0;
    let codes = scans.iter().map(u64::to_string).collect::<Vec<_>>().join(",");
    for line in lines {
        let ids = db::query!(
            "SELECT u.id FROM rental_units u WHERE product_id={line.product_id} AND NOT retired AND NOT serviced
            AND NOT EXISTS(SELECT 1 FROM rental_assignments a JOIN rental_bookings b ON b.id=a.booking_id
                WHERE a.unit_id=u.id AND b.status IN ('checked_in','in_use'))
            ORDER BY (u.id::text=ANY(string_to_array({codes},','))) DESC,u.id LIMIT {line.quantity} FOR UPDATE"
        )
        .select_as::<u64>()
        .await?;
        if ids.len() != line.quantity as usize {
            invalid!(units=>"Unit siap pakai belum cukup. Periksa pengembalian atau servis.")
        }
        matched += ids.iter().filter(|id| scans.contains(id)).count();
        db::query!("INSERT INTO rental_assignments(booking_id,unit_id) SELECT {booking},id FROM rental_units WHERE id IN ({...ids})").insert().await?;
    }
    if matched != scans.len() {
        invalid!(units=>"QR tidak sesuai dengan barang atau unit sedang dipakai.")
    }
    Ok(())
}
