use laravel::inertia;
use laravel::prelude::*;
use laravel::validation::invalid;

use crate::models::User;

use super::{
    finance::{self, FinanceQuery},
    rental_payments::{self, ReviewDecision},
};

#[laravel::input]
#[validate(authenticated)]
pub struct ReviewPayment {
    #[validate(required, max_length(10))]
    decision: String,
    #[validate(min_value(1))]
    submitted_at: i64,
    #[validate(max_length(240))]
    reason: Option<String>,
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Query(filters): Query<FinanceQuery>,
    Valid(input): Valid<ReviewPayment>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let (decision, notice) = match input.decision.as_str() {
        "verify" => (
            ReviewDecision::Verify,
            "Pembayaran terverifikasi dan masuk laporan omzet.",
        ),
        "revise" => {
            let Some(reason) = input
                .reason
                .as_deref()
                .map(str::trim)
                .filter(|reason| !reason.is_empty())
            else {
                invalid!(reason => "Tulis alasan agar pelanggan tahu yang perlu diperbaiki.");
            };
            (
                ReviewDecision::RequestRevision(reason),
                "Permintaan perbaikan tampil di dashboard pelanggan.",
            )
        }
        _ => invalid!(decision => "Pilih tindakan verifikasi yang tersedia."),
    };
    rental_payments::review(&user, id, Some(input.submitted_at), decision).await?;
    inertia::flash("finance_notice", notice)?;
    Ok(filters.redirect())
}
