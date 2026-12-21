use std::fmt::Write;

use laravel::db;
use laravel::http::Download;
use laravel::inertia::{self, Page, props};
use laravel::prelude::*;
use laravel::stream::{StreamExt, try_stream};
use laravel::time::civil::Date;
use serde::Serialize;

use crate::models::{RentalBranch, User};

const PAGE_SIZE: i64 = 20;

#[laravel::query]
pub struct FinanceQuery {
    from: Option<Date>,
    to: Option<Date>,
    branch: Option<u64>,
    stage: Option<String>,
    kind: Option<String>,
    queue_page: Option<u32>,
    entry_page: Option<u32>,
}

#[derive(Serialize)]
struct Filters {
    from: Date,
    to: Date,
    branch: Option<u64>,
    stage: &'static str,
    kind: &'static str,
    queue_page: i64,
    entry_page: i64,
}

#[derive(db::FromRow, Serialize)]
struct FinanceEntry {
    kind: String,
    id: u64,
    branch: String,
    entry_date: String,
    label: String,
    party: Option<String>,
    category: String,
    reference: Option<String>,
    gross: i64,
    discount: i64,
    amount: i64,
    recorded_by: String,
    void_reason: Option<String>,
    voided_by: Option<String>,
    payment_stage: Option<String>,
}

#[derive(db::FromRow, Serialize)]
struct PeriodTotals {
    period: String,
    gross: i64,
    income: i64,
    discounts: i64,
    expenses: i64,
    paid: i64,
    late_fees: i64,
}

#[derive(db::FromRow, Serialize)]
struct PaymentQueue {
    waiting: i64,
    review: i64,
    revision: i64,
    cash: i64,
    late_fee: i64,
    outstanding: i64,
}

#[derive(db::FromRow, Serialize)]
struct OpenPayment {
    id: u64,
    product: String,
    customer: String,
    branch: String,
    amount: i64,
    payment_due_at: i64,
    method: Option<String>,
    reference: Option<String>,
    submitted_at: Option<i64>,
    rejection_reason: Option<String>,
    stage: String,
}

#[derive(db::FromRow, Serialize)]
struct QrisIssue {
    booking_id: u64,
    order_id: String,
    branch: String,
    amount: i64,
    review_reason: String,
}

