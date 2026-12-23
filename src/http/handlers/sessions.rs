use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Inertia, Page, props};
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Login {
    #[transform(lowercase)]
    #[validate(
        required.message("Masukkan email."),
        email.message("Masukkan alamat email yang valid."),
        max_length(255).message("Alamat email terlalu panjang."),
    )]
    email: String,
    #[validate(required.message("Masukkan kata sandi."))]
    password: Password,
    #[serde(default)]
    return_to_catalog: bool,
    #[validate(max_length(10))]
    catalog_date: Option<String>,
}

#[laravel::auth::page(login)]
pub async fn create() -> Page {
    inertia::render("Account", props! { register => false })
}

pub async fn store(auth: Auth<User>, Valid(input): Valid<Login>) -> laravel::Result<Redirect> {
    let user = auth.attempt(&input.email, &input.password).await?;
    if input.return_to_catalog {
        return Ok(super::welcome::catalog_redirect(input.catalog_date.as_deref()));
    }
    if user.manages_rentals() {
        return Ok(Redirect::to("/dashboard"));
    }
    Ok(Redirect::intended(super::dashboard::show, ()))
}

pub async fn destroy(auth: Auth<User>, inertia: Inertia) -> laravel::Result<Redirect> {
    auth.logout().await?;
    inertia.clear_history();
    Ok(Redirect::to("/"))
}
