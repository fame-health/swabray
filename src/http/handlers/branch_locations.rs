use laravel::db;
use laravel::model::update;
use laravel::prelude::*;

use crate::models::{RentalActivity, RentalBranch, User};

#[laravel::input]
#[validate(authenticated)]
pub struct BranchLocation {
    #[validate(max_length(500).message("Alamat maksimal 500 karakter."))]
    address: Option<String>,
    #[validate(
        max_length(2048).message("Tautan Google Maps terlalu panjang."),
        url.message("Masukkan tautan Google Maps yang valid."),
        regex(r"(?i)\Ahttps://(?:(?:www\.)?google\.(?:com|co\.id)/maps(?:[/?#]|\z)|maps\.google\.(?:com|co\.id)(?:/maps(?:[/?#]|\z)|/?\?|\z)|(?:maps\.app\.goo\.gl/|goo\.gl/maps/)[a-z0-9_-]+(?:[/?#]|\z))")
            .message("Gunakan tautan HTTPS dari menu Bagikan di Google Maps."),
    )]
    maps_url: Option<String>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Valid(input): Valid<BranchLocation>,
) -> laravel::Result<Redirect> {
    if !user.manages_rentals() {
        return Err(laravel::abort(403));
    }

    db::transaction(async |_| {
        let mut branch = RentalBranch::find(id).await?.or_abort(404)?;
        update!(branch {
            address: input.address,
            maps_url: input.maps_url
        })
        .await?;
        let label = format!("Lokasi {} diperbarui", branch.name);
        RentalActivity::record(user.id, None, &label).await
    })
    .await?;
    Ok(Redirect::to("/dashboard"))
}
