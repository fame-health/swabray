use app::models::{RentalBooking, RentalProduct, User};
use laravel::db;
use laravel::model::update;
use laravel::testing::prelude::*;

async fn admin() -> laravel::Result<User> {
    let mut user = User::factory().create().await?;
    update!(user { role: "admin" }).await?;
    Ok(user)
}
async fn product(slug: &str) -> laravel::Result<RentalProduct> {
    Ok(RentalProduct::query()
        .filter(RentalProduct::slug.eq(slug))
        .first()
        .await?
        .unwrap())
}
fn booking(start: i64) -> serde_json::Value {
    json!({"product":"ruang","request_id":laravel::str::uuid().to_string(),"duration":2,"quantity":1,"payment_option":"cash","starts_at":start})
}
fn gateway() -> Application {
    app::testing::configure()
        .with_env("WHATSAPP_WEBHOOK_URL", "https://test.invalid/whatsapp")
        .with_env("WHATSAPP_WEBHOOK_TOKEN", "test-only")
        .create()
}

#[laravel::test]
async fn rental_center_pages_only_the_selected_list_for_each_role(app: Application) -> laravel::Result<()> {
    let admin = admin().await?;
    let customer = User::factory().create().await?;
    db::query!(
        "INSERT INTO rental_notices(key,user_id,body,created_ms)
        SELECT 'key-'||i,{customer.id},'Pesan '||i,i FROM generate_series(1,46) AS i"
    )
    .insert()
    .await?;
    db::query!(
        "INSERT INTO rental_activity(label,recorded_at)
        SELECT 'Uji halaman '||i,i FROM generate_series(1,105) AS i"
    )
    .insert()
    .await?;
    app.get("/rental?tab=aktivitas&q=Uji&page=14")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("tab", "aktivitas")
        .has_count("data.activity", 1)
        .equals("data.activity.0.total_rows", 105)
        .equals("data.activity.0.label", "Uji halaman 1")
        .equals("data.units", json!(null));
    app.get("/rental?tab=aktivitas&page=10")
        .acting_as(&customer)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("tab", "ringkasan")
        .equals("data.activity", json!(null))
        .equals("data.members", json!(null))
        .equals("data.notices.0.body", "Pesan 1");
    app.get("/rental?tab=akun&filter=customer&page=0")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("query.page", 1)
        .equals("data.members.0.id", customer.id);
    app.get("/rental?tab=unit&q=U-1&filter=active")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .has_count("data.units", 1)
        .equals("data.units.0.id", 1);
    Ok(())
}

#[laravel::test(app=gateway)]
async fn payment_reminder_uses_opt_in_contact_only_once(app: Application) -> laravel::Result<()> {
    use laravel::http::client;
    let fake = client::fake().with(
        "https://test.invalid/whatsapp",
        |_: &client::Request| json!({"ok":true}),
    );
    let customer = User::factory().create().await?;
    app.post("/rental/contact")
        .acting_as(&customer)
        .json(json!({"phone":"abc"}))
        .await
        .assert_unprocessable();
    app.post("/rental/contact")
        .acting_as(&customer)
        .json(json!({"phone":"+6281234567890"}))
        .await
        .assert_redirect();
    let start = laravel::now().timestamp().as_millisecond() + 30 * 60_000;
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(start))
        .await
        .assert_redirect();
    app::services::reminders::send().await?;
    app::services::reminders::send().await?;
    fake.assert_sent_count(1);
    fake.assert_sent(|r| {
        r.data()["to"] == "6281234567890" && r.data()["message"].as_str().unwrap().contains("Batas pembayaran")
    });
    Ok(())
}

