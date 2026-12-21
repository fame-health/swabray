use app::models::User;
use laravel::testing::prelude::*;

#[laravel::test]
async fn registration_requires_password_length_mixed_case_number_and_symbol(app: Application) {
    for password in ["Aa1!x", "sewabray1!", "SewaBray!", "SewaBray1 "] {
        app.post("/register")
            .json(json!({
                "name": "Dinda Pratama",
                "email": "dinda@example.test",
                "password": password,
                "password_confirmation": password,
            }))
            .await
            .assert_unprocessable()
            .assert_invalid(&["password"]);
    }

    assert!(
        User::query()
            .filter(User::email.eq("dinda@example.test"))
            .first()
            .await
            .unwrap()
            .is_none()
    );

    app.post("/register")
        .json(json!({
            "name": "Dinda Pratama",
            "email": "dinda@example.test",
            "password": "SewaBray1!",
            "password_confirmation": "SewaBray1!",
        }))
        .await
        .assert_redirect_to("/dashboard");
}

#[laravel::test]
async fn login_accepts_an_existing_password_without_the_registration_requirements(app: Application) {
    let user = User::factory().create().await.unwrap();

    app.post("/login")
        .json(json!({ "email": user.email, "password": "password" }))
        .await
        .assert_redirect_to("/dashboard");
}

#[laravel::test]
async fn checkout_login_and_registration_return_to_the_catalog(app: Application) {
    let user = User::factory().create().await.unwrap();

    app.post("/login")
        .json(json!({
            "email": user.email,
            "password": "password",
            "return_to_catalog": true,
            "catalog_date": "2026-12-20",
        }))
        .await
        .assert_redirect_to("/?date=2026-12-20");

    app.post("/register")
        .json(json!({
            "name": "Pelanggan Baru",
            "email": "booking@example.test",
            "password": "SewaBray1!",
            "password_confirmation": "SewaBray1!",
            "return_to_catalog": true,
            "catalog_date": "//example",
        }))
        .await
        .assert_redirect_to("/");
}
