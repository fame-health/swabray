use app::models::{RentalBooking, RentalCashReceipt, RentalPayment, RentalProduct, User};
use laravel::model::update;
use laravel::str::Uuid;
use laravel::testing::prelude::*;

fn booking(starts_at: i64, quantity: i32) -> serde_json::Value {
    json!({
        "product": "ruang",
        "request_id": Uuid::from_u128(starts_at as u128).to_string(),
        "starts_at": starts_at,
        "duration": 2,
        "quantity": quantity,
        "voucher": "SEWA10",
        "payment_option": "qris",
    })
}

#[laravel::test]
async fn booking_keeps_stock_and_reuses_the_same_request(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let next_day = laravel::now().timestamp().as_millisecond() + 86_400_000;
    let payload = booking(next_day, 1);

    app.post("/bookings")
        .acting_as(&customer)
        .json(payload.clone())
        .await
        .assert_redirect_to("/dashboard");
    app.post("/bookings")
        .acting_as(&customer)
        .json(payload)
        .await
        .assert_redirect_to("/dashboard");
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(next_day + 3_600_000, 1))
        .await
        .assert_unprocessable();
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(next_day + 7_200_000, 1))
        .await
        .assert_redirect_to("/dashboard");

    let records = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .get()
        .await
        .unwrap();
    assert_eq!(records.len(), 2);
    assert!(records.iter().all(|record| record.amount == 315_000));
}

#[laravel::test]
async fn catalog_checkout_requires_a_customer_and_keeps_the_catalog_date(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let mut staff = User::factory().create().await.unwrap();
    update!(staff { role: "staff" }).await.unwrap();
    let next_day = laravel::now().timestamp().as_millisecond() + 86_400_000;
    let mut payload = booking(next_day, 1);
    payload["catalog_date"] = json!("2026-12-20");

    app.post("/catalog/bookings")
        .json(payload.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["catalog_login"]);
    app.post("/catalog/bookings")
        .acting_as(&staff)
        .json(payload.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["catalog_role"]);
    for _ in 0..2 {
        app.post("/catalog/bookings")
            .acting_as(&customer)
            .json(payload.clone())
            .await
            .assert_redirect_to("/?date=2026-12-20");
    }
    let records = RentalBooking::query()
        .filter(RentalBooking::request_id.eq(payload["request_id"].as_str().unwrap()))
        .get()
        .await
        .unwrap();
    assert_eq!(records.len(), 1);
    assert_eq!(records[0].user_id, Some(customer.id));
    assert_eq!(records[0].starts_at, next_day);
    assert_eq!(records[0].amount, 315_000);
}

#[laravel::test]
async fn staff_can_book_and_record_cash_for_a_walk_in_without_a_customer_account(
    app: Application,
) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut staff = User::factory().create().await?;
    update!(staff { role: "staff" }).await?;
    let mut payload = booking(laravel::now().timestamp().as_millisecond() + 86_400_000, 1);
    payload["customer_name"] = json!("Pelanggan Cabang");
    payload["payment_option"] = json!("cash");
    payload["start_now"] = json!(true);

    app.post("/bookings/walk-in")
        .acting_as(&customer)
        .json(payload.clone())
        .await
        .assert_forbidden();
    app.post("/bookings/walk-in")
        .acting_as(&staff)
        .json(payload.clone())
        .await
        .assert_redirect();
    let booking = RentalBooking::query()
        .filter(RentalBooking::booked_by.eq(Some(staff.id)))
        .first()
        .await?
        .or_abort(404)?;
    assert_eq!(booking.user_id, None);
    assert_eq!(booking.walk_in_name.as_deref(), Some("Pelanggan Cabang"));
    assert_eq!(booking.status, "pending");
    assert!(booking.starts_at <= laravel::now().timestamp().as_millisecond());
    let dashboard = format!("/dashboard?section=Booking&booking={}", booking.id);
    app.post("/bookings/walk-in")
        .acting_as(&staff)
        .json(payload)
        .await
        .assert_redirect_to(dashboard.as_str());
    app.get(&dashboard)
        .acting_as(&staff)
        .await
        .assert_inertia()
        .equals("bookings.0.cash_due", true)
        .equals("bookings.0.customer", "Pelanggan Cabang");

    let cash = format!("/bookings/{}/cash", booking.id);
    let invoice = format!("/bookings/{}/invoice.pdf", booking.id);
    app.get(&invoice).acting_as(&staff).await.assert_not_found();
    app.post(&cash)
        .acting_as(&staff)
        .json(json!({ "amount": booking.amount - 1 }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["amount"]);
    for _ in 0..2 {
        app.post(&cash)
            .acting_as(&staff)
            .json(json!({ "amount": booking.amount }))
            .await
            .assert_redirect();
    }
    let receipts = RentalCashReceipt::query()
        .filter(RentalCashReceipt::booking_id.eq(booking.id))
        .get()
        .await?;
    assert_eq!(receipts.len(), 1);
    assert_eq!(receipts[0].amount, booking.amount);
    app.get(&dashboard)
        .acting_as(&staff)
        .await
        .assert_inertia()
        .equals("bookings.0.status", "confirmed")
        .equals("bookings.0.paid_in_full", true);
    app.get(&invoice).acting_as(&customer).await.assert_not_found();
    app.get(&invoice)
        .acting_as(&staff)
        .await
        .assert_ok()
        .assert_header("content-type", "application/pdf");
    Ok(())
}

