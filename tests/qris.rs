use app::models::{RentalBooking, RentalPayment, RentalQrisOrder, User};
use laravel::http::client::{self, Request};
use laravel::model::update;
use laravel::testing::prelude::*;
use sha2::{Digest, Sha512};

const TX: &str = "a4558ce0-04ea-4a06-83b0-02385a6e235f";
const QR: &str = "https://api.sandbox.midtrans.com/v2/qris/a4558ce0-04ea-4a06-83b0-02385a6e235f/qr-code";

fn sandbox() -> Application {
    app::testing::configure()
        .with_env("MIDTRANS_SERVER_KEY", "SB-Mid-server-test-only")
        .with_env("MIDTRANS_SIGNATURE_SECRET_KEY", "test-notification-secret")
        .create()
}

async fn booking(app: &Application, owner: &User) -> RentalBooking {
    app.post("/bookings")
        .acting_as(owner)
        .json(json!({
            "product": "kamera", "request_id": laravel::str::uuid().to_string(),
            "starts_at": laravel::now().timestamp().as_millisecond() + 86_400_000,
            "duration": 1, "quantity": 1, "payment_option": "qris",
        }))
        .await
        .assert_redirect();
    RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(owner.id)))
        .first()
        .await
        .unwrap()
        .unwrap()
}

fn pending(request: &Request) -> serde_json::Value {
    let body = request.data();
    json!({
        "status_code": "201", "order_id": body["transaction_details"]["order_id"],
        "transaction_id": TX, "transaction_status": "pending", "payment_type": "qris",
        "gross_amount": "50000.00", "currency": "IDR",
        "actions": [{ "name": "generate-qr-code", "url": QR }],
    })
}

fn settled(request: &Request, amount: &str) -> serde_json::Value {
    let order_id = request.url().split('/').rev().nth(1).unwrap();
    json!({
        "status_code": "200", "order_id": order_id, "transaction_id": TX,
        "transaction_status": "settlement", "payment_type": "qris",
        "gross_amount": amount, "currency": "IDR", "fraud_status": "accept",
    })
}

#[laravel::test(app = sandbox)]
async fn admin_can_accept_full_qris_for_an_immediate_walk_in(app: Application) -> laravel::Result<()> {
    walk_in_qris(app, true).await
}

#[laravel::test(app = sandbox)]
async fn staff_can_accept_a_configured_qris_deposit_for_a_walk_in(app: Application) -> laravel::Result<()> {
    walk_in_qris(app, false).await
}

