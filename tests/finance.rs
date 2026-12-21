use app::models::{RentalBooking, RentalExpense, RentalPayment, RentalProduct, RentalVoucher, User};
use laravel::model::update;
use laravel::testing::prelude::*;

#[laravel::test]
async fn central_rates_apply_to_new_bookings_and_only_managers_can_change_them(
    app: Application,
) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut manager = User::factory().create().await?;
    update!(manager { role: "admin" }).await?;
    app.get("/admin/settings").acting_as(&customer).await.assert_forbidden();
    app.patch("/admin/settings")
        .acting_as(&customer)
        .json(json!({ "deposit_rate": 35, "late_fee_rate": 12 }))
        .await
        .assert_forbidden();

    let start = laravel::now().timestamp().as_millisecond() + 86_400_000;
    let mut payload = json!({
        "product": "kamera", "request_id": laravel::str::uuid().to_string(),
        "starts_at": start, "duration": 1, "quantity": 1, "payment_option": "qris",
        "deposit_rate": 20, "late_fee_rate": 10, "voucher": "SEWA10",
    });
    app.post("/bookings")
        .acting_as(&customer)
        .json(payload.clone())
        .await
        .assert_redirect();
    app.patch("/admin/settings")
        .acting_as(&manager)
        .json(json!({ "deposit_rate": 0, "late_fee_rate": 101 }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["deposit_rate", "late_fee_rate"]);
    app.patch("/admin/settings")
        .acting_as(&manager)
        .json(json!({ "deposit_rate": 35, "late_fee_rate": 12 }))
        .await
        .assert_redirect_to("/admin/settings");
    app.get("/admin/settings")
        .acting_as(&manager)
        .await
        .assert_inertia()
        .component("Settings")
        .equals("settings.deposit_rate", 35)
        .equals("settings.late_fee_rate", 12);
    payload["request_id"] = json!(laravel::str::uuid().to_string());
    payload["starts_at"] = json!(start + 86_400_000);
    app.post("/bookings")
        .acting_as(&customer)
        .json(payload.clone())
        .await
        .assert_unprocessable()
        .assert_invalid(&["booking_settings"]);
    payload["deposit_rate"] = json!(35);
    payload["late_fee_rate"] = json!(12);
    app.post("/bookings")
        .acting_as(&customer)
        .json(payload)
        .await
        .assert_redirect();
    let bookings = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .order_by(RentalBooking::id.asc())
        .get()
        .await?;
    assert_eq!(bookings.len(), 2);
    assert_eq!((bookings[0].qris_amount(), bookings[0].late_fee_rate), (45_000, 10));
    assert_eq!((bookings[1].qris_amount(), bookings[1].late_fee_rate), (78_750, 12));
    app.get("/admin/finance")
        .acting_as(&manager)
        .await
        .assert_inertia()
        .equals("payments.0.amount", 45_000)
        .equals("payments.1.amount", 78_750);
    Ok(())
}

