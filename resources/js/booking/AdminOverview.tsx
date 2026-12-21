import { Link } from '@inertiajs/react';
import { useState } from 'react';
import { money } from './catalog';
import type { Metrics } from './database';
import { Icon, type IconName } from './ui';

export interface OverviewDay {
    date: string;
    income: number;
    bookings: number;
    pending: number;
    active: number;
    completed: number;
}

const count = new Intl.NumberFormat('id-ID');
const compact = new Intl.NumberFormat('id-ID', { notation: 'compact', maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', timeZone: 'Asia/Jakarta' });
const fullDate = new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone: 'Asia/Jakarta' });
const ranges = [7, 14, 30] as const;
const panel = 'min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5';
const segment = 'min-h-10 rounded-lg px-3 text-xs font-bold whitespace-nowrap transition';

function dateValue(date: string) {
    return new Date(`${date}T00:00:00+07:00`);
}

function segmentStyle(active: boolean) {
    return segment + (active ? ' bg-line text-white' : ' text-muted hover:text-white');
}

export function AdminOverview({ metrics, overview }: { metrics: Metrics; overview: OverviewDay[] }) {
    const [range, setRange] = useState<(typeof ranges)[number]>(7);
    const days = overview.slice(-range);
    const totals = days.reduce(
        (sum, day) => ({
            income: sum.income + day.income,
            bookings: sum.bookings + day.bookings,
            pending: sum.pending + day.pending,
            active: sum.active + day.active,
            completed: sum.completed + day.completed,
        }),
        { income: 0, bookings: 0, pending: 0, active: 0, completed: 0 },
    );
    const latest = days.at(-1);
    const cards: { label: string; value: string; detail: string; icon: IconName; tone: string }[] = [
        {
            label: 'Penerimaan',
            value: money.format(totals.income),
            detail: 'Pembayaran tercatat',
            icon: 'card',
            tone: 'bg-lime/12 text-lime',
        },
        {
            label: 'Booking baru',
            value: count.format(totals.bookings),
            detail: `${range} hari terakhir`,
            icon: 'ticket',
            tone: 'bg-sky-400/12 text-sky-300',
        },
        {
            label: 'Booking aktif',
            value: count.format(metrics.active),
            detail: 'Semua periode',
            icon: 'calendar',
            tone: 'bg-violet-400/12 text-violet-300',
        },
        {
            label: 'Perlu pembayaran',
            value: count.format(metrics.awaiting_payment),
            detail: 'Semua periode',
            icon: 'clock',
            tone: 'bg-amber-400/12 text-amber-300',
        },
    ];

    if (!latest) return null;

    return (
        <section aria-label="Ringkasan operasional" className="grid min-w-0 gap-4 sm:gap-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-semibold text-muted">
                    <Icon name="calendar" className="size-4 text-lime" />
                    <span>{fullDate.formatRange(dateValue(days[0].date), dateValue(latest.date))} WIB</span>
                </div>
                <div
                    role="group"
                    aria-label="Periode ringkasan"
                    className="inline-flex gap-1 rounded-xl border border-line bg-panel p-1"
                >
                    {ranges.map((option) => (
                        <button
                            type="button"
                            key={option}
                            aria-pressed={range === option}
                            className={segmentStyle(range === option)}
                            onClick={() => setRange(option)}
                        >
                            {option} hari
                        </button>
                    ))}
                </div>
            </div>

            <div className="grid min-w-0 grid-cols-2 gap-3 xl:grid-cols-4">
                {cards.map(({ label, value, detail, icon, tone }, index) => (
                    <article
                        key={label}
                        className={
                            'grid min-w-0 content-start gap-3 rounded-2xl border p-3.5 sm:p-4 ' +
                            (index === 0
                                ? 'border-lime/25 bg-linear-to-br from-[#272f18] to-panel'
                                : 'border-line bg-panel')
                        }
                    >
                        <div className="flex min-h-9 items-center gap-2.5">
                            <span className={'grid size-8 shrink-0 place-items-center rounded-lg sm:size-9 ' + tone}>
                                <Icon name={icon} className="size-4" />
                            </span>
                            <h2 className="text-xs leading-tight font-semibold text-muted sm:text-sm">{label}</h2>
                        </div>
                        <div>
                            <p className="wrap-break-word text-[clamp(1.125rem,3.75vw,1.65rem)] leading-tight font-bold tracking-tight tabular-nums">
                                {value}
                            </p>
                            <p className="mt-1 text-xs text-muted">{detail}</p>
                        </div>
                    </article>
                ))}
            </div>

            <div className="grid min-w-0 gap-4 sm:gap-5 xl:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
                <ActivityChart days={days} income={totals.income} bookings={totals.bookings} />
                <StatusChart totals={totals} />
            </div>
        </section>
    );
}