#[laravel::test]
async fn calendar_uses_full_interval_and_notifies_waitlist(app: Application) -> laravel::Result<()> {
    let member = User::factory().create().await?;
    let day = laravel::now().in_tz("Asia/Jakarta")?.date().tomorrow()?;
    let start = format!("{day}T09:00:00+07:00")
        .parse::<laravel::time::Timestamp>()?
        .as_millisecond();
    let url = format!("/catalog/availability?product=ruang&date={day}&minute=540&duration=2");
    let room = product("ruang").await?;
    let result = app.get(&url).await;
    result.assert_ok();
    assert_eq!(result.json()["start"], start);
    app.post("/bookings")
        .acting_as(&member)
        .json(booking(start + 3_600_000))
        .await
        .assert_redirect();
    let result = app.get(&url).await;
    result.assert_ok();
    let data = result.json();
    let slots = data["slots"].as_array().unwrap();
    assert_eq!(slots.last().unwrap()["available"], 0);
    assert_eq!(
        slots.iter().find(|r| r["kind"] == "hour" && r["index"] == 8).unwrap()["available"],
        1
    );
    app.post("/rental/waitlist")
        .acting_as(&member)
        .json(json!({"product":room.id,"starts_at":start,"quantity":1,"duration":2}))
        .await
        .assert_redirect();
    let b = RentalBooking::query().first().await?.unwrap();
    app.delete(format!("/bookings/{}", b.id))
        .acting_as(&member)
        .await
        .assert_redirect();
    app::services::reminders::send().await?;
    app::services::reminders::send().await?;
    app.assert_database_count("rental_notices", 1).await;
    app.get("/rental?tab=tunggu&filter=notified")
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("data.waiting.0.slug", "ruang")
        .equals("data.waiting.0.branch_id", room.branch_id)
        .equals("data.waiting.0.date", day.to_string())
        .equals("data.waiting.0.time", "09:00")
        .equals("data.waiting.0.duration", 2);
    app.get("/rental")
        .acting_as(&member)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Rental");
    Ok(())
}

fn new_account(role: &str) -> serde_json::Value {
    json!({
        "name": "Dina",
        "email": "Dina@example.test",
        "password": "SewaBray1!",
        "password_confirmation": "SewaBray1!",
        "role": role,
    })
}

#[laravel::test]
async fn admin_creates_branch_staff_without_switching_accounts(app: Application) -> laravel::Result<()> {
    let admin = admin().await?;
    let branch = product("ruang").await?.branch_id;
    let mut input = new_account("staff");
    input["branch"] = json!(branch);

    let login = app
        .post("/login")
        .form([("email", admin.email.as_str()), ("password", "password")])
        .await;
    login.assert_authenticated_as(&admin);

    app.post("/admin/users")
        .with_cookies_from(&login)
        .from("/rental?tab=akun")
        .form([
            ("name", "Dina"),
            ("email", "Dina@example.test"),
            ("password", "SewaBray1!"),
            ("password_confirmation", "SewaBray1!"),
            ("role", "staff"),
            ("branch", &branch.to_string()),
        ])
        .follow_redirects()
        .await
        .assert_inertia()
        .equals("account.role", "admin")
        .equals("tab", "akun")
        .equals("data.members.0.email", "dina@example.test")
        .equals("data.members.0.role", "staff")
        .equals("data.members.0.staff_branch_id", branch)
        .missing("data.members.0.password");
    app.assert_database_has(
        "rental_activity",
        json!({"actor_id":admin.id,"label":"Akun Dina dibuat · staff"}),
    )
    .await;

    app.post("/login")
        .form([("email", "dina@example.test"), ("password", "SewaBray1!")])
        .follow_redirects()
        .await
        .assert_inertia()
        .component("Dashboard")
        .equals("account.role", "staff");

    app.post("/admin/users")
        .acting_as(&admin)
        .json(input)
        .await
        .assert_unprocessable()
        .assert_invalid(&["email"]);
    Ok(())
}

