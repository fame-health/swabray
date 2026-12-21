import { Head, Link, router, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { formatTime, money } from '../booking/catalog';
import type { Branch, Role } from '../booking/database';
import { field, Icon, primary, secondary, type IconName } from '../booking/ui';
import {
    ExpenseDialog,
    expenseCategories,
    methodLabel,
    ReviewPaymentDialog,
    VoidExpenseDialog,
    type OpenPayment,
} from '../finance/FinanceForms';
import { dashboardNavigation, DashboardLayout, roleLabels } from '../layouts/DashboardLayout';

const financePath = '/admin/finance';
const panel = 'min-w-0 rounded-2xl border border-line bg-panel';
const stages = {
    waiting: 'Menunggu bayar',
    review: 'Perlu verifikasi',
    revision: 'Perlu revisi',
    cash: 'Tunai di cabang',
    late_fee: 'Denda keterlambatan',
};
const entryKinds = { all: 'Semua', payment: 'Pembayaran', expense: 'Pengeluaran' };
const dateLabel = new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
});
const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric', timeZone: 'UTC' });

interface Filters {
    from: string;
    to: string;
    branch: number | null;
    stage: 'all' | keyof typeof stages;
    kind: keyof typeof entryKinds;
    queue_page: number;
    entry_page: number;
}

interface PeriodTotals {
    period: string;
    gross: number;
    income: number;
    discounts: number;
    expenses: number;
    paid: number;
    late_fees: number;
}

interface Entry {
    kind: 'payment' | 'expense';
    id: number;
    branch: string;
    entry_date: string;
    label: string;
    party: string | null;
    category: string;
    reference: string | null;
    gross: number;
    discount: number;
    amount: number;
    recorded_by: string;
    void_reason: string | null;
    voided_by: string | null;
    payment_stage: 'full' | 'deposit' | 'balance' | 'late_fee' | 'extension' | null;
}

interface Props {
    account: { name: string; role: Role };
    filters: Filters;
    today: string;
    trend: PeriodTotals[];
    queue: Record<keyof typeof stages | 'outstanding', number>;
    payments: OpenPayment[];
    entries: Entry[];
    branches: Branch[];
    morePayments: boolean;
    moreEntries: boolean;
    qrisIssues?: { booking_id: number; order_id: string; branch: string; amount: number; review_reason: string }[];
}

function dateText(value: string) {
    const monthly = value.length === 7;
    return (monthly ? monthLabel : dateLabel).format(new Date(`${value}${monthly ? '-01' : ''}T00:00:00Z`));
}

function filterQuery(filters: Filters) {
    const params = new URLSearchParams({ from: filters.from, to: filters.to });
    if (filters.branch !== null) params.set('branch', String(filters.branch));
    if (filters.stage !== 'all') params.set('stage', filters.stage);
    if (filters.kind !== 'all') params.set('kind', filters.kind);
    if (filters.queue_page > 1) params.set('queue_page', String(filters.queue_page));
    if (filters.entry_page > 1) params.set('entry_page', String(filters.entry_page));
    return '?' + params.toString();
}

