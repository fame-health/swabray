use laravel::hash::Password;
use laravel::model::create;
use laravel::prelude::*;
use laravel::validation::invalid;
use laravel::{db, inertia};

use crate::models::{RentalActivity, RentalBranch, User, UserPolicy};

#[laravel::input]
#[validate(authorize(UserPolicy::create))]
pub struct NewUser {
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
        unique(User::email).message("Email ini sudah terdaftar. Gunakan email lain."),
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
    #[validate(required, one_of("staff", "customer", "admin").message("Pilih peran yang tersedia."))]
    role: String,
    #[validate(exists(RentalBranch::id).message("Cabang tidak ditemukan."))]
    branch: Option<u64>,
}

pub async fn store(
    Authenticated(actor): Authenticated<User>,
    Valid(input): Valid<NewUser>,
) -> laravel::Result<Redirect> {
    if input.role == "admin" && actor.role != "super_admin" {
        return Err(laravel::abort(403));
    }
    let branch = input.branch.filter(|_| input.role == "staff");
    if input.role == "staff" && branch.is_none() {
        invalid!(branch => "Pilih cabang untuk staf.");
    }

    db::transaction(async |_| {
        let result = create!(User {
            name: input.name.trim(),
            email: &input.email,
            password: &input.password,
            role: &input.role,
            staff_branch_id: branch,
        })
        .await;
        if result.as_ref().is_err_and(db::is_unique_violation) {
            invalid!(email => "Email ini sudah terdaftar. Gunakan email lain.");
        }
        let user = result?;
        let label = format!("Akun {} dibuat · {}", user.name, user.role);
        RentalActivity::record(actor.id, None, &label).await
    })
    .await?;

    inertia::flash("member_notice", format!("Akun {} berhasil dibuat.", input.name))?;
    Ok(Redirect::to("/rental?tab=akun"))
}
