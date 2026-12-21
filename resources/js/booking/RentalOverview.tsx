import { Link } from '@inertiajs/react';
import { useState } from 'react';
import { formatTime, money } from './catalog';
import { Dialog, Icon, field, primary } from './ui';
import { Action, Empty, RentalList, bookingUrl, link, panel, row } from './RentalControls';
import type { RentalProps, Product } from './rental';
import { productListPath } from '../layouts/DashboardLayout';

export function Membership({ data }: Pick<RentalProps, 'data'>) {
    const [editing, setEditing] = useState(false);
    const shortcuts = [
        {
            title: 'Pengajuan saya',
            note: data.pending ? data.pending + ' menunggu persetujuan' : 'Cek perubahan jadwal dan pengembalian dana',
            icon: 'ticket',
            href: '/rental?tab=pengajuan',
        },
        {
            title: 'Daftar tunggu',
            note: data.waitingCount ? data.waitingCount + ' permintaan aktif' : 'Pantau barang yang kamu tunggu',
            icon: 'clock',
            href: '/rental?tab=tunggu',
        },
    ] as const;
    return (
        <>
            <div className="grid gap-4 md:grid-cols-2">
                <section className="relative isolate flex min-w-0 flex-col items-start justify-between gap-5 overflow-hidden rounded-2xl border border-lime/20 bg-linear-to-br from-[#343f1d] via-[#232b18] to-panel p-5 sm:p-6">
                    <svg
                        aria-hidden="true"
                        viewBox="0 0 200 200"
                        className="pointer-events-none absolute -top-9 -right-10 -z-10 w-[48%] max-w-56 rotate-15 text-lime"
                        fill="none"
                        stroke="currentColor"
                    >
                        {[62, 70, 78, 86, 94].map((r) => (
                            <circle key={r} cx="100" cy="100" r={r} opacity=".13" />
                        ))}
                        <circle cx="100" cy="100" r="51" fill="currentColor" fillOpacity=".06" strokeOpacity=".35" />
                        <path
                            d="m100 66 10 21 23 3-17 17 4 23-20-11-20 11 4-23-17-17 23-3z"
                            fill="currentColor"
                            opacity=".28"
                        />
                    </svg>
                    <div>
                        <h2 className="flex items-center gap-2 text-sm font-semibold text-lime">
                            <Icon name="star" className="size-4" />
                            Poin SewaBray
                        </h2>
                        <p className="mt-3 text-5xl font-bold tracking-tight tabular-nums">
                            {data.points.toLocaleString('id-ID')} <span className="text-xl font-medium">poin</span>
                        </p>
                        <p className="mt-2 text-sm">
                            {data.points > 0 ? (
                                <>
                                    Senilai <strong className="text-lime">{money.format(data.points * 100)}</strong>{' '}
                                    untuk potongan sewa
                                </>
                            ) : (
                                'Kumpulkan poin untuk potongan sewa.'
                            )}
                        </p>
                    </div>
                    <div className="grid w-full gap-3 border-t border-white/10 pt-4">
                        <p className="text-sm leading-relaxed text-[#c4cbb7]">
                            Dapatkan 1 poin tiap Rp10.000 dari sewa yang selesai. Tukarkan saat booking untuk potongan
                            Rp100 per poin.
                        </p>
                        <Link className={primary + ' justify-self-start'} href={productListPath}>
                            Cari barang <Icon name="arrow" className="size-4" />
                        </Link>
                    </div>
                </section>
                <section className={panel + ' grid divide-y divide-line'} aria-label="Aktivitas sewa saya">
                    {shortcuts.map((s) => (
                        <Link key={s.title} href={s.href} className={row + ' group rounded-xl hover:bg-white/3'}>
                            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-lime">
                                <Icon name={s.icon} />
                            </span>
                            <div className="min-w-0 flex-1">
                                <h3 className="font-bold">{s.title}</h3>
                                <p className="mt-1 text-sm text-muted">{s.note}</p>
                            </div>
                            <Icon name="down" className="size-4 shrink-0 -rotate-90 text-muted group-hover:text-lime" />
                        </Link>
                    ))}
                    <div className={row}>
                        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-lime">
                            <Icon name="settings" />
                        </span>
                        <div className="min-w-0 flex-1">
                            <h3 className="font-bold">Pengingat WhatsApp</h3>
                            <p className="mt-1 wrap-anywhere text-muted">
                                {data.phone ? 'Nomor tersimpan · +' + data.phone : 'Belum diaktifkan'}
                            </p>
                        </div>
                        <button type="button" className={link} onClick={() => setEditing(true)}>
                            {data.phone ? 'Ubah' : 'Atur'}
                        </button>
                    </div>
                </section>
            </div>
            {editing && (
                <Dialog title="Pengingat WhatsApp" onClose={() => setEditing(false)}>
                    <Action url="/rental/contact" label="Simpan pengaturan" onDone={() => setEditing(false)}>
                        <p className="leading-relaxed text-muted">
                            Isi nomor untuk menerima kabar tentang booking dan ketersediaan barang.
                        </p>
                        <label>
                            Nomor WhatsApp
                            <input
                                type="tel"
                                name="phone"
                                className={field}
                                defaultValue={data.phone ?? ''}
                                maxLength={16}
                                placeholder="6281234567890"
                            />
                        </label>
                        <p className="text-sm text-muted">
                            Awali nomor dengan 62. Kosongkan lalu simpan untuk mematikan pengingat.
                        </p>
                    </Action>
                </Dialog>
            )}
            <RentalList
                rows={data.notices}
                title="Notifikasi"
                placeholder="Cari notifikasi"
                empty={
                    <Empty
                        icon="calendar"
                        title="Belum ada notifikasi"
                        action={
                            <Link className={link} href={bookingUrl}>
                                Lihat booking <Icon name="arrow" className="size-4" />
                            </Link>
                        }
                    >
                        Pengingat booking dan kabar ketersediaan barang akan muncul di sini.
                    </Empty>
                }
            >
                {(n) => (
                    <article key={n.key} className={row + ' items-start'}>
                        <Icon name="calendar" className="mt-0.5 size-5 shrink-0 text-lime" />
                        <div className="min-w-0">
                            <p className="leading-relaxed wrap-anywhere">{n.body}</p>
                            <p className="mt-1 text-xs text-muted">{formatTime(n.created_ms)}</p>
                        </div>
                    </article>
                )}
            </RentalList>
        </>
    );
}