#[laravel::test]
async fn admin_generated_vouchers_apply_before_the_qris_deposit(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    let mut staff = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    update!(staff { role: "staff" }).await?;

    let endpoint = "/admin/settings/vouchers";
    let request_id = "7c25bd8c-5017-45b1-90a4-352ecb58dbd1";
    let code = "SB-7C25BD8C5017";
    let payload = json!({ "discount_percent": 15, "request_id": request_id });
    for user in [&customer, &staff] {
        app.post(endpoint)
            .acting_as(user)
            .json(payload.clone())
            .await
            .assert_forbidden();
    }
    app.post(endpoint)
        .acting_as(&admin)
        .json(json!({ "discount_percent": 100, "request_id": request_id }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["discount_percent"]);
    for _ in 0..2 {
        app.post(endpoint)
            .acting_as(&admin)
            .json(payload.clone())
            .follow_redirects()
            .await
            .assert_inertia()
            .component("Settings")
            .flash("generated_voucher", code)
            .equals("vouchers.0.code", code)
            .equals("vouchers.0.discount_percent", 15)
            .equals("vouchers.0.active", true);
    }
    let vouchers = RentalVoucher::query()
        .filter(RentalVoucher::code.eq(code))
        .get()
        .await?;
    assert_eq!(vouchers.len(), 1);

    app.post("/bookings")
        .acting_as(&customer)
        .json(json!({
            "product": "kamera", "request_id": laravel::str::uuid().to_string(),
            "starts_at": laravel::now().timestamp().as_millisecond() + 86_400_000,
            "duration": 1, "quantity": 1, "payment_option": "qris", "voucher": code.to_lowercase(),
        }))
        .await
        .assert_redirect();
    let booking = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .first()
        .await?
        .or_abort(404)?;
    assert_eq!(
        (booking.discount, booking.amount, booking.qris_amount()),
        (37_500, 212_500, 42_500)
    );
    Ok(())
}

#[laravel::test]
async fn custom_vouchers_can_be_edited_expire_and_be_deleted_without_losing_booking_discounts(
    app: Application,
) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    app.freeze_time();
    let now = laravel::now().timestamp().as_millisecond();
    let vouchers = "/admin/settings/vouchers";
    let mut payload = json!({
        "request_id": laravel::str::uuid().to_string(),
        "code": "hemat_akhir-pekan", "discount_percent": 15, "duration_days": 2,
    });
    app.post(vouchers)
        .acting_as(&admin)
        .json(payload.clone())
        .follow_redirects()
        .await
        .assert_inertia()
        .equals("vouchers.0.code", "HEMAT_AKHIR-PEKAN")
        .equals("vouchers.0.expires_at", now + 172_800_000);
    let voucher = RentalVoucher::query()
        .filter(RentalVoucher::code.eq("HEMAT_AKHIR-PEKAN"))
        .first()
        .await?
        .or_abort(404)?;
    payload["request_id"] = json!(laravel::str::uuid().to_string());
    app.post(vouchers)
        .acting_as(&admin)
        .json(payload)
        .await
        .assert_invalid(&["code"]);

    let path = format!("{vouchers}/{}", voucher.id);
    let updated = json!({ "code": "HEMAT25", "discount_percent": 25, "duration_days": 1, "active": true });
    app.patch(&path)
        .acting_as(&customer)
        .json(updated.clone())
        .await
        .assert_forbidden();
    app.patch(&path)
        .acting_as(&admin)
        .json(updated.clone())
        .follow_redirects()
        .await
        .assert_inertia()
        .equals("vouchers.0.code", "HEMAT25")
        .equals("vouchers.0.expires_at", now + 86_400_000);
    let preview = "/catalog/vouchers/preview?code=%20hemat25%20";
    app.get(preview)
        .await
        .assert_ok()
        .assert_header("cache-control", "no-store")
        .assert_json(json!({ "discount_percent": 25 }));

    let booking_payload = || {
        json!({
            "product": "kamera", "request_id": laravel::str::uuid().to_string(),
            "starts_at": laravel::now().timestamp().as_millisecond() + 172_800_000,
            "duration": 1, "quantity": 1, "payment_option": "cash", "voucher": "hemat25",
        })
    };
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking_payload())
        .await
        .assert_redirect();
    app.travel(25.hours());
    app.get(preview).await.assert_ok().assert_json(json!({
        "message": "Voucher ini sudah kedaluwarsa. Pakai kode lain, atau hapus untuk lanjut."
    }));
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking_payload())
        .await
        .assert_invalid(&["voucher"]);
    app.patch(&path)
        .acting_as(&admin)
        .json(updated)
        .await
        .assert_redirect_to("/admin/settings");
    app.delete(&path).acting_as(&customer).await.assert_forbidden();
    app.delete(&path)
        .acting_as(&admin)
        .follow_redirects()
        .await
        .assert_inertia()
        .equals("vouchers.0.code", "SEWA10");
    app.get(preview).await.assert_ok().assert_json(json!({
        "message": "Kode voucher tidak ditemukan atau sudah tidak aktif. Cek kodenya, atau hapus untuk lanjut."
    }));
    app.post("/bookings")
        .acting_as(&customer)
        .json(booking_payload())
        .await
        .assert_invalid(&["voucher"]);
    let booking = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .first()
        .await?
        .or_abort(404)?;
    assert_eq!((booking.voucher_id, booking.discount), (Some(voucher.id), 62_500));
    Ok(())
}

