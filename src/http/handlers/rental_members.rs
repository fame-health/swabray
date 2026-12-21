use crate::models::{RentalActivity, RentalBranch, User};
use laravel::db;
use laravel::prelude::*;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct MemberInput {
    #[validate(one_of("staff", "customer", "block", "unblock", "admin"))]
    action: String,
    #[validate(exists(RentalBranch::id))]
    branch: Option<u64>,
    #[validate(max_length(300))]
    reason: Option<String>,
}

pub async fn update(
    Authenticated(actor): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<MemberInput>,
) -> laravel::Result<Redirect> {
    super::finance::authorize(&actor)?;
    db::transaction(async |_|{
        let user=User::query().filter(User::id.eq(id)).lock_for_update().first().await?.or_abort(404)?;
        if id==actor.id || user.role=="super_admin" || ((user.role=="admin" || input.action=="admin") && actor.role!="super_admin") {
            return Err(laravel::abort(403));
        }
        let now=laravel::now().timestamp().as_millisecond();
        match input.action.as_str() {
            "block"=>{
                let Some(reason)=input.reason.as_deref().filter(|v|!v.trim().is_empty()) else {invalid!(reason=>"Tulis alasan pembatasan.")};
                if user.role!="customer" {return Err(laravel::abort(403))}
                db::query!("INSERT INTO rental_blocks(user_id,reason,actor,blocked_at) VALUES({id},{reason},{actor.id},{now}) ON CONFLICT DO NOTHING").insert().await?;
            }
            "unblock"=>{db::query!("UPDATE rental_blocks SET lifted_at={now} WHERE user_id={id} AND lifted_at IS NULL").update().await?;}
            _=>{
                let branch=input.branch.filter(|_|input.action=="staff");
                if input.action=="staff" && branch.is_none(){invalid!(branch=>"Pilih cabang staf.")}
                if db::query!("SELECT EXISTS(SELECT 1 FROM rental_vendors WHERE user_id={id} AND status<>'rejected')
                    OR EXISTS(SELECT 1 FROM rental_blocks WHERE user_id={id} AND lifted_at IS NULL)")
                    .scalar::<bool>().await?==Some(true) {invalid!(action=>"Selesaikan status mitra atau pembatasan dahulu.")}
                db::query!("UPDATE users SET role={input.action},staff_branch_id={branch} WHERE id={id}").update().await?;
            }
        }
        RentalActivity::record(actor.id,None,&format!("Akun {} · {} · cabang {:?}",user.name,input.action,input.branch)).await
    }).await?;
    Ok(Redirect::back())
}

#[laravel::input]
#[validate(authenticated)]
pub struct Contact {
    #[validate(max_length(16))]
    phone: Option<String>,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Valid(input): Valid<Contact>,
) -> laravel::Result<Redirect> {
    let phone = input.phone.as_deref().map(|p| p.trim_start_matches('+'));
    if phone.is_some_and(|v| {
        !v.starts_with("62") || !(10..=15).contains(&v.len()) || !v.bytes().all(|c| c.is_ascii_digit())
    }) {
        invalid!(phone=>"Gunakan nomor 62 diikuti 8–13 digit.");
    }
    db::query!("UPDATE users SET whatsapp={phone} WHERE id={user.id}")
        .update()
        .await?;
    Ok(Redirect::back())
}
