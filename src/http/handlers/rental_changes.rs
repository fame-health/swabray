use crate::models::{RentalActivity, RentalBooking, User};
use laravel::db;
use laravel::model::update;
use laravel::prelude::*;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct RequestChange {
    #[validate(one_of("extend", "move", "refund"))]
    kind: String,
    starts_at: Option<i64>,
    #[validate(min_value(1), max_value(30))]
    periods: Option<i32>,
    #[validate(required, max_length(300))]
    reason: String,
}

#[derive(db::FromRow)]
struct Change {
    id: u64,
    kind: String,
    starts_at: i64,
    ends_at: i64,
    periods: i32,
    amount: i64,
}

async fn locked(id: u64) -> laravel::Result<RentalBooking> {
    RentalBooking::query()
        .filter(RentalBooking::id.eq(id))
        .lock_for_update()
        .first()
        .await?
        .or_abort(404)
}

async fn validate(booking: &RentalBooking, change: &Change, now: i64) -> laravel::Result<()> {
    let id = booking.id;
    if change.kind == "extend" {
        if booking.status != "in_use" || booking.ends_at <= now || change.starts_at != booking.starts_at {
            invalid!(kind=>"Perpanjangan hanya tersedia sebelum waktu kembali saat sewa berjalan.");
        }
    } else if booking.status != "confirmed" || booking.starts_at <= now {
        invalid!(kind=>"Booking harus terkonfirmasi dan belum dimulai.");
    }
    if change.kind == "refund" {
        if change.amount <= 0 || change.amount != booking.paid_amount().await? {
            invalid!(kind=>"Nominal pembayaran berubah. Tolak pengajuan dan minta pelanggan mengajukan ulang.");
        }
        return Ok(());
    }
    if change.kind == "move"
        && (change.starts_at <= now
            || change.starts_at == booking.starts_at
            || change.starts_at > now + 366 * 86_400_000)
    {
        invalid!(starts_at=>"Pilih jadwal baru dalam 12 bulan.");
    }
    db::query!("SELECT id FROM rental_products WHERE id IN (SELECT product_id FROM rental_lines WHERE booking_id={id}) ORDER BY id FOR UPDATE")
        .select_as::<u64>().await?;
    let start = if change.kind == "extend" {
        booking.ends_at
    } else {
        change.starts_at
    };
    if db::query!("SELECT EXISTS(SELECT 1 FROM rental_lines l JOIN rental_products p ON p.id=l.product_id
        WHERE l.booking_id={id} AND (NOT p.active OR p.maintenance OR l.quantity+rental_peak_except(p.id,{start},{change.ends_at},{now},{id})>p.stock))")
        .scalar::<bool>().await?==Some(true) {
        invalid!(kind=>"Stok tidak cukup untuk jadwal baru.");
    }
    Ok(())
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<RequestChange>,
) -> laravel::Result<Redirect> {
    db::transaction(async |_|{
        let b=locked(id).await?;
        if b.user_id!=Some(user.id) || user.role!="customer" {return Err(laravel::abort(404))}
        let now=laravel::now().timestamp().as_millisecond();
        let period=(b.ends_at-b.starts_at)/i64::from(b.duration);
        let (start,end,periods,amount)=match input.kind.as_str(){
            "move"=>{
                let start=input.starts_at.unwrap_or(0);
                (start,start.saturating_add(b.ends_at-b.starts_at),0,0)
            }
            "extend"=>{
                let n=input.periods.unwrap_or(0);
                if n<1 || b.duration+n>if period==3_600_000 {24} else {30} {
                    invalid!(periods=>"Durasi total maksimal 24 jam atau 30 hari.");
                }
                (b.starts_at,b.ends_at+period*i64::from(n),n,(b.unit_price*i64::from(b.quantity)+b.extra_rate)*i64::from(n))
            }
            _=>(b.starts_at,b.ends_at,0,b.paid_amount().await?),
        };
        let change=Change{id:0,kind:input.kind,starts_at:start,ends_at:end,periods,amount};
        validate(&b,&change,now).await?;
        if db::query!("INSERT INTO rental_changes(booking_id,kind,starts_at,ends_at,periods,amount,reason)
            VALUES({id},{change.kind},{start},{end},{periods},{amount},{input.reason}) ON CONFLICT DO NOTHING RETURNING id")
            .scalar::<u64>().await?.is_none() {
            invalid!(kind=>"Pengajuan sebelumnya masih menunggu keputusan.");
        }
        RentalActivity::record(user.id,Some(id),&format!("Pengajuan {}",change.kind)).await
    }).await?;
    Ok(Redirect::to("/rental?tab=pengajuan"))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Decision {
    change_id: u64,
    approve: bool,
    #[validate(max_length(120))]
    reference: Option<String>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<Decision>,
) -> laravel::Result<Redirect> {
    super::finance::authorize(&user)?;
    db::transaction(async |_| {
        let mut b=locked(id).await?;
        let change=db::query!("SELECT id,kind,starts_at,ends_at,periods,amount FROM rental_changes
            WHERE id={input.change_id} AND booking_id={id} AND status='pending' FOR UPDATE")
            .select_one_as::<Change>().await?.or_abort(404)?;
        let now=laravel::now().timestamp().as_millisecond();
        let state=if input.approve {"approved"} else {"rejected"};
        if input.approve {
            if change.amount>0 && input.reference.as_deref().is_none_or(|v|v.trim().is_empty()) {
                invalid!(reference=>"Lengkapi referensi bukti transaksi terlebih dahulu.");
            }
            validate(&b,&change,now).await?;
            match change.kind.as_str(){
                "refund"=>update!(b {status:"cancelled"}).await?,
                "move"=>update!(b {starts_at:change.starts_at,ends_at:change.ends_at}).await?,
                _=>{
                    let duration=b.duration+change.periods;
                    let extensions=b.extension_periods+change.periods;
                    update!(b {ends_at:change.ends_at,duration:duration,extension_periods:extensions}).await?
                }
            };
        }
        db::query!("UPDATE rental_changes SET status={state},decided_at={now},decided_by={user.id},reference={input.reference} WHERE id={change.id}").update().await?;
        RentalActivity::record(user.id,Some(id),&format!("{} · {state}",change.kind)).await
    }).await?;
    Ok(Redirect::back())
}
