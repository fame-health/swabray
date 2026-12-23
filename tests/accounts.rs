use app::models::User;
use laravel::model::update;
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
async fn admin_login_opens_the_dashboard_with_the_new_session(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;

    let guest = app.get("/admin/settings").await;
    guest.assert_redirect_to("/login").assert_header("location", "/login");

    let login = app
        .post("/login")
        .with_cookies_from(&guest)
        .from("/login")
        .header("x-inertia", "true")
        .form([("email", admin.email.as_str()), ("password", "password")])
        .await;
    login
        .assert_authenticated_as(&admin)
        .assert_redirect_to("/dashboard")
        .assert_header("location", "/dashboard");

    app.get("/dashboard")
        .with_cookies_from(&login)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard")
        .equals("account.role", "admin");

    app.get("/login")
        .with_cookies_from(&login)
        .await
        .assert_header("location", "/dashboard");

    Ok(())
}

#[laravel::test]
async fn invalid_login_stays_on_the_login_page(app: Application) -> laravel::Result<()> {
    let user = User::factory().create().await?;

    app.post("/login")
        .from("/login")
        .header("x-inertia", "true")
        .form([("email", user.email.as_str()), ("password", "incorrect")])
        .await
        .assert_guest()
        .assert_header("location", "/login")
        .assert_redirect_back_with_errors(&["email"]);

    Ok(())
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