#[laravel::test]
async fn only_an_operator_can_confirm_payment_and_record_handover(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let outsider = User::factory().create().await.unwrap();
    let mut admin = User::factory().create().await.unwrap();
    let mut staff = User::factory().create().await.unwrap();
    update!(admin { role: "admin" }).await.unwrap();
    update!(staff { role: "staff" }).await.unwrap();
    let next_day = laravel::now().timestamp().as_millisecond() + 86_400_000;

    app.get("/dashboard").await.assert_redirect_to("/login");
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(next_day, 1))
        .await
        .assert_redirect_to("/dashboard");
    let mut record = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .first()
        .await
        .unwrap()
        .unwrap();
    update!(record {
        payment_option: "legacy"
    })
    .await
    .unwrap();
    let payment = format!("/bookings/{}/payment", record.id);
    let handover = format!("/bookings/{}/handover", record.id);
    let payload = json!({ "method": "transfer_bank", "reference": "TRANSFER-TEST" });

    app.post(&payment)
        .acting_as(&outsider)
        .json(payload.clone())
        .await
        .assert_not_found();
    app.post(&payment)
        .acting_as(&customer)
        .json(payload)
        .await
        .assert_redirect_to("/dashboard");
    app.patch(&payment).acting_as(&customer).await.assert_forbidden();
    app.patch(&payment).acting_as(&staff).await.assert_forbidden();
    app.patch(&payment)
        .acting_as(&admin)
        .await
        .assert_redirect_to("/dashboard");

    app.post(&handover)
        .acting_as(&customer)
        .json(json!({ "action": "pickup", "notes": "Lengkap" }))
        .await
        .assert_forbidden();
    app.post(&handover)
        .acting_as(&staff)
        .json(json!({ "action": "pickup", "notes": "Lengkap", "collateral": ["other"] }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["other_collateral"]);
    app.post(&handover)
        .acting_as(&staff)
        .json(json!({
            "action": "pickup", "notes": "Lengkap", "collateral": ["ktp", "ktm", "sim", "other"],
            "other_collateral": "Kartu pelajar"
        }))
        .await
        .assert_redirect_to("/dashboard");
    for (action, notes) in [("start", ""), ("return", "Baik"), ("complete", "")] {
        app.post(&handover)
            .acting_as(&staff)
            .json(json!({ "action": action, "notes": notes }))
            .await
            .assert_redirect_to("/dashboard");
    }

    assert_eq!(
        RentalBooking::find(record.id).await.unwrap().unwrap().status,
        "completed"
    );
    let verified = RentalPayment::query()
        .filter(RentalPayment::booking_id.eq(record.id))
        .first()
        .await
        .unwrap()
        .unwrap();
    assert_eq!(verified.verified_by, Some(admin.id));
    app.get("/dashboard")
        .acting_as(&customer)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Dashboard")
        .equals(
            "bookings.0.collateral",
            json!(["KTP", "KTM", "SIM", "Lainnya · Kartu pelajar"]),
        );
}

