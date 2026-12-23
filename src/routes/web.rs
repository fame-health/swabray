use laravel::auth::{Authenticate, RedirectIfAuthenticated};
use laravel::http::middleware::Throttle;
use laravel::prelude::*;

use crate::http::handlers::{
    accounts, booking_settings, bookings, branch_locations, chat, chat_admin, chat_knowledge, dashboard, finance,
    finance_expenses, finance_payments, rental_cash, rental_handovers, rental_inventory, rental_invoices,
    rental_late_fee_receipts, rental_payments, rental_qris, rental_reviews, rental_vouchers, sessions, users, welcome,
};
use crate::http::handlers::{
    rental_center, rental_changes, rental_members, rental_offers, rental_units, rental_vendors, rental_waitlist,
};

pub fn routes(route: &mut Router) {
    route.get("/", welcome::show);
    route.get("/chat", chat::show).middleware(Throttle::per_minute(60));
    route.post("/chat", chat::store).middleware(Throttle::per_minute(12));
    route.delete("/chat", chat::destroy).middleware(Throttle::per_minute(6));
    route
        .get(
            "/catalog/availability",
            crate::http::handlers::rental_availability::show,
        )
        .middleware(Throttle::per_minute(90));
    route
        .get("/catalog/vouchers/preview", rental_vouchers::show)
        .middleware(Throttle::per_minute(45));
    route.post("/catalog/bookings", bookings::store_from_catalog);
    route.middleware(RedirectIfAuthenticated).group(|route| {
        route.get("/login", sessions::create);
        route
            .post("/login", sessions::store)
            .middleware(Throttle::per_minute(10));
        route.get("/register", accounts::create);
        route
            .post("/register", accounts::store)
            .middleware(Throttle::per_minute(5));
    });
    route.middleware(Authenticate).group(|route| {
        route.post("/logout", sessions::destroy);
        route.get("/dashboard", dashboard::show);
        route.get("/rental", rental_center::index);
        route.get("/bookings/{id}/evidence", rental_center::show);
        route.post("/bookings/{id}/changes", rental_changes::store);
        route.patch("/bookings/{id}/changes", rental_changes::update);
        route.post("/rental/contact", rental_members::store);
        route.patch("/rental/members/{id}", rental_members::update);
        route.post("/admin/users", users::store);
        route.post("/rental/waitlist", rental_waitlist::store);
        route.delete("/rental/waitlist/{id}", rental_waitlist::destroy);
        route.post("/rental/vendors", rental_vendors::store);
        route.patch("/rental/vendors/{id}", rental_vendors::update);
        route.patch("/rental/units/{id}", rental_units::update);
        route.post("/rental/offers", rental_offers::store);
        route.delete("/rental/offers/{id}", rental_offers::destroy);
        route.get("/admin/finance", finance::index);
        route.get("/admin/finance/export", finance::export);
        route.get("/admin/settings", booking_settings::edit);
        route.get("/admin/chatbot", chat_admin::index);
        route.patch("/admin/chatbot", chat_admin::update);
        route.patch("/admin/chatbot/conversations/{id}", chat_admin::follow_up::update);
        route.delete("/admin/chatbot/conversations/{id}", chat_admin::follow_up::destroy);
        route
            .post("/admin/chatbot/knowledge", chat_knowledge::store)
            .middleware(Throttle::per_minute(15));
        route.patch("/admin/chatbot/knowledge/{id}", chat_knowledge::update);
        route.delete("/admin/chatbot/knowledge/{id}", chat_knowledge::destroy);
        route.patch("/admin/settings", booking_settings::update);
        route.post("/admin/settings/vouchers", rental_vouchers::store);
        route.patch("/admin/settings/vouchers/{id}", rental_vouchers::update);
        route.delete("/admin/settings/vouchers/{id}", rental_vouchers::destroy);
        route.post("/admin/finance/expenses", finance_expenses::store);
        route.patch("/admin/finance/expenses/{id}", finance_expenses::update);
        route.patch("/admin/finance/payments/{id}", finance_payments::update);
        route.put("/branches/{id}/location", branch_locations::update);
        route.post("/bookings", bookings::store);
        route.post("/bookings/walk-in", bookings::store_walk_in);
        route.delete("/bookings/{id}", bookings::destroy);
        route.post("/bookings/{id}/payment", rental_payments::store);
        route.patch("/bookings/{id}/payment", rental_payments::update);
        route.post("/bookings/{id}/cash", rental_cash::store);
        route.post("/bookings/{id}/late-fee-receipt", rental_late_fee_receipts::store);
        route.get("/bookings/{id}/invoice.pdf", rental_invoices::show);
        route
            .post("/bookings/{id}/qris", rental_qris::store)
            .middleware(Throttle::per_minute(8));
        route
            .patch("/bookings/{id}/qris", rental_qris::update)
            .middleware(Throttle::per_minute(12));
        route.post("/bookings/{id}/handover", rental_handovers::store);
        route.post("/bookings/{id}/review", rental_reviews::store);
        route.post("/inventory", rental_inventory::store);
        route.patch("/inventory/{id}", rental_inventory::update);
    });
    route.fallback(async || laravel::abort(404));
}