function ActivityChart({ days, income, bookings }: { days: OverviewDay[]; income: number; bookings: number }) {
    const [series, setSeries] = useState<'income' | 'bookings'>('income');
    const [selected, setSelected] = useState<string | null>(null);
    const incomeSelected = series === 'income';
    const peak = Math.max(1, ...days.map((day) => day[series]));
    const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak / 3)));
    const step = ([1, 2, 5, 10].find((factor) => factor * magnitude >= peak / 3) ?? 10) * magnitude;
    const format = (value: number) => (incomeSelected ? money.format(value) : count.format(value));
    const current = days.find(({ date }) => date === selected) ?? days[days.length - 1];
    const axisDays = [days[0], days[Math.floor(days.length / 2)], days[days.length - 1]];
    const total = incomeSelected ? income : bookings;

    return (
        <section aria-labelledby="rental-trend" className={panel + ' grid content-start gap-4'}>
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 id="rental-trend" className="text-lg font-bold tracking-tight">
                        Tren penyewaan
                    </h2>
                    <p className="mt-1 text-xs text-muted">
                        {incomeSelected ? 'Berdasarkan tanggal pembayaran' : 'Berdasarkan tanggal pembuatan booking'}
                    </p>
                </div>
                <div
                    role="group"
                    aria-label="Metrik grafik"
                    className="flex gap-1 rounded-xl border border-line bg-night p-1"
                >
                    <button
                        type="button"
                        className={segmentStyle(incomeSelected)}
                        aria-pressed={incomeSelected}
                        onClick={() => setSeries('income')}
                    >
                        Penerimaan
                    </button>
                    <button
                        type="button"
                        className={segmentStyle(!incomeSelected)}
                        aria-pressed={!incomeSelected}
                        onClick={() => setSeries('bookings')}
                    >
                        Booking
                    </button>
                </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
                <strong className="text-2xl font-bold tracking-tight tabular-nums sm:text-3xl">{format(total)}</strong>
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted" aria-live="polite">
                    <span>{shortDate.format(dateValue(current.date))}</span>
                    <strong className={incomeSelected ? 'text-lime' : 'text-sky-300'}>{format(current[series])}</strong>
                </p>
            </div>

            <figure
                aria-label={incomeSelected ? 'Grafik penerimaan harian' : 'Grafik booking harian'}
                className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-stretch gap-x-2 sm:gap-x-3"
            >
                <div
                    aria-hidden="true"
                    className="flex flex-col justify-between text-right text-[10px] leading-none text-muted sm:text-xs"
                >
                    {[3, 2, 1, 0].map((tick) => (
                        <span key={tick}>{compact.format(tick * step)}</span>
                    ))}
                </div>
                <div className="relative h-36 min-w-0 sm:h-44">
                    <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 flex flex-col justify-between"
                    >
                        {[3, 2, 1, 0].map((tick) => (
                            <span key={tick} className="w-full border-b border-line" />
                        ))}
                    </div>
                    {total === 0 && (
                        <p className="pointer-events-none absolute inset-x-0 top-1/2 z-10 -translate-y-1/2 text-center text-xs text-muted">
                            {incomeSelected
                                ? 'Belum ada penerimaan pada periode ini.'
                                : 'Belum ada booking pada periode ini.'}
                        </p>
                    )}
                    <div
                        className="absolute inset-0 grid items-stretch"
                        style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
                    >
                        {days.map((day) => {
                            const label = `${fullDate.format(dateValue(day.date))}, ${format(day[series])}`;
                            const currentDay = current.date === day.date;
                            const tone = incomeSelected ? 'bg-lime' : 'bg-sky-300';
                            return (
                                <button
                                    type="button"
                                    key={day.date}
                                    title={label}
                                    aria-label={label}
                                    aria-pressed={currentDay}
                                    onClick={() => setSelected(day.date)}
                                    className="group flex min-w-0 items-end justify-center rounded-t-md focus-visible:-outline-offset-2"
                                >
                                    <span
                                        aria-hidden="true"
                                        className={`w-3/5 min-w-0.5 max-w-10 rounded-t-md ${tone} ${currentDay ? 'opacity-100' : 'opacity-45 group-hover:opacity-90'}`}
                                        style={{ height: day[series] ? `${(day[series] / (step * 3)) * 100}%` : '2px' }}
                                    />
                                </button>
                            );
                        })}
                    </div>
                </div>
                <figcaption
                    className="col-start-2 mt-2 flex justify-between text-[10px] text-muted sm:text-xs"
                    aria-hidden="true"
                >
                    {axisDays.map(({ date }) => (
                        <time key={date} dateTime={date}>
                            {shortDate.format(dateValue(date))}
                        </time>
                    ))}
                </figcaption>
            </figure>
            <Link
                className="inline-flex min-h-9 w-fit items-center gap-1.5 text-sm font-bold text-lime hover:underline"
                href="/admin/finance"
            >
                Laporan keuangan <Icon name="arrow" className="size-4" />
            </Link>
        </section>
    );
}

