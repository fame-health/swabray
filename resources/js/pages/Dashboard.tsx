import { Head, Link, router, usePage } from '@inertiajs/react';
import { useEffect, useState } from 'react';
import { AdminOverview, type OverviewDay } from '../booking/AdminOverview';
import type { BookingSlot } from '../booking/BookingForm';
import { BranchDirectory, BranchPicker } from '../booking/BranchDirectory';
import { BranchInventory } from '../booking/BranchInventory';
import { canDownloadInvoice, formatTime, money } from '../booking/catalog';
import { AddProductForm, BookingActions, BookingForm, BookingStatus, InventoryForm } from '../booking/DashboardForms';
import type {
    Activity,
    BookingRow,
    BookingSettings,
    Branch,
    Category,
    InventoryProduct,
    Metrics,
    Role,
} from '../booking/database';
import { ProductDetail, ProductDirectory } from '../booking/ProductDirectory';
import { Dialog, field, Icon, primary, secondary, type IconName } from '../booking/ui';

import {
    dashboardNavigation,
    DashboardLayout,
    productListPath,
    roleLabels,
    type DashboardSection,
} from '../layouts/DashboardLayout';

const bookingPath = '/dashboard?section=Booking';
const branchPath = '/dashboard?section=Cabang';

interface Props {
    account: { name: string; role: Role };
    metrics: Metrics;
    bookings: BookingRow[];
    inventory: InventoryProduct[];
    branches: Branch[];
    categories: Category[];
    activity: Activity[];
    overview?: OverviewDay[];
    selectedProduct: string | null;
    selectedDate: string | null;
    selectedSection: string | null;
    selectedBooking: number | null;
    qrisEnabled: boolean;
    bookingSettings: BookingSettings;
}