export default function Finance({
    account,
    filters,
    today,
    trend,
    queue,
    payments,
    entries,
    branches,
    morePayments,
    moreEntries,
    qrisIssues = [],
}: Props) {
    const notice = usePage().flash.finance_notice;
    const [addingExpense, setAddingExpense] = useState(false);
    const [paymentId, setPaymentId] = useState<number | null>(null);
    const [expenseId, setExpenseId] = useState<number | null>(null);
    const selectedPayment = payments.find(({ id }) => id === paymentId);
    const totals = trend.reduce(
        (sum, row) => ({
            gross: sum.gross + row.gross,
            income: sum.income + row.income,
            expenses: sum.expenses + row.expenses,
            discounts: sum.discounts + row.discounts,
            paid: sum.paid + row.paid,
            lateFees: sum.lateFees + row.late_fees,
        }),
        { gross: 0, income: 0, expenses: 0, discounts: 0, paid: 0, lateFees: 0 },
    );
    const balance = totals.income - totals.expenses;
    const cards: { title: string; amount: number; detail: string; icon: IconName; tone: string }[] = [
        {
            title: 'Omzet terverifikasi',
            amount: totals.income,
            detail: `${totals.paid} pembayaran berhasil diverifikasi`,
            icon: 'card',
            tone: 'bg-lime/10 text-lime',
        },
        {
            title: 'Pengeluaran',
            amount: totals.expenses,
            detail: 'Pengeluaran tercatat dalam periode',
            icon: 'down',
            tone: 'bg-amber-400/10 text-amber-300',
        },
        {
            title: 'Selisih kas',
            amount: balance,
            detail: 'Omzet dikurangi pengeluaran',
            icon: 'grid',
            tone: balance < 0 ? 'bg-red-400/10 text-red-300' : 'bg-sky-400/10 text-sky-300',
        },
        {
            title: 'Tagihan aktif',
            amount: queue.outstanding,
            detail: 'Saldo booking aktif saat ini',
            icon: 'ticket',
            tone: 'bg-white/8 text-white',
        },
    ];
    const endpoint = (path: string) => financePath + path + filterQuery(filters);

    function show(next: Partial<Filters>) {
        router.get(
            financePath + filterQuery({ ...filters, ...next }),
            {},
            { preserveScroll: true, preserveState: true },
        );
    }

    return (
        <>
            <Head title="Finance | SewaBray" />
            <DashboardLayout
                accountName={account.name}
                roleLabel={roleLabels[account.role]}
                section="Finance"
                navigation={dashboardNavigation(account.role)}
                onNavigate={(name) => {
                    if (name !== 'Finance') router.visit('/dashboard?section=' + encodeURIComponent(name));
                }}
                title="Finance"
                description="Pantau omzet sewa, verifikasi pembayaran, dan catat pengeluaran cabang."
                action={
                    <button className={primary} type="button" onClick={() => setAddingExpense(true)}>
                        Catat pengeluaran <Icon name="upRight" className="size-4" />
                    </button>
                }
            >
                {typeof notice === 'string' && (
                    <div
                        role="status"
                        className="fixed inset-x-4 bottom-20 z-40 flex items-center gap-2 rounded-xl border border-lime/30 bg-panel p-3 text-sm font-semibold text-lime shadow-xl sm:left-auto sm:max-w-lg lg:bottom-5 lg:right-5"
                    >
                        <Icon name="check" className="size-4 shrink-0" /> {notice}
                    </div>
                )}
                <PeriodFilter
                    key={`${filters.from}/${filters.to}/${filters.branch}`}
                    filters={filters}
                    today={today}
                    branches={branches}
                    apply={(period) => show({ ...period, queue_page: 1, entry_page: 1 })}
                />

                <section aria-label="Ringkasan keuangan" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    {cards.map(({ title, amount, detail, icon, tone }) => (
                        <article key={title} className={`${panel} p-3.5 sm:p-5`}>
                            <span className={`grid size-9 place-items-center rounded-xl ${tone}`}>
                                <Icon name={icon} className="size-4" />
                            </span>
                            <h2 className="mt-3 text-sm font-semibold text-muted">{title}</h2>
                            <p className="mt-1 text-lg font-bold tracking-tight wrap-break-word sm:text-2xl">
                                {money.format(amount)}
                            </p>
                            <p className="mt-2 text-xs leading-relaxed text-muted">{detail}</p>
                        </article>
                    ))}
                </section>

                <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
                    <CashTrend trend={trend} />
                    <section className={`${panel} p-4 sm:p-5`} aria-labelledby="revenue-details">
                        <h2 id="revenue-details" className="text-lg font-bold">
                            Rincian omzet
                        </h2>
                        <p className="mt-1 text-sm text-muted">
                            {dateText(filters.from)} – {dateText(filters.to)}
                        </p>
                        <dl className="mt-4 divide-y divide-line text-sm">
                            <div className="flex justify-between gap-3 py-3">
                                <dt className="text-muted">Nilai pembayaran sebelum potongan</dt>
                                <dd className="text-right font-semibold">{money.format(totals.gross)}</dd>
                            </div>
                            <div className="flex justify-between gap-3 py-3">
                                <dt className="text-muted">Diskon voucher</dt>
                                <dd className="text-right font-semibold">{money.format(totals.discounts)}</dd>
                            </div>
                            <div className="flex justify-between gap-3 py-3">
                                <dt className="text-muted">Denda diterima</dt>
                                <dd className="text-right font-semibold">{money.format(totals.lateFees)}</dd>
                            </div>
                            <div className="flex justify-between gap-3 pt-3">
                                <dt className="font-bold">Total terverifikasi</dt>
                                <dd className="text-right font-bold text-lime">{money.format(totals.income)}</dd>
                            </div>
                        </dl>
                    </section>
                </div>

                <section className={`${panel} p-4 sm:p-5`} aria-labelledby="payment-workflow">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h2 id="payment-workflow" className="text-lg font-bold">
                                Workflow pembayaran
                            </h2>
                            <p className="mt-1 text-sm text-muted">Tagihan aktif saat ini untuk cabang yang dipilih.</p>
                        </div>
                        <button
                            type="button"
                            className={secondary}
                            aria-pressed={filters.stage === 'all'}
                            onClick={() => show({ stage: 'all', queue_page: 1 })}
                        >
                            Semua tagihan
                        </button>
                    </div>
                    <div
                        role="group"
                        aria-label="Tahap pembayaran"
                        className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5"
                    >
                        {(Object.keys(stages) as (keyof typeof stages)[]).map((stage) => (
                            <button
                                key={stage}
                                type="button"
                                aria-pressed={filters.stage === stage}
                                onClick={() => show({ stage, queue_page: 1 })}
                                className={`flex items-center justify-between gap-2 rounded-xl border p-3 text-left text-sm font-semibold ${filters.stage === stage ? 'border-lime/45 bg-lime/10 text-lime' : 'border-line bg-night hover:border-muted'}`}
                            >
                                <span>{stages[stage]}</span>
                                <strong className="min-w-7 rounded-md bg-white/8 px-1.5 py-1 text-center">
                                    {queue[stage]}
                                </strong>
                            </button>
                        ))}
                    </div>
                    {payments.length ? (
                        <ul className="mt-4 divide-y divide-line border-t border-line">
                            {payments.map((payment) => {
                                const { stage } = payment;
                                return (
                                    <li
                                        key={payment.id}
                                        className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]"
                                    >
                                        <div className="min-w-0">
                                            <p className="text-xs font-semibold text-lime">SB-{payment.id}</p>
                                            <p className="font-bold wrap-break-word">{payment.product}</p>
                                            <p className="text-sm text-muted wrap-break-word">
                                                {payment.customer} · {payment.branch}
                                            </p>
                                        </div>
                                        <div>
                                            <p className="text-right text-sm font-bold md:text-left">
                                                {money.format(payment.amount)}
                                            </p>
                                            <p className="mt-1 hidden text-xs text-muted md:block">
                                                {stage === 'late_fee'
                                                    ? 'Dicatat '
                                                    : stage === 'cash'
                                                      ? 'Jadwal '
                                                      : 'Hingga '}
                                                {formatTime(payment.payment_due_at)}
                                            </p>
                                        </div>
                                        <span
                                            className={`justify-self-start rounded-full px-2.5 py-1 text-xs font-semibold ${stage === 'review' ? 'bg-lime/10 text-lime' : 'bg-amber-400/10 text-amber-200'}`}
                                        >
                                            {stages[stage]}
                                        </span>
                                        {stage === 'late_fee' ? (
                                            <Link
                                                className={secondary}
                                                href={`/dashboard?section=Booking&booking=${payment.id}`}
                                            >
                                                Buka booking <Icon name="arrow" className="size-4" />
                                            </Link>
                                        ) : (
                                            <button
                                                type="button"
                                                className={secondary}
                                                onClick={() => setPaymentId(payment.id)}
                                            >
                                                {stage === 'review'
                                                    ? 'Tinjau'
                                                    : stage === 'cash'
                                                      ? 'Terima tunai'
                                                      : 'Detail'}{' '}
                                                <Icon name="arrow" className="size-4" />
                                            </button>
                                        )}
                                    </li>
                                );
                            })}
                        </ul>
                    ) : (
                        <p className="mt-4 rounded-xl border border-dashed border-line bg-night/60 p-5 text-sm text-muted">
                            Belum ada tagihan pada tahap ini.
                        </p>
                    )}
                    <Pagination
                        page={filters.queue_page}
                        more={morePayments}
                        go={(queue_page) => show({ queue_page })}
                        label="Halaman tagihan"
                    />
                </section>

                {qrisIssues.length > 0 && (
                    <section className={`${panel} p-4 sm:p-5`} aria-labelledby="qris-issues">
                        <h2 id="qris-issues" className="text-lg font-bold">
                            QRIS perlu diperiksa
                        </h2>
                        <p className="mt-1 text-sm text-muted">
                            Cocokkan ID order dan status pembayaran di Midtrans Sandbox.
                        </p>
                        <ul className="mt-3 divide-y divide-line">
                            {qrisIssues.map((issue) => (
                                <li key={issue.order_id} className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                                    <div className="min-w-0">
                                        <p className="font-semibold">
                                            SB-{issue.booking_id} · {issue.branch}
                                        </p>
                                        <p className="mt-1 font-mono text-xs wrap-break-word text-muted">
                                            {issue.order_id}
                                        </p>
                                        <p className="mt-1 text-sm text-amber-200">{issue.review_reason}</p>
                                    </div>
                                    <strong className="text-sm">{money.format(issue.amount)}</strong>
                                </li>
                            ))}
                        </ul>
                    </section>
                )}

                <section className={`${panel} p-4 sm:p-5`} aria-labelledby="cash-ledger">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                        <div>
                            <h2 id="cash-ledger" className="text-lg font-bold">
                                Riwayat transaksi
                            </h2>
                            <p className="mt-1 text-sm text-muted">
                                Pembayaran terverifikasi dan catatan pengeluaran untuk periode terpilih.
                            </p>
                        </div>
                        <a href={endpoint('/export')} className={secondary}>
                            Unduh CSV <Icon name="down" className="size-4" />
                        </a>
                    </div>
                    <div role="group" aria-label="Jenis transaksi" className="mt-4 flex flex-wrap gap-2">
                        {(Object.keys(entryKinds) as (keyof typeof entryKinds)[]).map((kind) => (
                            <button
                                key={kind}
                                type="button"
                                aria-pressed={filters.kind === kind}
                                className={`min-h-10 rounded-lg border px-3 text-sm font-semibold ${filters.kind === kind ? 'border-lime/40 bg-lime/10 text-lime' : 'border-line text-muted hover:text-white'}`}
                                onClick={() => show({ kind, entry_page: 1 })}
                            >
                                {entryKinds[kind]}
                            </button>
                        ))}
                    </div>
                    {entries.length ? (
                        <ul className="mt-4 divide-y divide-line border-t border-line">
                            {entries.map((entry) => (
                                <LedgerRow
                                    key={`${entry.kind}-${entry.id}-${entry.category}-${entry.payment_stage ?? ''}-${entry.reference ?? ''}`}
                                    entry={entry}
                                    onVoid={() => setExpenseId(entry.id)}
                                />
                            ))}
                        </ul>
                    ) : (
                        <p className="mt-4 rounded-xl border border-dashed border-line bg-night/60 p-5 text-sm text-muted">
                            Belum ada transaksi untuk periode dan cabang ini.
                        </p>
                    )}
                    <Pagination
                        page={filters.entry_page}
                        more={moreEntries}
                        go={(entry_page) => show({ entry_page })}
                        label="Halaman riwayat transaksi"
                    />
                </section>

                {selectedPayment && (
                    <ReviewPaymentDialog
                        key={selectedPayment.id}
                        payment={selectedPayment}
                        endpoint={endpoint(`/payments/${selectedPayment.id}`)}
                        cashEndpoint={`/bookings/${selectedPayment.id}/cash` + filterQuery(filters)}
                        close={() => setPaymentId(null)}
                    />
                )}
                {addingExpense && (
                    <ExpenseDialog
                        endpoint={endpoint('/expenses')}
                        branches={branches}
                        branch={filters.branch}
                        date={filters.to}
                        today={today}
                        close={() => setAddingExpense(false)}
                    />
                )}
                {expenseId !== null && (
                    <VoidExpenseDialog
                        id={expenseId}
                        endpoint={endpoint(`/expenses/${expenseId}`)}
                        close={() => setExpenseId(null)}
                    />
                )}
            </DashboardLayout>
        </>
    );
}

