use laravel::auth::Auth;
use laravel::hash::Password;
use laravel::inertia::{self, Page, props};
use laravel::model::create;
use laravel::prelude::*;

use crate::models::User;

#[laravel::input]
#[validate(anyone)]
pub struct Register {
    #[validate(
        required.message("Masukkan nama lengkap."),
        max_length(80).message("Nama lengkap maksimal 80 karakter."),
    )]
    name: String,
    #[transform(lowercase)]
    #[validate(
        required.message("Masukkan email."),
        email.message("Masukkan alamat email yang valid."),
        max_length(255).message("Alamat email terlalu panjang."),
        unique(User::email).message("Email ini sudah terdaftar. Silakan masuk."),
    )]
    email: String,
    #[validate(
        required.message("Buat kata sandi."),
        password(min = 8, mixed_case, numbers)
            .message("Gunakan minimal 8 karakter dengan huruf besar, huruf kecil, dan angka."),
        regex(r"[\p{P}\p{S}]").message("Tambahkan minimal satu simbol seperti !, @, atau #."),
        confirmed.message("Konfirmasi kata sandi belum cocok."),
    )]
    password: Password,
    #[serde(default)]
    return_to_catalog: bool,
    #[validate(max_length(10))]
    catalog_date: Option<String>,
}

pub async fn create() -> Page {
    inertia::render("Account", props! { register => true })
}

pub async fn store(auth: Auth<User>, Valid(input): Valid<Register>) -> laravel::Result<Redirect> {
    let user = create!(User {
        name: input.name.trim(),
        email: &input.email,
        password: &input.password,
    })
    .await?;
    auth.login(&user).await?;
    if input.return_to_catalog {
        return Ok(super::welcome::catalog_redirect(input.catalog_date.as_deref()));
    }
    Ok(Redirect::intended(super::dashboard::show, ()))
}