export default function Dashboard({
    account,
    metrics,
    bookings,
    inventory,
    branches,
    categories,
    activity,
    overview,
    selectedProduct,
    selectedDate,
    selectedSection,
    selectedBooking,
    qrisEnabled,
    bookingSettings,
}: Props) {
    const navigation = dashboardNavigation(account.role);
    const isCustomer = account.role === 'customer';
    const routeQuery = new URLSearchParams(usePage().url.split('?')[1]?.split('#')[0]);
    const catalogBranch = branches.find(({ id }) => String(id) === routeQuery.get('branch'));
    const branchPickerPath = selectedDate
        ? productListPath + '&date=' + encodeURIComponent(selectedDate)
        : productListPath;
    const [section, setSection] = useState<DashboardSection>(() => {
        if (selectedSection === 'Daftar Produk' || (isCustomer && selectedProduct)) return 'Daftar Produk';
        if (isCustomer && selectedSection === 'Cabang') return 'Cabang';
        return navigation.find(({ name, href }) => !href && name === selectedSection)?.name ?? 'Ringkasan';
    });
    const [query, setQuery] = useState('');
    const [filter, setFilter] = useState('all');
    const [productSelection, setProductSelection] = useState<{
        slug: string;
        step: 'detail' | 'booking';
        slot?: BookingSlot;
    } | null>(() => {
        if (!isCustomer || !selectedProduct || !selectedDate || !catalogBranch) return null;
        const product = inventory.find((p) => p.slug === selectedProduct && p.branch_id === catalogBranch.id);
        if (!product) return null;
        const time = routeQuery.get('time') ?? '';
        const duration = Number(routeQuery.get('duration'));
        const quantity = Number(routeQuery.get('quantity'));
        if (
            !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
            !Number.isInteger(duration) ||
            duration < 1 ||
            duration > (product.unit === 'jam' ? 24 : 30) ||
            !Number.isInteger(quantity) ||
            quantity < 1 ||
            quantity > 999
        )
            return null;
        if (product.maintenance || !product.stock) return { slug: selectedProduct, step: 'detail' };
        return {
            slug: selectedProduct,
            step: 'booking',
            slot: { time, duration: String(duration), quantity: String(quantity) },
        };
    });
    const bookingProduct = inventory.find(({ slug }) => slug === productSelection?.slug);
    const [bookingId, setBookingId] = useState<number | null>(selectedBooking);
    const [autoQrisId, setAutoQrisId] = useState<number | null>(null);
    const [startedRental, setStartedRental] = useState<Pick<BookingRow, 'id' | 'product' | 'ends_at'> | null>(null);
    const [editId, setEditId] = useState<number | null>(null);
    const [addProduct, setAddProduct] = useState(false);
    const editProduct = inventory.find(({ id }) => id === editId);
    const isManager = account.role === 'admin' || account.role === 'super_admin';
    const adminOverview = isManager && section === 'Ringkasan' && Boolean(overview?.length);
    const showInventory = isManager;
    const term = query.trim().toLowerCase();
    const rows = bookings.filter(
        (row) =>
            (filter === 'all' || row.status === filter) &&
            ['SB-' + row.id, row.product, row.customer, row.city].some((value) => value.toLowerCase().includes(term)),
    );
    const selected = bookings.find(({ id }) => id === bookingId);
    const qrisDue =
        selected?.status === 'pending' &&
        selected.payment_option === 'qris' &&
        (isCustomer || (selected.walk_in && selected.can_record_cash));
    const bookingActions = selected && (
        <BookingActions
            key={selected.id}
            booking={selected}
            role={account.role}
            qrisEnabled={qrisEnabled}
            autoQris={autoQrisId === selected.id}
            onRentalStarted={() => {
                setBookingId((current) => (current === selected.id ? null : current));
                setStartedRental({ id: selected.id, product: selected.product, ends_at: selected.ends_at });
            }}
        />
    );
    useEffect(() => {
        if (!startedRental) return;
        const timeout = window.setTimeout(() => setStartedRental(null), 8000);
        return () => window.clearTimeout(timeout);
    }, [startedRental]);
    const cards: { label: string; value: number | string; icon: IconName }[] = [
        { label: 'Total booking', value: metrics.total, icon: 'ticket' },
        { label: 'Penyewaan aktif', value: metrics.active, icon: 'calendar' },
        { label: 'Selesai', value: metrics.completed, icon: 'check' },
        ...(metrics.revenue !== null
            ? [{ label: 'Total pembayaran terverifikasi', value: money.format(metrics.revenue), icon: 'card' as const }]
            : [{ label: 'Menunggu pembayaran', value: metrics.awaiting_payment, icon: 'card' as const }]),
    ];

    const titles: Partial<Record<DashboardSection, string>> = {
        Ringkasan: isManager ? 'Ringkasan penyewaan' : 'Dashboard penyewaan',
        Cabang: 'Cabang & lokasi',
        'Daftar Produk': catalogBranch ? 'Katalog ' + catalogBranch.name : 'Pilih cabang',
    };
    const title = titles[section] ?? navigation.find(({ name }) => name === section)?.label ?? section;
    const descriptions: Record<DashboardSection, string> = {
        Ringkasan: isCustomer
            ? 'Lihat booking dan status penyewaanmu.'
            : 'Pantau penerimaan dan aktivitas booking di semua cabang.',
        Booking: isCustomer
            ? 'Cari booking dan periksa jadwal sewamu.'
            : 'Cari transaksi dan pantau status serah terima.',
        'Daftar Produk': catalogBranch
            ? 'Pilih barang atau ruang untuk melanjutkan booking.'
            : 'Pilih cabang pengambilan untuk membuka katalognya.',
        'Pusat rental': 'Kelola layanan sewa.',
        'Manajemen User': 'Kelola akun, peran, dan penempatan staf.',
        Finance: 'Pantau omzet, kas, dan pemeriksaan pembayaran.',
        Inventaris: 'Kelola harga, stok, dan kondisi barang.',
        Cabang: 'Pilih cabang untuk melihat barang yang tersedia dan lokasi pengambilan.',
        Pengaturan: 'Atur ketentuan pembayaran dan denda booking.',
        'AI Chatbot': 'Kelola layanan pelanggan SewaBray.',
        'Log aktivitas': 'Tinjau riwayat perubahan dan aktivitas operasional.',
    };

    function navigate(next: DashboardSection) {
        setSection(next);
        setQuery('');
        setFilter('all');
    }

    const menuSection =
        isCustomer && section === 'Cabang'
            ? 'Daftar Produk'
            : !isCustomer && section === 'Daftar Produk'
              ? 'Booking'
              : section;

    const action =
        section === 'Daftar Produk' ? (
            catalogBranch ? (
                <Link className={secondary} href={branchPickerPath}>
                    <Icon name="arrow" className="size-4 rotate-180" /> Ganti cabang
                </Link>
            ) : !isCustomer ? (
                <Link className={secondary} href={bookingPath}>
                    <Icon name="arrow" className="size-4 rotate-180" /> Kembali ke Booking
                </Link>
            ) : undefined
        ) : isCustomer ? (
            section === 'Cabang' ? (
                <Link className={secondary} href={productListPath}>
                    <Icon name="arrow" className="size-4 rotate-180" /> Kembali ke Daftar Produk
                </Link>
            ) : (
                <Link className={primary} href={productListPath}>
                    Buat booking <Icon name="arrow" className="size-4" />
                </Link>
            )
        ) : section === 'Booking' || adminOverview ? (
            <Link className={primary} href={productListPath}>
                Booking langsung <Icon name="arrow" className="size-4" />
            </Link>
        ) : section === 'Inventaris' && showInventory ? (
            <button className={primary} type="button" onClick={() => setAddProduct(true)}>
                Tambah barang <Icon name="arrow" className="size-4" />
            </button>
        ) : undefined;

    return (
        <>
            <Head title={title + ' | SewaBray'} />
            <DashboardLayout
                accountName={account.name}
                roleLabel={roleLabels[account.role]}
                section={menuSection}
                navigation={navigation}
                onNavigate={(next) => {
                    if (section === 'Cabang' && next === 'Daftar Produk') router.visit(productListPath);
                    else if (!isCustomer && section === 'Daftar Produk' && next === 'Booking')
                        router.visit(bookingPath);
                    else navigate(next);
                }}
                title={title}
                description={descriptions[section]}
                action={action}
                compactMobile={section === 'Daftar Produk' || adminOverview}
            >
                {adminOverview && overview && <AdminOverview metrics={metrics} overview={overview} />}
                {section === 'Ringkasan' && !adminOverview && (
                    <section aria-label="Ringkasan transaksi" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                        {cards.map(({ label, value, icon }) => (
                            <article key={label} className="min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5">
                                <span className="grid size-9 place-items-center rounded-xl bg-lime/10 text-lime">
                                    <Icon name={icon} className="size-4" />
                                </span>
                                <p className="mt-4 text-sm text-muted">{label}</p>
                                <strong className="mt-1 block wrap-break-word text-xl font-bold tracking-tight sm:text-[28px]">
                                    {value}
                                </strong>
                            </article>
                        ))}
                    </section>
                )}

                {(section === 'Ringkasan' || section === 'Booking') && (
                    <section className="rounded-2xl border border-line bg-panel" aria-labelledby="booking-list">
                        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line p-4 sm:p-5">
                            <div>
                                <h2 id="booking-list" className="text-lg font-bold">
                                    {section === 'Ringkasan' ? 'Booking terbaru' : 'Daftar booking'}
                                </h2>
                                {!adminOverview && (
                                    <p className="mt-1 text-xs text-muted">Menampilkan maksimal 50 booking terakhir</p>
                                )}
                            </div>
                            {adminOverview && rows.length > 0 && (
                                <button
                                    type="button"
                                    onClick={() => navigate('Booking')}
                                    className="inline-flex min-h-9 items-center gap-1.5 text-sm font-bold text-lime hover:underline"
                                >
                                    Lihat semua <Icon name="arrow" className="size-4" />
                                </button>
                            )}
                            {section === 'Booking' && (
                                <div className="grid w-full gap-2 sm:w-auto sm:grid-cols-2">
                                    <input
                                        type="search"
                                        aria-label="Cari booking"
                                        placeholder="Cari kode atau barang"
                                        value={query}
                                        onChange={(event) => setQuery(event.target.value)}
                                        className={field}
                                    />
                                    <select
                                        aria-label="Filter status"
                                        value={filter}
                                        onChange={(event) => setFilter(event.target.value)}
                                        className={field}
                                    >
                                        <option value="all">Semua status</option>
                                        {account.role !== 'staff' && (
                                            <option value="pending">Menunggu pembayaran</option>
                                        )}
                                        <option value="confirmed">Dikonfirmasi</option>
                                        <option value="checked_in">Sudah diambil</option>
                                        <option value="in_use">Sedang disewa</option>
                                        <option value="checked_out">Sudah dikembalikan</option>
                                        <option value="completed">Selesai</option>
                                        {account.role !== 'staff' && (
                                            <>
                                                <option value="cancelled">Dibatalkan</option>
                                                <option value="expired">Kedaluwarsa</option>
                                            </>
                                        )}
                                    </select>
                                </div>
                            )}
                        </div>
                        {rows.length ? (
                            <ul className="divide-y divide-line">
                                {(section === 'Ringkasan' ? rows.slice(0, 6) : rows).map((booking) => (
                                    <li
                                        key={booking.id}
                                        className="grid items-center sm:grid-cols-[minmax(0,1fr)_auto]"
                                    >
                                        <button
                                            type="button"
                                            onClick={() => setBookingId(booking.id)}
                                            className="grid w-full items-center gap-x-4 gap-y-2 p-4 text-left hover:bg-white/5 sm:col-start-1 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:px-5"
                                        >
                                            <span className="min-w-0">
                                                <span className="block text-xs font-bold text-lime">
                                                    SB-{booking.id}
                                                </span>
                                                <span className="mt-1 block font-semibold">{booking.product}</span>
                                            </span>
                                            <span className="text-sm text-muted">
                                                {formatTime(booking.starts_at)}{' '}
                                                {isCustomer ? '· ' + booking.city : '· ' + booking.customer}
                                            </span>
                                            <span className="flex items-center justify-between gap-3">
                                                <BookingStatus booking={booking} />
                                                <Icon name="upRight" className="size-4 text-muted" />
                                            </span>
                                        </button>
                                        {isCustomer && section === 'Booking' && canDownloadInvoice(booking) && (
                                            <a
                                                href={`/bookings/${booking.id}/invoice.pdf`}
                                                aria-label={`Unduh invoice PDF booking SB-${booking.id}`}
                                                className={secondary + ' mx-4 mb-4 w-fit sm:my-3 sm:mr-5 sm:ml-0'}
                                            >
                                                <Icon name="download" className="size-4" /> Unduh invoice PDF
                                            </a>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <div className="grid justify-items-center gap-2 px-6 py-12 text-center">
                                <span className="grid size-11 place-items-center rounded-xl bg-lime/10 text-lime">
                                    <Icon name="ticket" />
                                </span>
                                <p className="font-bold">
                                    {term || filter !== 'all' ? 'Tidak ada hasil yang cocok' : 'Belum ada booking'}
                                </p>
                                <p className="text-sm text-muted">
                                    {isCustomer
                                        ? 'Booking baru akan muncul di sini.'
                                        : 'Transaksi akan muncul setelah pelanggan membuat booking.'}
                                </p>
                            </div>
                        )}
                        {section === 'Ringkasan' && !adminOverview && rows.length > 0 && (
                            <div className="border-t border-line p-4 text-right">
                                <button
                                    type="button"
                                    onClick={() => navigate('Booking')}
                                    className="text-sm font-bold text-lime hover:underline"
                                >
                                    {isCustomer ? 'Lihat riwayat booking' : 'Lihat semua booking'}
                                </button>
                            </div>
                        )}
                    </section>
                )}

                {section === 'Daftar Produk' &&
                    (catalogBranch ? (
                        <ProductDirectory
                            key={catalogBranch.id}
                            products={inventory}
                            branch={catalogBranch}
                            onSelect={(slug) => setProductSelection({ slug, step: 'detail' })}
                        />
                    ) : (
                        <div className="grid gap-4">
                            <BranchPicker
                                branches={branches}
                                inventory={inventory}
                                href={(id) => branchPickerPath + '&branch=' + id}
                            />
                            {isCustomer && branches.length > 0 && (
                                <Link
                                    href={branchPath}
                                    className="inline-flex w-fit items-center gap-2 text-sm font-semibold text-muted hover:text-lime"
                                >
                                    <Icon name="pin" className="size-4" /> Lihat lokasi cabang
                                </Link>
                            )}
                        </div>
                    ))}

                {section === 'Inventaris' && showInventory && (
                    <BranchInventory
                        branches={branches}
                        inventory={inventory}
                        onEdit={(product) => setEditId(product.id)}
                    />
                )}

                {section === 'Cabang' && (
                    <BranchDirectory branches={branches} inventory={inventory} canEdit={isManager} />
                )}

                {section === 'Log aktivitas' && account.role === 'super_admin' && (
                    <section aria-label="Log aktivitas" className="rounded-2xl border border-line bg-panel">
                        {activity.length ? (
                            <ul className="divide-y divide-line">
                                {activity.map((entry) => (
                                    <li key={entry.id} className="flex flex-wrap justify-between gap-2 p-4">
                                        <div>
                                            <p className="font-semibold">{entry.label}</p>
                                            <p className="mt-1 text-sm text-muted">
                                                {entry.actor ?? 'Sistem'}{' '}
                                                {entry.booking_id && '· SB-' + entry.booking_id}
                                            </p>
                                        </div>
                                        <p className="text-sm text-muted">{formatTime(entry.recorded_at)}</p>
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="p-5 text-sm text-muted">Belum ada aktivitas.</p>
                        )}
                    </section>
                )}
                {section === 'Daftar Produk' &&
                    catalogBranch &&
                    productSelection &&
                    bookingProduct?.branch_id === catalogBranch.id && (
                        <Dialog
                            title={
                                productSelection.step === 'detail'
                                    ? 'Detail produk'
                                    : isCustomer
                                      ? 'Buat booking'
                                      : 'Booking langsung di cabang'
                            }
                            onClose={() => setProductSelection(null)}
                        >
                            {productSelection.step === 'detail' ? (
                                <ProductDetail
                                    product={bookingProduct}
                                    onBook={() => setProductSelection({ slug: bookingProduct.slug, step: 'booking' })}
                                />
                            ) : (
                                <BookingForm
                                    inventory={[bookingProduct]}
                                    selected={bookingProduct.slug}
                                    slot={productSelection.slot}
                                    date={selectedDate ?? ''}
                                    settings={bookingSettings}
                                    walkIn={!isCustomer}
                                    onDone={(id) => {
                                        setProductSelection(null);
                                        navigate('Booking');
                                        if (id !== undefined) {
                                            setAutoQrisId(id);
                                            setBookingId(id);
                                        }
                                    }}
                                />
                            )}
                        </Dialog>
                    )}
                {selected && (
                    <Dialog
                        title={'Booking SB-' + selected.id}
                        onClose={() => {
                            setAutoQrisId(null);
                            setBookingId(null);
                        }}
                    >
                        <div className="grid gap-4">
                            <div>
                                <h3 className="text-lg font-bold">{selected.product}</h3>
                                <p className="mt-1 text-sm text-muted">
                                    {selected.customer} · {selected.city}
                                </p>
                                {selected.walk_in && (
                                    <p className="mt-1 text-sm text-muted">
                                        Datang langsung{selected.walk_in_phone && ` · ${selected.walk_in_phone}`}
                                    </p>
                                )}
                            </div>
                            <div className="flex flex-wrap items-center gap-3">
                                <BookingStatus booking={selected} />
                                {selected.quantity} unit
                            </div>
                            {qrisDue && bookingActions}
                            <dl className="grid gap-2 rounded-xl border border-line bg-night p-4 text-sm">
                                <div className="flex flex-wrap justify-between gap-2">
                                    <dt className="text-muted">Mulai</dt>
                                    <dd>{formatTime(selected.starts_at)}</dd>
                                </div>
                                <div className="flex flex-wrap justify-between gap-2">
                                    <dt className="text-muted">Selesai</dt>
                                    <dd>{formatTime(selected.ends_at)}</dd>
                                </div>
                                {selected.amount !== null && (
                                    <div className="flex justify-between gap-2">
                                        <dt className="text-muted">Total sewa</dt>
                                        <dd className="font-bold text-lime">{money.format(selected.amount)}</dd>
                                    </div>
                                )}
                                {selected.payment_option !== 'legacy' &&
                                    selected.paid_amount !== null &&
                                    selected.amount !== null && (
                                        <>
                                            <div className="flex justify-between gap-2">
                                                <dt className="text-muted">Sudah dibayar</dt>
                                                <dd>{money.format(selected.paid_amount)}</dd>
                                            </div>
                                            <div className="flex justify-between gap-2">
                                                <dt className="text-muted">Sisa tagihan</dt>
                                                <dd className="font-bold">
                                                    {money.format(selected.amount - selected.paid_amount)}
                                                </dd>
                                            </div>
                                        </>
                                    )}
                                {selected.status === 'pending' && !qrisDue && (
                                    <div className="flex flex-wrap justify-between gap-2">
                                        <dt className="text-muted">Batas pembayaran</dt>
                                        <dd>{formatTime(selected.payment_due_at)}</dd>
                                    </div>
                                )}
                                {selected.payment_reference && (
                                    <div className="flex flex-wrap justify-between gap-2">
                                        <dt className="text-muted">Referensi pembayaran</dt>
                                        <dd className="max-w-full wrap-break-word">{selected.payment_reference}</dd>
                                    </div>
                                )}
                            </dl>
                            {!qrisDue && bookingActions}
                        </div>
                    </Dialog>
                )}
                {addProduct && isManager && (
                    <Dialog title="Tambah barang" onClose={() => setAddProduct(false)}>
                        <AddProductForm
                            branches={branches}
                            categories={categories}
                            onDone={() => setAddProduct(false)}
                        />
                    </Dialog>
                )}
                {editProduct && (
                    <Dialog title={editProduct.name} onClose={() => setEditId(null)}>
                        <InventoryForm product={editProduct} />
                    </Dialog>
                )}
                <div
                    className={
                        startedRental
                            ? 'fixed inset-x-4 top-4 z-50 flex items-start gap-3 rounded-2xl border border-lime/25 bg-panel p-4 text-white shadow-2xl sm:inset-x-auto sm:top-6 sm:right-6 sm:w-96'
                            : 'sr-only'
                    }
                >
                    {startedRental && (
                        <span
                            aria-hidden="true"
                            className="grid size-9 shrink-0 place-items-center rounded-lg bg-lime/10 text-lime"
                        >
                            <Icon name="check" className="size-5" />
                        </span>
                    )}
                    <div role="status" aria-atomic="true" className="min-w-0 flex-1">
                        {startedRental && (
                            <>
                                <p className="text-sm font-bold">Penyewaan dimulai</p>
                                <p className="mt-1 text-sm break-words text-muted">
                                    SB-{startedRental.id} · {startedRental.product}
                                </p>
                                <p className="mt-1 text-xs text-muted">
                                    Jadwal kembali {formatTime(startedRental.ends_at)}
                                </p>
                            </>
                        )}
                    </div>
                    {startedRental && (
                        <button
                            type="button"
                            aria-label="Tutup notifikasi"
                            className="-mr-1 -mt-1 grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-line hover:text-white"
                            onClick={() => setStartedRental(null)}
                        >
                            <Icon name="close" className="size-4" />
                        </button>
                    )}
                </div>
            </DashboardLayout>
        </>
    );
}