#[laravel::test]
async fn account_creation_checks_permissions_and_limits_admin_roles(app: Application) -> laravel::Result<()> {
    let mut actor = User::factory().create().await?;
    app.post("/admin/users").await.assert_redirect_to("/login");
    for role in ["customer", "staff"] {
        update!(actor { role: role }).await?;
        app.post("/admin/users")
            .acting_as(&actor)
            .json(new_account("customer"))
            .await
            .assert_forbidden();
    }
    update!(actor { role: "admin" }).await?;
    app.post("/admin/users")
        .acting_as(&actor)
        .json(new_account("admin"))
        .await
        .assert_forbidden();
    update!(actor { role: "super_admin" }).await?;
    app.post("/admin/users")
        .acting_as(&actor)
        .json(new_account("super_admin"))
        .await
        .assert_invalid(&["role"]);
    app.post("/admin/users")
        .acting_as(&actor)
        .json(new_account("admin"))
        .await
        .assert_redirect_to("/rental?tab=akun");
    app.assert_database_has("users", json!({"email":"dina@example.test","role":"admin"}))
        .await;
    Ok(())
}

#[laravel::test]
async fn staff_requires_a_branch_and_customers_have_none(app: Application) -> laravel::Result<()> {
    let admin = admin().await?;
    let mut input = new_account("staff");
    for branch in [json!(null), json!(0)] {
        input["branch"] = branch;
        app.post("/admin/users")
            .acting_as(&admin)
            .json(input.clone())
            .await
            .assert_invalid(&["branch"]);
    }
    input["branch"] = json!(product("ruang").await?.branch_id);
    input["role"] = json!("customer");
    input["password_confirmation"] = json!("mismatch");
    app.post("/admin/users")
        .acting_as(&admin)
        .json(input.clone())
        .await
        .assert_invalid(&["password"]);
    input["password_confirmation"] = input["password"].clone();
    app.post("/admin/users")
        .acting_as(&admin)
        .json(input)
        .await
        .assert_redirect_to("/rental?tab=akun");
    app.assert_database_has(
        "users",
        json!({"email":"dina@example.test","role":"customer","staff_branch_id":null}),
    )
    .await;
    Ok(())
}

#[laravel::test]
async fn business_center_scopes_members_and_inventory(app: Application) -> laravel::Result<()> {
    let member = User::factory().create().await?;
    let admin = admin().await?;
    let room = product("ruang").await?;
    app.get("/rental").await.assert_redirect_to("/login");
    app.get("/rental").acting_as(&admin).await.assert_ok();
    let account = format!("/rental/members/{}", member.id);
    let block = json!({"action":"block","reason":"Belum mengembalikan unit"});
    app.patch(&account)
        .acting_as(&member)
        .json(block.clone())
        .await
        .assert_forbidden();
    app.patch(&account)
        .acting_as(&admin)
        .json(block)
        .await
        .assert_redirect();
    let start = laravel::now().timestamp().as_millisecond() + 86_400_000;
    app.post("/bookings")
        .acting_as(&member)
        .json(booking(start))
        .await
        .assert_unprocessable()
        .assert_invalid(&["product"]);
    app.patch(&account)
        .acting_as(&admin)
        .json(json!({"action":"unblock"}))
        .await
        .assert_redirect();
    app.post("/rental/vendors")
        .acting_as(&member)
        .json(json!({"name":"Toko A","branch":room.branch_id}))
        .await
        .assert_redirect();
    app.patch(format!("/rental/vendors/{}", member.id))
        .acting_as(&admin)
        .json(json!({"approve":true}))
        .await
        .assert_redirect();
    app.patch(format!("/inventory/{}", room.id))
        .acting_as(&member)
        .json(json!({"stock":1,"price":10,"maintenance":false}))
        .await
        .assert_forbidden();
    app.post("/inventory").acting_as(&member).json(json!({"name":"Lensa","location":"Pusat","category_id":room.category_id,"branch_id":room.branch_id,"stock":2,"price":10000,"unit":"hari"})).await.assert_redirect();
    app.assert_database_has("rental_products", json!({"vendor_id":member.id,"name":"Lensa"}))
        .await;
    Ok(())
}

