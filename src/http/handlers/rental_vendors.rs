use crate::models::{RentalActivity, RentalBranch, User};
use laravel::db;
use laravel::prelude::*;
use laravel::validation::invalid;

#[laravel::input]
#[validate(authenticated)]
pub struct Vendor {
    #[validate(required, max_length(100))]
    name: String,
    #[validate(exists(RentalBranch::id))]
    branch: u64,
}
pub async fn store(Authenticated(user): Authenticated<User>, Valid(input): Valid<Vendor>) -> laravel::Result<Redirect> {
    if user.role != "customer" {
        return Err(laravel::abort(403));
    }
    if db::query!(
        "INSERT INTO rental_vendors(user_id,name,branch_id) VALUES({user.id},{input.name},{input.branch})
        ON CONFLICT(user_id) DO UPDATE SET name=EXCLUDED.name,branch_id=EXCLUDED.branch_id,status='pending'
        WHERE rental_vendors.status='rejected' RETURNING user_id"
    )
    .scalar::<u64>()
    .await?
    .is_none()
    {
        invalid!(name=>"Pengajuan sudah tercatat.");
    }
    Ok(Redirect::to("/rental?tab=mitra"))
}

#[laravel::input]
#[validate(authenticated)]
pub struct Approval {
    approve: bool,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<Approval>,
) -> laravel::Result<Redirect> {
    super::finance::authorize(&user)?;
    let status = if input.approve { "approved" } else { "rejected" };
    db::transaction(async |_| {
        if db::query!("UPDATE rental_vendors SET status={status} WHERE user_id={id} AND status='pending'")
            .update()
            .await?
            == 0
        {
            return Err(laravel::abort(404));
        }
        RentalActivity::record(user.id, None, &format!("Mitra {id} · {status}")).await
    })
    .await?;
    Ok(Redirect::back())
}