const sortOptions = {
    orders: 'Paling sering disewa',
    income: 'Omzet tertinggi',
    profit: 'Laba tertinggi',
    usage: 'Pemakaian tertinggi',
};
function profit(p: Product) {
    return p.income - p.costs;
}
const columns =
    'md:grid md:grid-cols-[minmax(0,2fr)_0.55fr_1fr_minmax(0,1.15fr)_minmax(0,1.15fr)] md:items-center md:gap-4';
export function Insights({ data, branches }: Pick<RentalProps, 'data' | 'branches'>) {
    const products = data.products ?? [];
    const [sort, setSort] = useState<keyof typeof sortOptions>('orders');
    const [expanded, setExpanded] = useState(false);
    const [explaining, explain] = useState(false);
    const value = (p: Product) => (sort === 'profit' ? profit(p) : p[sort]);
    const ranked = products
        .slice()
        .sort((a, b) => value(b) - value(a) || b.income - a.income || a.name.localeCompare(b.name));
    const byBranch = new Map(branches.map((b) => [b.id, { name: b.name, income: 0, orders: 0 }]));
    let income = 0,
        orders = 0,
        net = 0;
    for (const p of products) {
        income += p.income;
        orders += p.orders;
        net += profit(p);
        const b = byBranch.get(p.branch_id);
        if (b) {
            b.income += p.income;
            b.orders += p.orders;
        }
    }
    const locations = [...byBranch.values()].sort((a, b) => b.income - a.income);
    const stats = [
        { label: 'Omzet sewa', amount: money.format(income), icon: 'card', tone: 'text-lime' },
        {
            label: 'Estimasi laba langsung',
            amount: money.format(net),
            icon: 'upRight',
            tone: net < 0 ? 'text-rose-200' : 'text-white',
        },
        { label: 'Sewa barang selesai', amount: orders.toLocaleString('id-ID'), icon: 'ticket', tone: 'text-white' },
    ] as const;
    return (
        <>
            <section className={panel} aria-label="Ringkasan 30 hari terakhir">
                <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 pt-3 sm:px-5">
                    <h2 className="flex items-center gap-2 font-semibold">
                        <Icon name="calendar" className="size-4 text-muted" />
                        30 hari terakhir
                    </h2>
                    <button
                        type="button"
                        className="min-h-10 rounded-md text-xs font-semibold text-muted hover:text-lime"
                        onClick={() => explain(true)}
                    >
                        Cara menghitung
                    </button>
                </div>
                <dl className="grid divide-y divide-line px-4 pb-2 sm:grid-cols-3 sm:divide-x sm:divide-y-0 sm:px-5 sm:pt-2 sm:pb-5">
                    {stats.map((s) => (
                        <div
                            key={s.label}
                            className="flex min-w-0 flex-wrap items-center justify-between gap-2 py-3 sm:block sm:px-4 sm:py-1 sm:first:pl-0 sm:last:pr-0 xl:px-6"
                        >
                            <dt className="flex items-center gap-2 text-sm text-muted">
                                <Icon name={s.icon} className="size-4 shrink-0" />
                                {s.label}
                            </dt>
                            <dd
                                className={
                                    'text-xl font-bold tracking-tight wrap-anywhere tabular-nums sm:mt-2 sm:text-2xl xl:text-3xl ' +
                                    s.tone
                                }
                            >
                                {s.amount}
                            </dd>
                        </div>
                    ))}
                </dl>
                {locations.length > 0 && (
                    <div className="border-t border-line px-4 py-4 sm:px-5">
                        <div className="mb-3 flex flex-wrap items-center justify-between gap-1">
                            <h3 className="font-semibold">Omzet per cabang</h3>
                            {locations.length > 4 && (
                                <button
                                    type="button"
                                    className={link}
                                    aria-expanded={expanded}
                                    onClick={() => setExpanded(!expanded)}
                                >
                                    {expanded ? 'Ringkas' : 'Lihat semua cabang'}
                                </button>
                            )}
                        </div>
                        <div className="grid gap-x-8 gap-y-4 sm:grid-cols-2">
                            {locations.slice(0, expanded ? locations.length : 4).map((b) => (
                                <div key={b.name} className="min-w-0">
                                    <div className="flex flex-wrap items-baseline justify-between gap-1 text-sm">
                                        <p className="wrap-anywhere text-muted">
                                            {b.name} · {b.orders} sewa
                                        </p>
                                        <strong className="tabular-nums">{money.format(b.income)}</strong>
                                    </div>
                                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-line">
                                        <div
                                            className="h-full rounded-full bg-lime"
                                            style={{ width: (income ? (100 * b.income) / income : 0) + '%' }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </section>
            {explaining && (
                <Dialog title="Cara menghitung kinerja" onClose={() => explain(false)}>
                    <div className="grid gap-3 text-sm leading-relaxed text-muted [&_strong]:text-white">
                        <p>
                            <strong>Omzet sewa</strong> berasal dari sewa yang selesai dalam periode ini, termasuk
                            perpanjangan dan tanpa ongkos antar jemput. Panjang garis menunjukkan porsi omzet tiap
                            cabang.
                        </p>
                        <p>
                            <strong>Estimasi laba langsung</strong> adalah omzet dikurangi biaya servis dan ditambah
                            ganti rugi. Beban umum belum dihitung.
                        </p>
                        <p>
                            <strong>Sewa barang selesai</strong> dihitung per jenis barang dalam booking. Satu booking
                            yang berisi dua jenis barang dihitung dua kali.
                        </p>
                        <p>
                            <strong>Pemakaian</strong> membandingkan waktu barang disewa dengan waktu yang tersedia
                            berdasarkan stok saat ini.
                        </p>
                    </div>
                </Dialog>
            )}
            <RentalList
                title="Performa barang"
                rows={ranked}
                placeholder="Cari barang atau mitra"
                local={{ text: (p) => p.name + ' ' + (p.vendor_name ?? ''), filter: (p) => String(p.branch_id) }}
                options={Object.fromEntries(branches.map((b) => [b.id, b.name]))}
                filterLabel="Semua cabang"
                toolbar={
                    <select
                        className={field + ' w-auto min-w-0 flex-auto basis-44 sm:max-w-52'}
                        value={sort}
                        aria-label="Urutkan barang"
                        onChange={(e) => setSort(e.target.value as keyof typeof sortOptions)}
                    >
                        {Object.entries(sortOptions).map(([key, label]) => (
                            <option key={key} value={key}>
                                {label}
                            </option>
                        ))}
                    </select>
                }
                header={
                    <div
                        className={
                            columns + ' hidden bg-night/50 px-5 py-3 text-right text-xs font-semibold text-muted'
                        }
                    >
                        <span className="text-left">Barang & cabang</span>
                        <span>Sewa</span>
                        <span>Pemakaian</span>
                        <span>Omzet</span>
                        <span>Laba langsung</span>
                    </div>
                }
                empty={
                    <Empty
                        title="Belum ada barang"
                        icon="logo"
                        action={
                            <Link href="/dashboard?section=Inventaris" className={link}>
                                Buka inventaris <Icon name="arrow" className="size-4" />
                            </Link>
                        }
                    >
                        Tambahkan barang di inventaris untuk mulai memantau kinerjanya.
                    </Empty>
                }
            >
                {(p, i) => (
                    <article
                        className={
                            columns +
                            ' grid min-w-0 grid-cols-2 gap-3 px-4 py-4 tabular-nums hover:bg-white/2 sm:px-5 md:text-right'
                        }
                        key={p.id}
                    >
                        <div className="col-span-2 flex min-w-0 items-center gap-3 text-left md:col-auto">
                            <span className="text-xs font-semibold text-muted">{String(i + 1).padStart(2, '0')}</span>
                            <div className="min-w-0 wrap-anywhere">
                                <h3 className="font-semibold">{p.name}</h3>
                                <p className="mt-1 text-xs text-muted">
                                    {byBranch.get(p.branch_id)?.name}
                                    {p.vendor_name && ' · ' + p.vendor_name}
                                </p>
                            </div>
                        </div>
                        <p>
                            <span className="block text-xs text-muted md:hidden">Sewa</span>
                            {p.orders}
                        </p>
                        <div className="flex flex-wrap items-center gap-2 md:justify-end">
                            <span className="text-xs text-muted md:hidden">Pemakaian</span>
                            <span className="hidden h-1.5 w-11 overflow-hidden rounded-full bg-line xl:block">
                                <span
                                    className="block h-full rounded-full bg-lime"
                                    style={{ width: Math.min(100, p.usage) + '%' }}
                                />
                            </span>
                            {p.usage.toLocaleString('id-ID')}%
                        </div>
                        <p className="wrap-anywhere">
                            <span className="block text-xs text-muted md:hidden">Omzet</span>
                            {money.format(p.income)}
                        </p>
                        <p
                            className={
                                'wrap-anywhere ' +
                                (profit(p) < 0 ? 'text-rose-200' : profit(p) > 0 ? 'text-lime' : 'text-muted')
                            }
                        >
                            <span className="block text-xs text-muted md:hidden">Laba langsung</span>
                            {money.format(profit(p))}
                        </p>
                    </article>
                )}
            </RentalList>
        </>
    );
}