#[laravel::test]
async fn cart_checks_price_availability_and_delivery(app: Application) -> laravel::Result<()> {
    let member = User::factory().create().await?;
    let admin = admin().await?;
    let primary = product("kamera").await?;
    let extra = product("tenda").await?;
    let day = laravel::now().in_tz("Asia/Jakarta")?.date().tomorrow()?;
    let start = format!("{day}T09:00:00+07:00")
        .parse::<laravel::time::Timestamp>()?
        .as_millisecond();
    for offer in [
        json!({"kind":"rate","target":primary.id,"value":150000,"starts":day,"ends":day}),
        json!({"kind":"zone","name":"Utara","target":primary.branch_id,"value":5000,"km":3}),
        json!({"kind":"bundle","name":"Camping","target":primary.id,"extra":extra.id,"value":10}),
    ] {
        app.post("/rental/offers")
            .acting_as(&admin)
            .json(offer)
            .await
            .assert_redirect();
    }
    let resp = app
        .get(format!(
            "/catalog/availability?product=kamera&date={day}&minute=540&duration=2&extras={}",
            extra.id
        ))
        .await;
    resp.assert_ok();
    let opts = &resp.json()["options"];
    assert_eq!(opts["price"], 150000);
    let mut payload = booking(start);
    payload["product"] = json!("kamera");
    payload["extras"] = json!([extra.id]);
    payload["bundle"] = opts["bundles"][0]["id"].clone();
    payload["zone"] = opts["zones"][0]["id"].clone();
    payload["address"] = json!("Jl. Contoh");
    payload["expected_amount"] = json!(1);
    app.post("/bookings")
        .acting_as(&member)
        .json(payload.clone())
        .await
        .assert_unprocessable();
    payload["expected_amount"] = json!((150000 + extra.price) * 2 * 90 / 100 + 15000);
    app.post("/bookings")
        .acting_as(&member)
        .json(payload)
        .await
        .assert_redirect();
    assert_eq!(
        RentalBooking::reserved_peak(extra.id, start, start + 86_400_000, start - 1).await?,
        1
    );
    Ok(())
}

async fn pending_change(booking: u64) -> laravel::Result<u64> {
    Ok(
        db::query!("SELECT id FROM rental_changes WHERE booking_id={booking} AND status='pending'")
            .scalar::<u64>()
            .await?
            .unwrap(),
    )
}

#[laravel::test]
async fn tracked_unit_extension_earns_points_and_service_reduces_stock(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let admin = admin().await?;
    let mut staff = User::factory().create().await?;
    let room = product("ruang").await?;
    let elsewhere = db::query!("SELECT id FROM rental_branches WHERE id<>{room.branch_id} LIMIT 1")
        .scalar::<u64>()
        .await?;
    update!(staff {
        role: "staff",
        staff_branch_id: elsewhere
    })
    .await?;
    let now = laravel::now().timestamp().as_millisecond();
    let start = now + 3_600_000;
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(start))
        .await
        .assert_redirect();
    let b = RentalBooking::query().first().await?.unwrap();
    app.post(format!("/bookings/{}/cash", b.id))
        .acting_as(&admin)
        .json(json!({"amount":b.amount}))
        .await
        .assert_redirect();
    let url = format!("/bookings/{}/handover", b.id);
    let unit = db::query!("SELECT id FROM rental_units WHERE product_id={room.id} LIMIT 1")
        .scalar::<u64>()
        .await?
        .unwrap();
    let pick = json!({"action":"pickup","notes":"Lengkap","units":[unit],"collateral":["ktp"]});
    app.post(&url)
        .acting_as(&staff)
        .json(pick.clone())
        .await
        .assert_not_found();
    app.post(&url).acting_as(&admin).json(pick).await.assert_redirect();
    app.post(&url)
        .acting_as(&admin)
        .json(json!({"action":"start"}))
        .await
        .assert_redirect();
    let evidence = format!("/bookings/{}/evidence", b.id);
    app.get(&evidence).acting_as(&outsider).await.assert_not_found();
    app.get(&evidence)
        .acting_as(&customer)
        .await
        .assert_ok()
        .assert_json(json!({"units":[unit]}));
    let change = format!("/bookings/{}/changes", b.id);
    app.post(&change)
        .acting_as(&customer)
        .json(json!({"kind":"extend","periods":1,"reason":"Rapat"}))
        .await
        .assert_redirect();
    app.patch(&change)
        .acting_as(&admin)
        .json(json!({"approve":true,"change_id":pending_change(b.id).await?,"reference":"T-1"}))
        .await
        .assert_redirect();
    assert_eq!(RentalBooking::find(b.id).await?.unwrap().ends_at, b.ends_at + 3600000);
    app.post(&url)
        .acting_as(&admin)
        .json(json!({"action":"return","notes":"Baik","units":[unit]}))
        .await
        .assert_redirect();
    app.post(&url)
        .acting_as(&admin)
        .json(json!({"action":"complete"}))
        .await
        .assert_redirect();
    app.get(format!("/bookings/{}/invoice.pdf", b.id))
        .acting_as(&customer)
        .await
        .assert_ok();
    let service = format!("/rental/units/{unit}");
    app.patch(&service)
        .acting_as(&admin)
        .json(json!({"finish":false,"cost":20000,"compensation":0,"notes":"Ganti lampu"}))
        .await
        .assert_redirect();
    assert_eq!(RentalBooking::reserved_peak(room.id, start, b.ends_at, now).await?, 1);
    app.patch(&service)
        .acting_as(&admin)
        .json(json!({"finish":true,"cost":0,"compensation":0,"notes":"Siap"}))
        .await
        .assert_redirect();
    let mut next = booking(start + 6 * 3600000);
    next["points"] = json!(5);
    next["expected_amount"] = json!(b.amount - 500);
    app.post("/bookings")
        .acting_as(&customer)
        .json(next)
        .await
        .assert_redirect();
    app.get("/dashboard")
        .acting_as(&staff)
        .await
        .assert_ok()
        .assert_inertia()
        .has_count("bookings", 0);
    Ok(())
}

