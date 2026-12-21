use laravel::console::{Console, command};
use laravel::db;

/// Assign a SewaBray role to an existing account.
#[command("rentals:role")]
async fn role(email: String, role: String, console: &mut Console) -> laravel::Result<u8> {
    let email = email.trim().to_lowercase();
    if !matches!(role.as_str(), "customer" | "staff" | "admin" | "super_admin") {
        console.error("Pilih role customer, staff, admin, atau super_admin.");
        return Ok(1);
    }
    let updated = db::query!("UPDATE users SET role = {role} WHERE email = {email}")
        .update()
        .await?;
    if updated == 0 {
        console.error("Akun belum terdaftar.");
        return Ok(1);
    }
    console.success(format!("{email} kini memiliki peran {role}."));
    Ok(0)
}
