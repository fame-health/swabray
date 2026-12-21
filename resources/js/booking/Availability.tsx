import { router } from '@inertiajs/react';
import { useState, useEffect } from 'react';
import type { useBookingDraft } from './BookingForm';
import type { InventoryProduct } from './database';
import { money, formatTime, startTime, today } from './catalog';
import { Icon, field, secondary } from './ui';

type Draft = ReturnType<typeof useBookingDraft>['form'];
interface Quote {
    start: number;
    end: number;
    slots: { kind: 'day' | 'hour' | 'selected'; index: number; available: number }[];
    options: {
        price: number;
        points: number;
        extras: { id: number; name: string; price: number; available: number }[];
        bundles: { id: number; name: string; extra_id: number; percent: number }[];
        zones: { id: number; name: string; km: number; per_km: number }[];
    };
}
const dayMs = 86400000;
export const lastDay = () => new Date(Date.parse(today()) + 366 * dayMs).toISOString().slice(0, 10);
const monthTitle = new Intl.DateTimeFormat('id-ID', { timeZone: 'UTC', month: 'long', year: 'numeric' });

export function useAvailability(form: Draft, product?: InventoryProduct) {
    const { date, time, duration, extras, start_now: now } = form.data;
    const [attempt, retry] = useState(0);
    const [state, setState] = useState<{ key: string; quote?: Quote }>();
    const [hour, minute] = time.split(':').map(Number);
    const valid =
        product &&
        product.active &&
        time &&
        date >= today() &&
        date <= lastDay() &&
        Number.isInteger(+duration) &&
        +duration > 0 &&
        +duration <= (product.unit === 'jam' ? 24 : 30);
    const key = valid
        ? new URLSearchParams({
              product: product.slug,
              date: now ? today() : date,
              minute: String(hour * 60 + minute),
              duration,
              extras: extras.join(','),
              immediate: String(now),
          }).toString()
        : '';
    useEffect(() => {
        if (!key) return;
        const controller = new AbortController();
        let disposed = false;
        const timer = window.setTimeout(() => {
            void fetch('/catalog/availability?' + key, {
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: controller.signal,
            })
                .then(async (r) => {
                    if (!r.ok) throw Error();
                    const quote = (await r.json()) as Quote;
                    if (!disposed) setState({ key, quote });
                })
                .catch(() => {
                    if (!disposed) setState({ key });
                });
        }, 210);
        const timeout = window.setTimeout(() => controller.abort(), 10000);
        const refresh = window.setInterval(() => {
            if (!document.hidden) retry((n) => n + 1);
        }, 60000);
        return () => {
            disposed = true;
            controller.abort();
            clearTimeout(timer);
            clearTimeout(timeout);
            clearInterval(refresh);
        };
    }, [key, attempt]);
    const quote = key === state?.key ? state.quote : undefined;
    const selected = quote?.slots.find((s) => s.kind === 'selected')?.available;
    return {
        quote,
        selected,
        valid,
        failed: state?.key === key && !quote,
        refresh: () => {
            setState(undefined);
            retry((n) => n + 1);
        },
    };
}

function tone(count: number, requested: number, chosen: boolean) {
    if (count < 0) return 'text-muted/45';
    if (chosen) return count >= requested ? 'bg-lime text-night font-bold' : 'bg-amber-200 text-night font-bold';
    return count >= requested
        ? 'bg-lime/10 text-lime hover:bg-lime/25'
        : 'bg-amber-400/10 text-amber-200 hover:bg-amber-400/20';
}