function StatusChart({ totals }: { totals: Omit<OverviewDay, 'date'> }) {
    const statuses = [
        { label: 'Menunggu pembayaran', value: totals.pending, tone: '#fbbf24' },
        { label: 'Aktif', value: totals.active, tone: '#7dd3fc' },
        { label: 'Selesai', value: totals.completed, tone: '#d3fa55' },
        {
            label: 'Batal atau kedaluwarsa',
            value: totals.bookings - totals.pending - totals.active - totals.completed,
            tone: '#a39daf',
        },
    ];
    let offset = 0;
    const slices = statuses
        .filter(({ value }) => value > 0)
        .map(({ tone, value }) => {
            const start = offset;
            offset += (value / totals.bookings) * 100;
            return `${tone} ${start}% ${offset}%`;
        });

    return (
        <section aria-labelledby="booking-distribution" className={panel + ' grid content-start gap-4'}>
            <div>
                <h2 id="booking-distribution" className="text-lg font-bold tracking-tight">
                    Status booking
                </h2>
                <p className="mt-1 text-xs text-muted">Booking yang dibuat pada periode ini</p>
            </div>
            <div
                aria-hidden="true"
                className="mx-auto grid size-36 place-items-center rounded-full p-3 sm:size-40 sm:p-3.5"
                style={{ background: slices.length ? `conic-gradient(${slices.join(', ')})` : 'var(--color-line)' }}
            >
                <div className="grid size-full content-center rounded-full bg-panel text-center">
                    <strong className="text-3xl font-bold tracking-tight tabular-nums">
                        {compact.format(totals.bookings)}
                    </strong>
                    <span className="text-xs text-muted">Booking</span>
                </div>
            </div>
            <ul aria-label="Jumlah per status booking" className="grid gap-2.5 text-sm">
                {statuses.map(({ label, value, tone }) => (
                    <li key={label} className="flex items-center gap-2.5">
                        <span
                            aria-hidden="true"
                            className="size-2 shrink-0 rounded-full"
                            style={{ background: tone }}
                        />
                        <span className="min-w-0 flex-1 text-muted">{label}</span>
                        <strong className="tabular-nums">{count.format(value)}</strong>
                    </li>
                ))}
            </ul>
        </section>
    );
}