pub async fn index(
    Authenticated(user): Authenticated<User>,
    Query(query): Query<FinanceQuery>,
) -> laravel::Result<Page> {
    authorize(&user)?;
    let filters = query.resolve()?;
    let Filters {
        from,
        to,
        branch,
        stage,
        ..
    } = filters;
    let monthly = from.until(to)?.get_days() > 60;
    let now = laravel::now().timestamp().as_millisecond();
    let trend = db::query!(
        "SELECT CASE WHEN {monthly} THEN to_char(entry_date, 'YYYY-MM') ELSE entry_date::text END AS period,
                COALESCE(SUM(gross), 0)::bigint AS gross,
                COALESCE(SUM(amount) FILTER (WHERE kind = 'payment'), 0)::bigint AS income,
                COALESCE(SUM(discount), 0)::bigint AS discounts,
                COALESCE(SUM(amount) FILTER (WHERE kind = 'expense' AND void_reason IS NULL), 0)::bigint AS expenses,
                COUNT(*) FILTER (WHERE kind = 'payment') AS paid,
                COALESCE(SUM(amount) FILTER (WHERE payment_stage = 'late_fee'), 0)::bigint AS late_fees
         FROM rental_finance_ledger
         WHERE entry_date BETWEEN {from} AND {to} AND ({branch}::bigint IS NULL OR branch_id = {branch})
         GROUP BY 1 ORDER BY 1"
    )
    .select_as::<PeriodTotals>()
    .await?;
    let queue = db::query!(
        "SELECT COUNT(*) FILTER (WHERE stage = 'waiting') AS waiting,
                COUNT(*) FILTER (WHERE stage = 'review') AS review,
                COUNT(*) FILTER (WHERE stage = 'revision') AS revision,
                COUNT(*) FILTER (WHERE stage = 'cash') AS cash,
                COUNT(*) FILTER (WHERE stage = 'late_fee') AS late_fee,
                COALESCE(SUM(outstanding), 0)::bigint AS outstanding
         FROM rental_finance_payables
         WHERE (booking_status = 'confirmed' OR stage = 'late_fee' OR payment_due_at > {now})
           AND ({branch}::bigint IS NULL OR branch_id = {branch})"
    )
    .select_one_as::<PaymentQueue>()
    .await?
    .or_abort(500)?;
    let queue_offset = (filters.queue_page - 1) * PAGE_SIZE;
    let limit = PAGE_SIZE + 1;
    let mut payments = db::query!(
        "SELECT id, product, customer, branch, amount, payment_due_at, method, reference,
                submitted_at, rejection_reason, stage
         FROM rental_finance_payables
         WHERE (booking_status = 'confirmed' OR stage = 'late_fee' OR payment_due_at > {now})
           AND ({branch}::bigint IS NULL OR branch_id = {branch})
           AND ({stage} = 'all' OR stage = {stage})
         ORDER BY (stage = 'review') DESC, payment_due_at, id
         LIMIT {limit} OFFSET {queue_offset}"
    )
    .select_as::<OpenPayment>()
    .await?;
    let mut entries = ledger(&filters, Some(limit), (filters.entry_page - 1) * PAGE_SIZE)
        .select_as::<FinanceEntry>()
        .await?;
    let more_entries = entries.len() as i64 > PAGE_SIZE;
    let more_payments = payments.len() as i64 > PAGE_SIZE;
    entries.truncate(PAGE_SIZE as usize);
    payments.truncate(PAGE_SIZE as usize);
    let qris_issues = db::query!(
        "SELECT q.booking_id, q.order_id, br.name AS branch, q.amount, q.review_reason
         FROM rental_qris_orders q JOIN rental_bookings b ON b.id = q.booking_id
         JOIN rental_products r ON r.id = b.product_id JOIN rental_branches br ON br.id = r.branch_id
         WHERE q.status = 'review' AND ({branch}::bigint IS NULL OR r.branch_id = {branch})
         ORDER BY q.id DESC LIMIT 20"
    )
    .select_as::<QrisIssue>()
    .await?;
    let branches = RentalBranch::query().order_by(RentalBranch::name.asc()).get().await?;

    Ok(inertia::render(
        "Finance",
        props! {
            account => serde_json::json!({ "name": user.name, "role": user.role }),
            filters => filters,
            today => today()?,
            trend => trend,
            queue => queue,
            payments => payments,
            entries => entries,
            branches => branches,
            morePayments => more_payments,
            moreEntries => more_entries,
            qrisIssues => qris_issues,
        },
    ))
}

pub async fn export(
    Authenticated(user): Authenticated<User>,
    Query(query): Query<FinanceQuery>,
) -> laravel::Result<Download> {
    authorize(&user)?;
    let filters = query.resolve()?;
    let name = format!("sewabray-finance-{}-{}.csv", filters.from, filters.to);
    let stream = try_stream! {
        yield String::from("\u{feff}Tanggal (WIB),Jenis,Kode,Cabang,Keterangan,Pelanggan,Metode atau kategori,Tahap pembayaran,Referensi,Nilai pembayaran sebelum potongan,Diskon,Nominal transaksi,Masuk,Keluar,Dicatat oleh,Status,Alasan pembatalan,Dibatalkan oleh\r\n");
        let mut rows = ledger(&filters, None, 0).cursor_as::<FinanceEntry>();
        while let Some(row) = rows.next().await {
            yield csv_row(row?);
        }
    };
    Ok(Download::try_stream::<_, _, laravel::Error>(name, stream))
}

pub(super) fn authorize(user: &User) -> laravel::Result<()> {
    if !user.manages_rentals() {
        return Err(laravel::abort(403));
    }
    Ok(())
}

pub(super) fn today() -> laravel::Result<Date> {
    Ok(laravel::now().in_tz("Asia/Jakarta")?.date())
}