#[laravel::test]
async fn changes_and_refund_require_approval_and_proof(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let manager = admin().await?;
    let start = laravel::now().timestamp().as_millisecond() + 86_400_000;
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(start))
        .await
        .assert_redirect();
    let b = RentalBooking::query().first().await?.unwrap();
    app.post(format!("/bookings/{}/cash", b.id))
        .acting_as(&manager)
        .json(json!({"amount":b.amount}))
        .await
        .assert_redirect();
    let url = format!("/bookings/{}/changes", b.id);
    app.post(&url)
        .acting_as(&customer)
        .json(json!({"kind":"move","starts_at":start+3600000,"reason":"Ubah acara"}))
        .await
        .assert_redirect();
    let change_id = pending_change(b.id).await?;
    app.patch(&url)
        .acting_as(&customer)
        .json(json!({"approve":true,"change_id":change_id}))
        .await
        .assert_forbidden();
    app.patch(&url)
        .acting_as(&manager)
        .json(json!({"approve":true,"change_id":change_id}))
        .await
        .assert_redirect();
    assert_eq!(RentalBooking::find(b.id).await?.unwrap().starts_at, start + 3600000);
    app.post(&url)
        .acting_as(&customer)
        .json(json!({"kind":"refund","reason":"Batal acara"}))
        .await
        .assert_redirect();
    app.patch(&url)
        .acting_as(&manager)
        .json(json!({"approve":true,"change_id":change_id,"reference":"OLD"}))
        .await
        .assert_not_found();
    let refund_id = pending_change(b.id).await?;
    app.patch(&url)
        .acting_as(&manager)
        .json(json!({"approve":true,"change_id":refund_id}))
        .await
        .assert_unprocessable();
    app.patch(&url)
        .acting_as(&manager)
        .json(json!({"approve":true,"change_id":refund_id,"reference":"TRF-01"}))
        .await
        .assert_redirect();
    assert_eq!(RentalBooking::find(b.id).await?.unwrap().status, "cancelled");
    assert_eq!(
        db::query!("SELECT amount FROM rental_finance_ledger WHERE kind='expense' AND id={b.id}")
            .scalar::<i64>()
            .await?,
        Some(b.amount)
    );
    Ok(())
}