async fn walk_in_qris(app: Application, full: bool) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    let mut staff = User::factory().create().await?;
    let mut other_staff = User::factory().create().await?;
    let customer = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    update!(staff { role: "staff" }).await?;
    update!(other_staff { role: "staff" }).await?;
    let operator = if full { &admin } else { &staff };
    app.patch("/admin/settings")
        .acting_as(&admin)
        .json(json!({ "deposit_rate": 35, "late_fee_rate": 10 }))
        .await
        .assert_redirect();

    app.post("/bookings/walk-in")
        .acting_as(operator)
        .json(json!({
            "product": "kamera", "request_id": laravel::str::uuid().to_string(),
            "starts_at": laravel::now().timestamp().as_millisecond(), "start_now": true,
            "duration": 1, "quantity": 1, "payment_option": "qris", "pay_in_full": full,
            "voucher": "SEWA10", "deposit_rate": 35, "customer_name": "Pelanggan Langsung",
        }))
        .await
        .assert_redirect();
    let booking = RentalBooking::query()
        .filter(RentalBooking::booked_by.eq(Some(operator.id)))
        .first()
        .await?
        .or_abort(404)?;
    assert!(booking.walk_in_start_now);
    assert_eq!(booking.user_id, None);
    assert_eq!(booking.deposit_rate, if full { 100 } else { 35 });
    let id = booking.id;
    let amount = if full { 225_000 } else { 78_750 };
    let invoice = format!("/bookings/{id}/invoice.pdf");
    let qris = format!("/bookings/{id}/qris");
    let cash = format!("/bookings/{id}/cash");
    let detail = format!("/dashboard?section=Booking&booking={id}");
    let provider_amount = format!("{amount}.00");
    let http = client::fake()
        .with("https://api.sandbox.midtrans.com/v2/charge", {
            let provider_amount = provider_amount.clone();
            move |request: &Request| {
                let mut response = pending(request);
                response["gross_amount"] = json!(provider_amount);
                response
            }
        })
        .with(
            "https://api.sandbox.midtrans.com/v2/*/status",
            move |request: &Request| settled(request, &provider_amount),
        );

    for outsider in [&customer, &other_staff] {
        app.post(&qris).acting_as(outsider).await.assert_not_found();
        app.patch(&qris).acting_as(outsider).await.assert_not_found();
    }
    http.assert_nothing_sent();
    app.post(&qris)
        .acting_as(operator)
        .await
        .assert_redirect_to(detail.as_str());
    http.assert_sent(|request| request.data()["transaction_details"]["gross_amount"] == amount);
    app.get(&detail)
        .acting_as(operator)
        .await
        .assert_inertia()
        .equals("bookings.0.qris_url", QR)
        .equals("bookings.0.deposit_due", amount);
    app.get(&invoice).acting_as(operator).await.assert_not_found();
    app.patch(&qris)
        .acting_as(operator)
        .await
        .assert_redirect_to(detail.as_str());
    app.get(&detail)
        .acting_as(operator)
        .await
        .assert_inertia()
        .equals("bookings.0.status", "confirmed")
        .equals("bookings.0.qris_status", "paid")
        .equals("bookings.0.paid_in_full", full)
        .equals("bookings.0.cash_due", !full);
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("entries.0.amount", amount)
        .equals("entries.0.payment_stage", if full { "full" } else { "deposit" });
    if full {
        app.post(&cash)
            .acting_as(operator)
            .json(json!({ "amount": 1 }))
            .await
            .assert_unprocessable();
    } else {
        app.get(&invoice).acting_as(operator).await.assert_not_found();
        app.post(&cash)
            .acting_as(operator)
            .json(json!({ "amount": 146_250 }))
            .await
            .assert_redirect();
    }
    app.get(&invoice)
        .acting_as(operator)
        .await
        .assert_ok()
        .assert_header("content-type", "application/pdf");
    app.get(&invoice).acting_as(&customer).await.assert_not_found();
    Ok(())
}