export function Availability({
    form,
    product,
    calendar,
    walkIn,
    customer,
}: {
    form: Draft;
    product: InventoryProduct;
    calendar: ReturnType<typeof useAvailability>;
    walkIn: boolean;
    customer: boolean;
}) {
    const { date, time, duration, quantity, extras, bundle, zone, start_now: now } = form.data;
    const { quote, selected, failed, valid, refresh } = calendar;
    const [allHours, toggleHours] = useState(false);
    if (!valid) return <p className="text-sm text-amber-200">Pilih jadwal dan durasi yang valid dalam 12 bulan.</p>;
    if (!quote || selected === undefined)
        return (
            <div aria-live="polite" className="rounded-xl border border-line p-3 text-sm text-muted">
                {failed ? (
                    <button type="button" className="text-amber-200" onClick={refresh}>
                        Stok belum bisa diperiksa. Coba lagi
                    </button>
                ) : (
                    'Memeriksa stok sepanjang masa sewa…'
                )}
            </div>
        );
    const { options, slots } = quote;
    const month = date.slice(0, 7);
    const first = new Date(month + '-01T00:00:00Z');
    function move(step: number) {
        const target = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + step, 1))
            .toISOString()
            .slice(0, 10);
        form.setData('date', target < today() ? today() : target);
    }
    const enough = selected >= Number(quantity);
    const hours = slots.filter((s) => s.kind === 'hour');
    const alternatives = hours
        .filter((s) => s.available >= +quantity && s.index * 3600000 + startTime(date, '00:00') > quote.start)
        .slice(0, 3);
    const choice = options.bundles.filter((b) => options.extras.some((e) => e.id === b.extra_id));
    return (
        <div className="grid min-w-0 gap-3 text-sm">
            <section
                className="min-w-0 rounded-2xl border border-line bg-night p-3 sm:p-4"
                aria-label="Kalender ketersediaan"
            >
                {!now && (
                    <>
                        <div className="flex items-center justify-between">
                            <h3 className="flex items-center gap-2 font-bold">
                                <Icon name="calendar" className="size-4 text-lime" />
                                {monthTitle.format(first)}
                            </h3>
                            <div className="flex gap-1">
                                {[-1, 1].map((step) => (
                                    <button
                                        key={step}
                                        type="button"
                                        aria-label={step < 0 ? 'Bulan sebelumnya' : 'Bulan berikutnya'}
                                        className="grid size-9 place-items-center rounded-lg border border-line hover:border-lime disabled:opacity-30"
                                        disabled={
                                            step < 0 ? month <= today().slice(0, 7) : month >= lastDay().slice(0, 7)
                                        }
                                        onClick={() => move(step)}
                                    >
                                        <Icon name="arrow" className={step < 0 ? 'size-4 rotate-180' : 'size-4'} />
                                    </button>
                                ))}
                            </div>
                        </div>
                        <p className="mt-1 text-xs text-muted">
                            Sisa unit untuk {duration} {product.unit} mulai {time} WIB
                        </p>
                        <div className="mt-3 grid grid-cols-7 gap-1 text-center text-xs tabular-nums">
                            {['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'].map((d) => (
                                <span className="pb-1 text-muted" key={d}>
                                    {d}
                                </span>
                            ))}
                            {slots
                                .filter((s) => s.kind === 'day')
                                .map(({ index, available }) => {
                                    const day = month + '-' + String(index + 1).padStart(2, '0');
                                    const label =
                                        available < 0
                                            ? 'Lewat batas waktu'
                                            : available === 0
                                              ? 'Penuh'
                                              : available + ' unit';
                                    return (
                                        <button
                                            key={day}
                                            type="button"
                                            style={
                                                index === 0
                                                    ? { gridColumnStart: ((first.getUTCDay() + 6) % 7) + 1 }
                                                    : undefined
                                            }
                                            aria-label={day + ' · ' + label}
                                            title={label}
                                            aria-pressed={day === date}
                                            disabled={day < today() || day > lastDay()}
                                            onClick={() => form.setData('date', day)}
                                            className={
                                                'grid min-h-10 place-content-center rounded-lg ' +
                                                tone(available, +quantity, day === date)
                                            }
                                        >
                                            {index + 1}
                                            <span className="text-[10px] leading-3 opacity-80">
                                                {available < 0 ? '–' : available === 0 ? '×' : available}
                                            </span>
                                        </button>
                                    );
                                })}
                        </div>
                        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                            <span className="text-lime">● Tersedia</span>
                            <span className="text-amber-200">● Kurang / penuh</span>
                            <span className="text-muted">– Di luar jadwal</span>
                        </div>
                        <button
                            className="mt-3 flex w-full items-center justify-between border-t border-line pt-3 font-semibold"
                            type="button"
                            aria-expanded={allHours}
                            onClick={() => toggleHours(!allHours)}
                        >
                            Jam mulai lainnya <Icon name="down" className={allHours ? 'size-4 rotate-180' : 'size-4'} />
                        </button>
                        {(allHours || !enough) && (
                            <div className="mt-2 grid grid-cols-3 gap-1 sm:grid-cols-6">
                                {(allHours || !alternatives.length ? hours : alternatives).map(
                                    ({ index, available }) => {
                                        const label = String(index).padStart(2, '0') + ':00';
                                        return (
                                            <button
                                                type="button"
                                                key={index}
                                                disabled={available < 0}
                                                aria-pressed={time === label}
                                                className={
                                                    'grid min-h-10 place-content-center rounded-lg text-xs ' +
                                                    tone(available, +quantity, time === label)
                                                }
                                                onClick={() => form.setData('time', label)}
                                            >
                                                {label}
                                                <small>{available < 0 ? '–' : available + ' unit'}</small>
                                            </button>
                                        );
                                    },
                                )}
                            </div>
                        )}
                    </>
                )}
                <div role="status" className={now ? '' : 'mt-3 border-t border-line pt-3'}>
                    <p className={enough ? 'font-semibold text-lime' : 'font-semibold text-amber-200'}>
                        {selected < 0
                            ? 'Pilih jam yang masih akan datang.'
                            : enough
                              ? selected + ' unit tersedia selama masa sewa'
                              : selected === 0
                                ? 'Jadwal penuh atau barang tidak tersedia'
                                : 'Hanya ' + selected + ' unit tersedia'}
                    </p>
                    <p className="mt-1 text-xs text-muted">Kembali {formatTime(quote.end)}</p>
                </div>
                {!enough && selected >= 0 && customer && !now && !extras.length && (
                    <button
                        type="button"
                        className={secondary + ' mt-3 w-full'}
                        onClick={() =>
                            router.post('/rental/waitlist', {
                                product: product.id,
                                starts_at: quote.start,
                                duration: +duration,
                                quantity: +quantity,
                            })
                        }
                    >
                        Kabari saat tersedia
                    </button>
                )}
            </section>
            {choice.length > 0 && (
                <label className="grid gap-1">
                    Paket hemat
                    <select
                        className={field}
                        value={bundle ?? ''}
                        onChange={(e) => {
                            const deal = choice.find((b) => b.id === +e.target.value);
                            form.setData({
                                ...form.data,
                                bundle: deal?.id ?? null,
                                extras: deal ? [deal.extra_id] : [],
                                quantity: '1',
                                voucher: '',
                            });
                        }}
                    >
                        <option value="">Tanpa paket</option>
                        {choice.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name} · hemat {b.percent}%
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {(options.extras.length > 0 || extras.length > 0) && (
                <details className="rounded-xl border border-line p-3" open={extras.length > 0 ? true : undefined}>
                    <summary className="cursor-pointer font-semibold">
                        Keranjang · {extras.length + 1} jenis barang
                    </summary>
                    <p className="my-2 text-xs text-muted">
                        Tambah satu unit per jenis untuk jadwal dan cabang yang sama.
                    </p>
                    {options.extras.map((e) => (
                        <label className="flex min-h-10 items-center gap-2 border-t border-line py-2" key={e.id}>
                            <input
                                type="checkbox"
                                className="size-4 accent-lime"
                                checked={extras.includes(e.id)}
                                disabled={!!bundle || (!extras.includes(e.id) && (!e.available || extras.length >= 8))}
                                onChange={() =>
                                    form.setData(
                                        'extras',
                                        extras.includes(e.id) ? extras.filter((i) => i !== e.id) : [...extras, e.id],
                                    )
                                }
                            />
                            <span className="flex-1">
                                {e.name} · {e.available} unit
                            </span>
                            <span className="text-xs text-lime">
                                {money.format(e.price)}/{product.unit}
                            </span>
                        </label>
                    ))}
                    {extras.length > 0 && (
                        <button
                            type="button"
                            className="mt-2 text-xs text-muted underline"
                            onClick={() => form.setData({ ...form.data, bundle: null, extras: [] })}
                        >
                            Hapus semua tambahan
                        </button>
                    )}
                </details>
            )}
            {options.zones.length > 0 && (
                <label className="grid gap-1">
                    Antar jemput
                    <select
                        className={field}
                        value={zone ?? ''}
                        onChange={(e) => form.setData('zone', Number(e.target.value) || null)}
                    >
                        <option value="">Ambil di cabang</option>
                        {options.zones.map((z) => (
                            <option key={z.id} value={z.id}>
                                {z.name} · {z.km} km · {money.format(z.km * z.per_km)}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {zone && (
                <label className="grid gap-1">
                    Alamat lengkap
                    <textarea
                        className={field}
                        required
                        maxLength={250}
                        value={form.data.address}
                        onChange={(e) => form.setData('address', e.target.value)}
                    />
                </label>
            )}
            {!walkIn && options.points > 0 && (
                <label className="grid gap-1">
                    Tukar poin · saldo {options.points} (Rp100/poin)
                    <input
                        type="number"
                        className={field}
                        min={0}
                        max={options.points}
                        value={form.data.points}
                        onChange={(e) => form.setData('points', e.target.value)}
                    />
                </label>
            )}
        </div>
    );
}