impl FinanceQuery {
    fn resolve(&self) -> laravel::Result<Filters> {
        let today = today()?;
        let to = self.to.unwrap_or(today);
        let from = self.from.unwrap_or(Date::new(to.year(), to.month(), 1)?);
        if from > to || to > today {
            return Err(laravel::abort(422));
        }
        Ok(Filters {
            from,
            to,
            branch: self.branch,
            stage: match self.stage.as_deref() {
                Some("waiting") => "waiting",
                Some("review") => "review",
                Some("revision") => "revision",
                Some("cash") => "cash",
                Some("late_fee") => "late_fee",
                _ => "all",
            },
            kind: match self.kind.as_deref() {
                Some("payment") => "payment",
                Some("expense") => "expense",
                _ => "all",
            },
            queue_page: i64::from(self.queue_page.unwrap_or(1).max(1)),
            entry_page: i64::from(self.entry_page.unwrap_or(1).max(1)),
        })
    }

    pub(super) fn redirect(&self) -> Redirect {
        let Ok(filters) = self.resolve() else {
            return Redirect::to("/admin/finance");
        };
        let Filters {
            from,
            to,
            branch,
            stage,
            kind,
            ..
        } = filters;
        let mut path = format!("/admin/finance?from={from}&to={to}&stage={stage}&kind={kind}");
        if let Some(branch) = branch {
            let _ = write!(path, "&branch={branch}");
        }
        Redirect::to(path)
    }
}

fn ledger(filters: &Filters, limit: Option<i64>, offset: i64) -> db::Query<'static> {
    let Filters {
        from, to, branch, kind, ..
    } = *filters;
    db::query!(
        "SELECT e.kind, e.id, e.branch, e.entry_date::text AS entry_date, e.label, e.party, e.category,
                e.reference, e.gross, e.discount, e.amount, e.recorded_by, e.void_reason, e.voided_by,
                CASE WHEN e.payment_stage = 'deposit' AND e.amount = b.amount THEN 'full'
                     ELSE e.payment_stage END AS payment_stage
         FROM rental_finance_ledger e
         LEFT JOIN rental_bookings b ON e.payment_stage = 'deposit' AND b.id = e.id
         WHERE e.entry_date BETWEEN {from} AND {to} AND ({kind} = 'all' OR e.kind = {kind})
           AND ({branch}::bigint IS NULL OR e.branch_id = {branch})
         ORDER BY e.occurred_at DESC, e.kind, e.id DESC, payment_stage LIMIT {limit} OFFSET {offset}"
    )
}

fn csv_row(row: FinanceEntry) -> String {
    let payment = row.kind == "payment";
    let voided = row.void_reason.is_some();
    let code = format!("{}-{}", if payment { "SB" } else { "EXP" }, row.id);
    let cells = [
        row.entry_date,
        if payment { "Pembayaran" } else { "Pengeluaran" }.to_owned(),
        code,
        row.branch,
        row.label,
        row.party.unwrap_or_default(),
        row.category,
        match row.payment_stage.as_deref() {
            Some("deposit") => "DP QRIS",
            Some("balance") => "Pelunasan tunai",
            Some("full") => "Pembayaran penuh",
            Some("late_fee") => "Pembayaran denda",
            Some("extension") => "Perpanjangan",
            _ => "",
        }
        .to_owned(),
        row.reference.unwrap_or_default(),
        row.gross.to_string(),
        row.discount.to_string(),
        row.amount.to_string(),
        (if payment { row.amount } else { 0 }).to_string(),
        (if !payment && !voided { row.amount } else { 0 }).to_string(),
        row.recorded_by,
        if voided {
            "Dibatalkan"
        } else if payment {
            "Terverifikasi"
        } else {
            "Tercatat"
        }
        .to_owned(),
        row.void_reason.unwrap_or_default(),
        row.voided_by.unwrap_or_default(),
    ];
    cells.iter().map(|cell| csv_cell(cell)).collect::<Vec<_>>().join(",") + "\r\n"
}

fn csv_cell(value: &str) -> String {
    let prefix = if value.starts_with(['\t', '\r', '\n']) || value.trim_start().starts_with(['=', '+', '-', '@']) {
        "'"
    } else {
        ""
    };
    format!("\"{prefix}{}\"", value.replace('"', "\"\""))
}