#[laravel::test(app = sandbox)]
async fn qris_charge_uses_booking_amount_and_records_a_confirmed_receipt_once(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let outsider = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    let booking = booking(&app, &owner).await;
    let endpoint = format!("/bookings/{}/qris", booking.id);
    let catalog_endpoint = format!("{endpoint}?catalog=true&date=2026-12-20");
    let manual = format!("/bookings/{}/payment", booking.id);
    let http = client::fake()
        .with("https://api.sandbox.midtrans.com/v2/charge", pending)
        .with("https://api.sandbox.midtrans.com/v2/*/status", |request: &Request| {
            settled(request, "50000.00")
        });

    app.post(&endpoint).acting_as(&outsider).await.assert_not_found();
    http.assert_nothing_sent();
    app.post(&catalog_endpoint)
        .acting_as(&owner)
        .json(json!({ "gross_amount": 1 }))
        .follow_redirects()
        .await
        .assert_inertia()
        .component("Welcome")
        .equals("availabilityDate", "2026-12-20")
        .flash("catalog_qris.id", booking.id)
        .flash("catalog_qris.qris_url", QR)
        .flash("catalog_qris.qris_status", "pending")
        .has_flash("catalog_qris.qris_expires_at");
    app.post(&endpoint)
        .acting_as(&owner)
        .await
        .assert_redirect_to("/dashboard");
    http.assert_sent_count(1);
    http.assert_sent(|request| {
        request.url() == "https://api.sandbox.midtrans.com/v2/charge"
            && request.data()["transaction_details"]["gross_amount"] == booking.qris_amount()
            && request.data()["payment_type"] == "qris"
    });
    let order = RentalQrisOrder::query()
        .filter(RentalQrisOrder::booking_id.eq(booking.id))
        .first()
        .await?
        .or_abort(404)?;
    app.get(format!("/dashboard?booking={}", booking.id))
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("qrisEnabled", true)
        .equals("selectedBooking", booking.id)
        .equals("bookings.0.qris_url", QR)
        .equals("bookings.0.status", "pending");
    app.post(&manual)
        .acting_as(&owner)
        .json(json!({ "method": "transfer_bank", "reference": "TRANSFER-QA" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["method"]);

    let payload = json!({ "order_id": order.order_id, "status_code": "200", "gross_amount": "50000.00", "signature_key": "forged" });
    app.post("/api/midtrans/notifications")
        .json(payload.clone())
        .await
        .assert_forbidden();
    http.assert_sent_count(1);
    let signature = Sha512::digest(format!("{}20050000.00test-notification-secret", order.order_id).as_bytes())
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect::<String>();
    let mut signed = payload;
    signed["signature_key"] = json!(signature);
    app.post("/api/midtrans/notifications").json(signed).await.assert_ok();
    app.patch(&catalog_endpoint)
        .acting_as(&owner)
        .follow_redirects()
        .await
        .assert_inertia()
        .flash("catalog_qris.qris_status", "paid");

    let payment = RentalPayment::query()
        .filter(RentalPayment::booking_id.eq(booking.id))
        .get()
        .await?;
    assert_eq!(payment.len(), 1);
    assert_eq!(payment[0].provider, "midtrans_qris");
    assert!(payment[0].verified_at.is_some());
    assert!(payment[0].verified_by.is_none());
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("trend.0.income", 50_000)
        .equals("entries.0.reference", order.order_id)
        .equals("entries.0.recorded_by", "Midtrans Sandbox");

    let invoice = format!("/bookings/{}/invoice.pdf", booking.id);
    app.get(&invoice).acting_as(&owner).await.assert_not_found();
    app.post(format!("/bookings/{}/handover", booking.id))
        .acting_as(&admin)
        .json(json!({ "action": "pickup", "notes": "Barang siap" }))
        .await
        .assert_unprocessable();
    app.post(format!("/bookings/{}/cash", booking.id))
        .acting_as(&admin)
        .json(json!({ "amount": 200_000 }))
        .await
        .assert_redirect();
    app.get(&invoice)
        .acting_as(&owner)
        .await
        .assert_ok()
        .assert_header("content-type", "application/pdf");
    app.get(&invoice).acting_as(&outsider).await.assert_not_found();
    Ok(())
}

#[laravel::test(app = sandbox)]
async fn qris_does_not_confirm_a_booking_when_midtrans_reports_a_different_amount(
    app: Application,
) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    let booking = booking(&app, &owner).await;
    let endpoint = format!("/bookings/{}/qris", booking.id);
    let http = client::fake()
        .with("https://api.sandbox.midtrans.com/v2/charge", pending)
        .with("https://api.sandbox.midtrans.com/v2/*/status", |request: &Request| {
            settled(request, "49999.00")
        });
    app.post(&endpoint).acting_as(&owner).await.assert_redirect();
    app.patch(&endpoint).acting_as(&owner).await.assert_redirect();
    http.assert_sent_count(2);
    app.get("/dashboard")
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("bookings.0.status", "pending")
        .equals("bookings.0.qris_status", "review");
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .has_count("entries", 0)
        .equals("qrisIssues.0.booking_id", booking.id);
    Ok(())
}

#[laravel::test(app = sandbox)]
async fn a_qris_payment_received_after_the_booking_hold_requires_review(app: Application) -> laravel::Result<()> {
    let owner = User::factory().create().await?;
    let mut booking = booking(&app, &owner).await;
    let endpoint = format!("/bookings/{}/qris", booking.id);
    let http = client::fake()
        .with("https://api.sandbox.midtrans.com/v2/charge", pending)
        .with("https://api.sandbox.midtrans.com/v2/*/status", |request: &Request| {
            settled(request, "50000.00")
        });
    app.post(&endpoint).acting_as(&owner).await.assert_redirect();
    update!(booking {
        payment_due_at: laravel::now().timestamp().as_millisecond() - 1
    })
    .await?;
    app.patch(&endpoint).acting_as(&owner).await.assert_redirect();
    http.assert_sent_count(2);
    app.get("/dashboard")
        .acting_as(&owner)
        .await
        .assert_inertia()
        .equals("bookings.0.status", "expired")
        .equals("bookings.0.qris_status", "review");
    assert!(
        RentalPayment::query()
            .filter(RentalPayment::booking_id.eq(booking.id))
            .first()
            .await?
            .is_none()
    );
    Ok(())
}