#[laravel::test]
async fn overdue_returns_create_a_late_fee_that_is_collected_once(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    let mut staff = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    update!(staff { role: "staff" }).await?;
    let now = laravel::now().timestamp().as_millisecond();
    app.post("/bookings")
        .acting_as(&customer)
        .json(json!({
            "product": "ruang", "request_id": laravel::str::uuid().to_string(), "starts_at": now + 86_400_000,
            "duration": 1, "quantity": 1, "payment_option": "cash", "voucher": "SEWA10",
        }))
        .await
        .assert_redirect();
    let mut booking = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .first()
        .await?
        .or_abort(404)?;
    let id = booking.id;
    let base_cash = format!("/bookings/{id}/cash");
    let handover = format!("/bookings/{id}/handover");
    let receipt = format!("/bookings/{id}/late-fee-receipt");
    let invoice = format!("/bookings/{id}/invoice.pdf");
    app.post(base_cash)
        .acting_as(&admin)
        .json(json!({ "amount": 157_500 }))
        .await
        .assert_redirect();
    for action in ["pickup", "start"] {
        app.post(&handover)
            .acting_as(&staff)
            .json(json!({ "action": action, "notes": "Baik" }))
            .await
            .assert_redirect();
    }
    let ends_at = now - 3_600_001;
    update!(booking {
        starts_at: ends_at - 3_600_000,
        ends_at: ends_at
    })
    .await?;
    assert_eq!(booking.late_fee_at(ends_at)?, 0);
    assert_eq!(booking.late_fee_at(ends_at + 1)?, 17_500);
    app.post(&handover)
        .acting_as(&staff)
        .json(json!({ "action": "return", "notes": "Baik" }))
        .await
        .assert_redirect();
    app.get("/admin/finance?stage=late_fee")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("queue.late_fee", 1)
        .equals("payments.0.amount", 35_000);
    app.post(&handover)
        .acting_as(&staff)
        .json(json!({ "action": "complete" }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["action"]);
    app.get(&invoice).acting_as(&customer).await.assert_not_found();
    app.post(&receipt)
        .acting_as(&customer)
        .json(json!({ "amount": 35_000 }))
        .await
        .assert_forbidden();
    app.post(&receipt)
        .acting_as(&staff)
        .json(json!({ "amount": 1 }))
        .await
        .assert_unprocessable();
    for _ in 0..2 {
        app.post(&receipt)
            .acting_as(&staff)
            .json(json!({ "amount": 35_000 }))
            .await
            .assert_redirect();
    }
    app.post(&handover)
        .acting_as(&staff)
        .json(json!({ "action": "complete" }))
        .await
        .assert_redirect();
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("queue.late_fee", 0)
        .equals("trend.0.late_fees", 35_000)
        .equals("trend.0.income", 192_500);
    app.get("/dashboard?section=Ringkasan")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("overview.0.income", 0)
        .equals("overview.29.income", 192_500)
        .equals("overview.29.bookings", 1)
        .equals("overview.29.completed", 1);
    app.get("/dashboard?section=Ringkasan")
        .acting_as(&staff)
        .await
        .assert_inertia()
        .equals("overview", json!([]));
    app.get(&invoice)
        .acting_as(&customer)
        .await
        .assert_ok()
        .assert_header("content-type", "application/pdf")
        .assert_see("Denda keterlambatan");
    Ok(())
}

#[laravel::test]
async fn finance_reports_are_visible_only_to_administrators(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut staff = User::factory().create().await?;
    let mut manager = User::factory().create().await?;
    update!(staff { role: "staff" }).await?;
    update!(manager { role: "super_admin" }).await?;

    app.get("/admin/finance").await.assert_redirect_to("/login");
    for visitor in [&customer, &staff] {
        app.get("/admin/finance").acting_as(visitor).await.assert_forbidden();
        app.get("/admin/finance/export")
            .acting_as(visitor)
            .await
            .assert_forbidden();
        app.patch("/admin/finance/payments/1")
            .acting_as(visitor)
            .json(json!({ "decision": "verify", "submitted_at": 123 }))
            .await
            .assert_forbidden();
    }
    app.get("/admin/finance")
        .acting_as(&manager)
        .await
        .assert_ok()
        .assert_inertia()
        .component("Finance")
        .equals("queue.outstanding", 0);
    Ok(())
}

#[laravel::test]
async fn revising_a_payment_preserves_the_booking_and_waits_for_verification(app: Application) -> laravel::Result<()> {
    let customer = User::factory().create().await?;
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    let now = laravel::now();
    let today = now.in_tz("Asia/Jakarta")?.date();
    let range = format!("?from={today}&to={today}");
    let report = format!("/admin/finance{range}");
    let starts_at = now.timestamp().as_millisecond() + 86_400_000;
    app.post("/bookings")
        .acting_as(&customer)
        .json(json!({
            "product": "kamera", "request_id": laravel::str::Uuid::from_u128(1).to_string(),
            "starts_at": starts_at, "duration": 2, "quantity": 1, "voucher": "SEWA10", "payment_option": "qris"
        }))
        .await
        .assert_redirect();
    let mut booking = RentalBooking::query()
        .filter(RentalBooking::user_id.eq(Some(customer.id)))
        .first()
        .await?
        .or_abort(404)?;
    update!(booking {
        payment_option: "legacy"
    })
    .await?;
    let endpoint = format!("/bookings/{}/payment", booking.id);
    let review = format!("/admin/finance/payments/{}{range}", booking.id);
    app.post(&endpoint)
        .acting_as(&customer)
        .json(json!({ "method": "qris", "reference": "QRIS-TEST-1" }))
        .await
        .assert_redirect();
    let payment = RentalPayment::query()
        .filter(RentalPayment::booking_id.eq(booking.id))
        .first()
        .await?
        .or_abort(404)?;
    app.get(&report)
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("queue.review", 1)
        .equals("queue.outstanding", 450_000)
        .has_count("entries", 0);

    app.patch(&review)
        .acting_as(&admin)
        .json(json!({ "decision": "verify", "submitted_at": payment.submitted_at - 1 }))
        .await
        .assert_unprocessable()
        .assert_invalid(&["action"]);
    app.patch(&review)
        .acting_as(&admin)
        .json(json!({ "decision": "revise", "submitted_at": payment.submitted_at, "reason": "Referensi belum cocok" }))
        .await
        .assert_redirect();
    app.get(&report)
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("queue.revision", 1)
        .equals("queue.review", 0)
        .has_count("entries", 0);
    app.get("/dashboard")
        .acting_as(&customer)
        .await
        .assert_inertia()
        .equals("bookings.0.payment_rejection", "Referensi belum cocok")
        .equals("bookings.0.status", "pending");

    app.post(&endpoint)
        .acting_as(&customer)
        .json(json!({ "method": "qris", "reference": "QRIS-TEST-2" }))
        .await
        .assert_redirect();
    let current = RentalPayment::find(payment.id).await?.or_abort(404)?;
    assert!(current.rejected_at.is_none());
    app.patch(&review)
        .acting_as(&admin)
        .json(json!({ "decision": "verify", "submitted_at": current.submitted_at }))
        .await
        .assert_redirect();
    app.get(&report)
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_inertia()
        .equals("queue.outstanding", 0)
        .equals("trend.0.gross", 500_000)
        .equals("trend.0.discounts", 50_000)
        .equals("trend.0.income", 450_000)
        .equals("entries.0.reference", "QRIS-TEST-2")
        .equals("entries.0.entry_date", today.to_string());

    let other_product = RentalProduct::query()
        .filter(RentalProduct::slug.eq("ruang"))
        .first()
        .await?
        .or_abort(404)?;
    app.get(format!("{report}&branch={}", other_product.branch_id))
        .acting_as(&admin)
        .await
        .assert_inertia()
        .has_count("entries", 0)
        .has_count("trend", 0);
    Ok(())
}

#[laravel::test]
async fn expenses_are_idempotent_and_retained_after_voiding(app: Application) -> laravel::Result<()> {
    let mut admin = User::factory().create().await?;
    update!(admin { role: "admin" }).await?;
    let today = laravel::now().in_tz("Asia/Jakarta")?.date();
    let payload = json!({
        "request_id": laravel::str::Uuid::from_u128(2).to_string(), "spent_on": today.to_string(),
        "category": "perawatan", "description": "=1+1, servis kamera", "amount": 150_000,
    });
    let mut invalid = payload.clone();
    invalid["amount"] = json!(0);
    app.post("/admin/finance/expenses")
        .acting_as(&admin)
        .json(invalid)
        .await
        .assert_unprocessable()
        .assert_invalid(&["amount"]);
    for _ in 0..2 {
        app.post("/admin/finance/expenses")
            .acting_as(&admin)
            .json(payload.clone())
            .await
            .assert_redirect();
    }
    let entries = RentalExpense::query()
        .filter(RentalExpense::recorded_by.eq(admin.id))
        .get()
        .await?;
    assert_eq!(entries.len(), 1);
    let expense = &entries[0];
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("trend.0.expenses", 150_000)
        .equals("entries.0.branch", "Pusat");
    app.get("/admin/finance/export")
        .acting_as(&admin)
        .await
        .assert_ok()
        .assert_header_contains("content-disposition", "sewabray-finance")
        .assert_see("'=1+1, servis kamera");

    let void = format!("/admin/finance/expenses/{}", expense.id);
    app.patch(&void)
        .acting_as(&admin)
        .json(json!({ "reason": "Tercatat ganda di luar aplikasi" }))
        .await
        .assert_redirect();
    app.get("/admin/finance")
        .acting_as(&admin)
        .await
        .assert_inertia()
        .equals("trend.0.expenses", 0)
        .equals("entries.0.amount", 150_000)
        .equals("entries.0.void_reason", "Tercatat ganda di luar aplikasi");
    Ok(())
}