#[laravel::test]
async fn only_admin_can_change_inventory(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let mut admin = User::factory().create().await.unwrap();
    update!(admin { role: "admin" }).await.unwrap();
    let product = RentalProduct::query()
        .filter(RentalProduct::slug.eq("kamera"))
        .first()
        .await
        .unwrap()
        .unwrap();
    let path = format!("/inventory/{}", product.id);
    let payload = json!({ "stock": 4, "price": 275_000, "maintenance": true });

    app.patch(&path)
        .acting_as(&customer)
        .json(payload.clone())
        .await
        .assert_forbidden();
    app.patch(&path)
        .acting_as(&admin)
        .json(payload)
        .await
        .assert_redirect_to("/dashboard");
    assert!(RentalProduct::find(product.id).await.unwrap().unwrap().maintenance);
}

#[laravel::test]
async fn dated_inventory_uses_reservations_from_the_selected_branch(app: Application) {
    let customer = User::factory().create().await.unwrap();
    let next_day = laravel::now().timestamp().as_millisecond() + 86_400_000;
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking(next_day, 1))
        .await
        .assert_redirect_to("/dashboard");

    let inventory = serde_json::to_value(RentalProduct::inventory(Some(next_day), false).await.unwrap()).unwrap();
    let products = inventory.as_array().unwrap();
    let jakarta = products.iter().find(|product| product["slug"] == "ruang").unwrap();
    let bandung = products
        .iter()
        .find(|product| product["slug"] == "ruang-bandung")
        .unwrap();
    assert_eq!(jakarta["branch"], "Cabang Jakarta");
    assert_eq!(jakarta["available_units"], 0);
    assert_eq!(bandung["available_units"], 2);
}

#[laravel::test]
async fn admins_can_add_categorized_inventory_and_hide_it_from_the_catalog(app: Application) {
    use app::models::{RentalBranch, RentalCategory};

    let customer = User::factory().create().await.unwrap();
    let mut admin = User::factory().create().await.unwrap();
    update!(admin { role: "admin" }).await.unwrap();
    let branch = RentalBranch::query()
        .filter(RentalBranch::name.eq("Cabang Jakarta"))
        .first()
        .await
        .unwrap()
        .unwrap();
    let category = RentalCategory::query()
        .filter(RentalCategory::name.eq("Elektronik"))
        .first()
        .await
        .unwrap()
        .unwrap();
    let fields = json!({
        "name": "Monitor Portabel",
        "location": "Tebet",
        "branch_id": branch.id,
        "category_id": category.id,
        "unit": "hari",
        "price": 85000,
        "stock": 2,
    });
    app.post("/inventory")
        .acting_as(&customer)
        .json(fields.clone())
        .await
        .assert_forbidden();
    app.post("/inventory")
        .acting_as(&admin)
        .json(fields)
        .await
        .assert_redirect_to("/dashboard");

    let product = RentalProduct::query()
        .filter(RentalProduct::name.eq("Monitor Portabel"))
        .first()
        .await
        .unwrap()
        .unwrap();
    assert_eq!(product.branch_id, branch.id);
    assert_eq!(product.category_id, category.id);
    app.patch(&format!("/inventory/{}", product.id))
        .acting_as(&admin)
        .json(json!({ "stock": 2, "price": 85000, "maintenance": false, "active": false }))
        .await
        .assert_redirect_to("/dashboard");

    let inventory = serde_json::to_value(RentalProduct::inventory(None, false).await.unwrap()).unwrap();
    assert!(
        inventory
            .as_array()
            .unwrap()
            .iter()
            .all(|entry| entry["id"] != product.id)
    );
    let mut payload = booking(laravel::now().timestamp().as_millisecond() + 86_400_000, 1);
    payload["product"] = json!(product.slug);
    app.post("/bookings")
        .acting_as(&customer)
        .json(payload)
        .await
        .assert_unprocessable();
}