function PeriodFilter({
    filters,
    today,
    branches,
    apply,
}: {
    filters: Filters;
    today: string;
    branches: Branch[];
    apply: (period: Pick<Filters, 'from' | 'to' | 'branch'>) => void;
}) {
    const [from, setFrom] = useState(filters.from);
    const [to, setTo] = useState(filters.to);
    const [branch, setBranch] = useState(String(filters.branch ?? ''));
    return (
        <form
            aria-label="Filter laporan"
            className={`${panel} grid gap-3 p-4 sm:grid-cols-2 sm:p-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)_auto] xl:items-end`}
            onSubmit={(event) => {
                event.preventDefault();
                apply({ from, to, branch: branch ? Number(branch) : null });
            }}
        >
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                Dari tanggal
                <input
                    className={field}
                    type="date"
                    required
                    max={to || today}
                    value={from}
                    onChange={(event) => setFrom(event.target.value)}
                />
            </label>
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                Sampai tanggal
                <input
                    className={field}
                    type="date"
                    required
                    min={from}
                    max={today}
                    value={to}
                    onChange={(event) => setTo(event.target.value)}
                />
            </label>
            <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                Cabang
                <select className={field} value={branch} onChange={(event) => setBranch(event.target.value)}>
                    <option value="">Semua cabang</option>
                    {branches.map(({ id, name }) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            <button type="submit" className={secondary}>
                Terapkan filter <Icon name="arrow" className="size-4" />
            </button>
        </form>
    );
}

function CashTrend({ trend }: { trend: PeriodTotals[] }) {
    const points = trend.filter(({ income, expenses }) => income > 0 || expenses > 0);
    const peak = Math.max(1, ...points.flatMap(({ income, expenses }) => [income, expenses]));
    return (
        <section className={`${panel} p-4 sm:p-5`} aria-labelledby="cash-trend">
            <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 id="cash-trend" className="text-lg font-bold">
                    Arus kas
                </h2>
                <div className="flex flex-wrap gap-3 text-xs font-semibold text-muted">
                    <span className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-lime" /> Masuk
                    </span>
                    <span className="flex items-center gap-1.5">
                        <span className="size-2 rounded-full bg-amber-400" /> Keluar
                    </span>
                </div>
            </div>
            {points.length ? (
                <div className="mt-4 overflow-x-auto">
                    <ul className="flex min-w-full gap-3">
                        {points.map(({ period, income, expenses }) => (
                            <li
                                key={period}
                                className="min-w-16 flex-1 text-center text-xs text-muted"
                                title={`${dateText(period)} · Masuk ${money.format(income)} · Keluar ${money.format(expenses)}`}
                            >
                                <div className="mx-auto flex h-24 w-full max-w-24 items-end justify-center gap-1 border-b border-line px-1 sm:h-28">
                                    <span
                                        className="w-3 rounded-t-sm bg-lime sm:w-5"
                                        style={{ height: `${(100 * income) / peak}%` }}
                                    />
                                    <span
                                        className="w-3 rounded-t-sm bg-amber-400 sm:w-5"
                                        style={{ height: `${(100 * expenses) / peak}%` }}
                                    />
                                </div>
                                <p className="mt-2 text-[11px] leading-tight">{dateText(period)}</p>
                                <span className="sr-only">
                                    Kas masuk {money.format(income)}, kas keluar {money.format(expenses)}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : (
                <div className="mt-4 grid min-h-28 place-items-center rounded-xl border border-dashed border-line bg-night/60 p-4 text-center text-sm text-muted">
                    Arus kas akan muncul saat pembayaran diverifikasi atau pengeluaran dicatat.
                </div>
            )}
        </section>
    );
}

function LedgerRow({ entry, onVoid }: { entry: Entry; onVoid: () => void }) {
    const payment = entry.kind === 'payment';
    const description = payment
        ? methodLabel(entry.category)
        : (expenseCategories[entry.category as keyof typeof expenseCategories] ?? entry.category);
    return (
        <li className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-2 py-3 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
            <div className="min-w-0">
                <p className="text-xs font-semibold text-lime">
                    {payment || entry.category === 'refund' ? 'SB-' : 'EXP-'}
                    {entry.id}
                </p>
                <p className="font-semibold wrap-break-word">{entry.label}</p>
                <p className="text-xs text-muted wrap-break-word">
                    {entry.branch}
                    {entry.party && ` · ${entry.party}`}
                </p>
            </div>
            <div className="col-start-2 row-start-1 text-right md:col-start-3 md:text-left">
                <p
                    className={`text-sm font-bold ${entry.void_reason ? 'text-muted line-through' : payment ? 'text-lime' : 'text-amber-200'}`}
                >
                    {money.format(payment ? entry.amount : -entry.amount)}
                </p>
                <p className="mt-1 text-xs text-muted">{dateText(entry.entry_date)}</p>
            </div>
            <div className="min-w-0 text-xs text-muted md:col-start-2 md:row-start-1">
                <p className="font-semibold text-white">{description}</p>
                {entry.payment_stage === 'deposit' && <p className="mt-1">DP QRIS</p>}
                {entry.payment_stage === 'balance' && <p className="mt-1">Pelunasan sisa tagihan</p>}
                {entry.payment_stage === 'extension' && <p className="mt-1">Perpanjangan sewa</p>}
                {entry.reference && <p className="mt-1 font-mono wrap-break-word">{entry.reference}</p>}
                <p className="mt-1 wrap-break-word">Dicatat {entry.recorded_by}</p>
                {entry.discount > 0 && <p className="mt-1">Diskon {money.format(entry.discount)}</p>}
            </div>
            {payment ? (
                <span className="justify-self-end rounded-full bg-lime/10 px-2.5 py-1 text-xs font-semibold text-lime">
                    Terverifikasi
                </span>
            ) : entry.category === 'refund' ? (
                <span className="justify-self-end text-xs font-semibold text-amber-200">Dana dikembalikan</span>
            ) : entry.void_reason ? (
                <span className="justify-self-end rounded-full bg-white/8 px-2.5 py-1 text-xs font-semibold text-muted">
                    Dibatalkan
                </span>
            ) : (
                <button
                    type="button"
                    className={secondary}
                    onClick={onVoid}
                    aria-label={`Batalkan pengeluaran EXP-${entry.id}`}
                >
                    Batalkan
                </button>
            )}
            {entry.void_reason && (
                <p className="col-span-full rounded-lg bg-white/5 p-2 text-xs text-muted wrap-break-word">
                    Dibatalkan oleh {entry.voided_by}. {entry.void_reason}
                </p>
            )}
        </li>
    );
}

function Pagination({
    page,
    more,
    go,
    label,
}: {
    page: number;
    more: boolean;
    go: (page: number) => void;
    label: string;
}) {
    if (page <= 1 && !more) return null;
    return (
        <nav
            aria-label={label}
            className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3"
        >
            <span className="mr-1 text-xs text-muted">Halaman {page}</span>
            {page > 1 && (
                <button type="button" className={secondary} onClick={() => go(page - 1)}>
                    Sebelumnya
                </button>
            )}
            {more && (
                <button type="button" className={secondary} onClick={() => go(page + 1)}>
                    Berikutnya
                </button>
            )}
        </nav>
    );
}
