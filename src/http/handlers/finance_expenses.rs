use laravel::db;
use laravel::inertia;
use laravel::model::update;
use laravel::prelude::*;
use laravel::time::civil::Date;
use laravel::validation::invalid;

use crate::models::{RentalActivity, RentalBranch, RentalExpense, User};

use super::finance::{self, FinanceQuery};

#[laravel::input]
#[validate(authenticated)]
pub struct NewExpense {
    #[validate(required, max_length(36))]
    request_id: String,
    #[validate(exists(RentalBranch::id))]
    branch_id: Option<u64>,
    spent_on: Date,
    #[validate(required, max_length(30))]
    category: String,
    #[validate(required, max_length(200))]
    description: String,
    #[validate(min_value(1), max_value(1000000000000))]
    amount: i64,
}

#[laravel::input]
#[validate(authenticated)]
pub struct VoidExpense {
    #[validate(required, max_length(240))]
    reason: String,
}

pub async fn store(
    Authenticated(user): Authenticated<User>,
    Query(filters): Query<FinanceQuery>,
    Valid(expense): Valid<NewExpense>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let description = expense.description.trim();
    if description.is_empty() {
        invalid!(description => "Masukkan keterangan pengeluaran.");
    }
    if expense.spent_on > finance::today()? {
        invalid!(spent_on => "Tanggal pengeluaran tidak boleh melewati hari ini.");
    }
    if !matches!(
        expense.category.as_str(),
        "operasional" | "perawatan" | "transportasi" | "pemasaran" | "lainnya"
    ) {
        invalid!(category => "Pilih kategori pengeluaran yang tersedia.");
    }
    if laravel::str::Uuid::parse_str(&expense.request_id).is_err() {
        invalid!(request_id => "Buka ulang formulir pengeluaran.");
    }
    db::transaction(async |_| {
        let result = db::query!(
            "INSERT INTO rental_expenses (request_id, branch_id, recorded_by, spent_on, category, description, amount)
             VALUES ({expense.request_id}, {expense.branch_id}, {user.id}, {expense.spent_on},
                     {expense.category}, {description}, {expense.amount})
             ON CONFLICT (recorded_by, request_id) DO NOTHING"
        )
        .insert()
        .await?;
        if result.rows_affected() > 0 {
            RentalActivity::record(user.id, None, "Pengeluaran dicatat").await?;
        }
        Ok(())
    })
    .await?;
    inertia::flash("finance_notice", "Pengeluaran tercatat.")?;
    Ok(filters.redirect())
}

pub async fn update(
    Authenticated(user): Authenticated<User>,
    Params(id): Params<u64>,
    Query(filters): Query<FinanceQuery>,
    Valid(input): Valid<VoidExpense>,
) -> laravel::Result<Redirect> {
    finance::authorize(&user)?;
    let reason = input.reason.trim();
    if reason.is_empty() {
        invalid!(reason => "Masukkan alasan pembatalan pengeluaran.");
    }
    db::transaction(async |_| {
        let mut expense = RentalExpense::query()
            .filter(RentalExpense::id.eq(id))
            .lock_for_update()
            .first()
            .await?
            .or_abort(404)?;
        if expense.voided_at.is_some() {
            return Ok(());
        }
        update!(expense {
            voided_at: Some(laravel::now().timestamp()),
            voided_by: Some(user.id),
            void_reason: Some(reason),
        })
        .await?;
        RentalActivity::record(user.id, None, &format!("Pengeluaran EXP-{id} dibatalkan")).await
    })
    .await?;
    inertia::flash("finance_notice", "Pengeluaran dibatalkan dan tersimpan di riwayat.")?;
    Ok(filters.redirect())
}
