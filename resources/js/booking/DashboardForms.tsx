import { useForm } from '@inertiajs/react';
import { useState } from 'react';
import { BookingFields, useBookingDraft, type BookingSlot } from './BookingForm';
import { CashReceiptForm } from './CashReceiptForm';
import { BookingTools, CameraInput, UnitScan } from './BookingTools';
import { canDownloadInvoice, formatTime, money, paymentMethods } from './catalog';
import type { BookingRow, BookingSettings, Branch, Category, InventoryProduct, Role } from './database';
import { ProductStatus } from './ProductVisual';
import { QrisPayment } from './QrisPayment';
import { Errors, field, Icon, primary, secondary, StatusPill } from './ui';

export function BookingForm({
    inventory,
    selected,
    date,
    settings,
    walkIn = false,
    slot,
    onDone,
}: {
    inventory: InventoryProduct[];
    selected: string;
    date: string;
    settings: BookingSettings;
    walkIn?: boolean;
    slot?: BookingSlot;
    onDone: (bookingId?: number) => void;
}) {
    const { form, submit } = useBookingDraft(inventory, selected, date, settings, walkIn, slot);
    return (
        <BookingFields
            inventory={inventory}
            form={form}
            settings={settings}
            fixedProduct
            walkIn={walkIn}
            onSubmit={() =>
                submit(walkIn ? '/bookings/walk-in' : '/bookings', {
                    onSuccess: (page) => {
                        const id = walkIn ? page.props.selectedBooking : page.flash.booked_qris_id;
                        onDone(typeof id === 'number' ? id : undefined);
                    },
                })
            }
        />
    );
}

export function AddProductForm({
    branches,
    categories,
    onDone,
}: {
    branches: Branch[];
    categories: Category[];
    onDone: () => void;
}) {
    const form = useForm({
        name: '',
        branch_id: branches[0]?.id ?? 0,
        category_id: categories[0]?.id ?? 0,
        location: '',
        description: '',
        unit: 'hari',
        price: 0,
        stock: 1,
    });
    return (
        <form
            className="grid gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                form.post('/inventory', { preserveScroll: true, onSuccess: onDone });
            }}
        >
            <label className="grid gap-1.5 text-sm font-semibold">
                Nama barang
                <input
                    className={field}
                    required
                    maxLength={120}
                    value={form.data.name}
                    onChange={(event) => form.setData('name', event.target.value)}
                />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-semibold">
                    Cabang
                    <select
                        className={field}
                        value={form.data.branch_id}
                        onChange={(event) => form.setData('branch_id', Number(event.target.value))}
                        required
                    >
                        {branches.map((branch) => (
                            <option key={branch.id} value={branch.id}>
                                {branch.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Kategori
                    <select
                        className={field}
                        value={form.data.category_id}
                        onChange={(event) => form.setData('category_id', Number(event.target.value))}
                        required
                    >
                        {categories.map((category) => (
                            <option key={category.id} value={category.id}>
                                {category.name}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            <label className="grid gap-1.5 text-sm font-semibold">
                Lokasi pengambilan
                <input
                    className={field}
                    required
                    maxLength={100}
                    placeholder="Misalnya Dago"
                    value={form.data.location}
                    onChange={(event) => form.setData('location', event.target.value)}
                />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
                Deskripsi (opsional)
                <textarea
                    className={field}
                    maxLength={1000}
                    value={form.data.description}
                    onChange={(event) => form.setData('description', event.target.value)}
                />
            </label>
            <div className="grid gap-3 sm:grid-cols-3">
                <label className="grid gap-1.5 text-sm font-semibold">
                    Stok
                    <input
                        className={field}
                        type="number"
                        min="0"
                        max="999"
                        required
                        value={form.data.stock}
                        onChange={(event) => form.setData('stock', Number(event.target.value))}
                    />
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Harga (Rp)
                    <input
                        className={field}
                        type="number"
                        min="1"
                        max="100000000"
                        required
                        value={form.data.price || ''}
                        onChange={(event) => form.setData('price', Number(event.target.value))}
                    />
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Satuan sewa
                    <select
                        className={field}
                        value={form.data.unit}
                        onChange={(event) => form.setData('unit', event.target.value)}
                    >
                        <option value="hari">Per hari</option>
                        <option value="jam">Per jam</option>
                    </select>
                </label>
            </div>
            <Errors errors={form.errors} />
            <button
                type="submit"
                className={primary}
                disabled={form.processing || !branches.length || !categories.length}
            >
                Simpan barang
            </button>
        </form>
    );
}

export function InventoryForm({ product }: { product: InventoryProduct }) {
    const form = useForm({
        stock: product.stock,
        price: product.price,
        condition: !product.active ? 'inactive' : product.maintenance ? 'maintenance' : 'active',
    });

    return (
        <form
            className="grid gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                form.transform(({ stock, price, condition }) => ({
                    stock,
                    price,
                    maintenance: condition === 'maintenance',
                    active: condition !== 'inactive',
                }));
                form.patch('/inventory/' + product.id, { preserveScroll: true });
            }}
        >
            <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-muted">
                    {product.branch} · {product.category}
                </span>
                <ProductStatus product={product} />
            </div>
            <div className="grid grid-cols-2 gap-3">
                <label className="grid gap-1.5 text-sm font-semibold">
                    Stok
                    <input
                        className={field}
                        type="number"
                        min="0"
                        max="999"
                        required
                        value={form.data.stock}
                        onChange={(event) => form.setData('stock', Number(event.target.value))}
                    />
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Harga per {product.unit}
                    <input
                        className={field}
                        type="number"
                        min="1"
                        max="100000000"
                        required
                        value={form.data.price}
                        onChange={(event) => form.setData('price', Number(event.target.value))}
                    />
                </label>
            </div>
            <label className="grid gap-1.5 text-sm font-semibold">
                Kondisi barang
                <select
                    className={field}
                    value={form.data.condition}
                    onChange={(event) => form.setData('condition', event.target.value)}
                >
                    <option value="active">Aktif untuk disewa</option>
                    <option value="maintenance">Dalam perawatan</option>
                    <option value="inactive">Nonaktif dari katalog</option>
                </select>
            </label>
            <Errors errors={form.errors} />
            <button type="submit" className={secondary} disabled={form.processing}>
                {form.recentlySuccessful ? 'Tersimpan' : 'Simpan inventaris'}
            </button>
        </form>
    );
}

const statuses = {
    pending: 'pending',
    confirmed: 'confirmed',
    checked_in: 'checkedIn',
    in_use: 'inUse',
    checked_out: 'checkedOut',
    completed: 'completed',
    cancelled: 'cancelled',
    expired: 'expired',
} as const;

export function BookingStatus({ booking }: { booking: BookingRow }) {
    if (booking.status === 'pending' && booking.payment_option === 'cash') {
        return (
            <span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                Menunggu tunai di cabang
            </span>
        );
    }
    if (booking.qris_status === 'review') {
        return (
            <span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                QRIS perlu diperiksa
            </span>
        );
    }
    if (booking.status === 'pending' && booking.payment_rejection) {
        return (
            <span className="rounded-full bg-amber-400/10 px-2.5 py-1 text-xs font-semibold text-amber-300">
                Perlu revisi pembayaran
            </span>
        );
    }
    return <StatusPill status={statuses[booking.status]} />;
}

const handovers = {
    confirmed: { action: 'pickup', label: 'Catat pengambilan', notes: true },
    checked_in: { action: 'start', label: 'Mulai penyewaan', notes: false },
    in_use: { action: 'return', label: 'Catat pengembalian', notes: true },
    checked_out: { action: 'complete', label: 'Selesaikan serah terima', notes: false },
} as const;

export function BookingActions({
    booking,
    role,
    qrisEnabled,
    autoQris,
    onRentalStarted,
}: {
    booking: BookingRow;
    role: Role;
    qrisEnabled: boolean;
    autoQris?: boolean;
    onRentalStarted: () => void;
}) {
    const [cancelOpen, setCancelOpen] = useState(false);
    const [startingRental, setStartingRental] = useState(false);
    const cancellation = useForm({});
    const verification = useForm({});
    const handover = startingRental ? handovers.checked_in : handovers[booking.status as keyof typeof handovers];
    const customer = role === 'customer';
    const manager = role === 'admin' || role === 'super_admin';
    const legacy = booking.payment_option === 'legacy';
    const remaining = booking.amount === null ? null : booking.amount - (booking.paid_amount ?? 0);
    const cashInstructions =
        booking.payment_option === 'cash' ||
        (booking.payment_option === 'qris' && booking.qris_status === 'paid' && booking.amount !== booking.deposit_due);
    const waitingForPickupPayment = !legacy && booking.status === 'confirmed' && !booking.paid_in_full;
    const unpaidLateFee = booking.late_fee_amount > 0 && booking.late_fee_paid_at === null;
    const qrisActive =
        booking.qris_status === 'creating' || booking.qris_status === 'pending' || booking.qris_status === 'review';
    const endpoint = '/bookings/' + booking.id;
    const collateral = booking.collateral ?? [];

    return (
        <div className="grid gap-4">
            <BookingTools booking={booking} customer={customer} />
            {(customer || (booking.walk_in && booking.can_record_cash)) &&
                (booking.payment_option === 'qris' ||
                    booking.qris_status ||
                    (customer && legacy && booking.status === 'pending' && !booking.payment_reference)) && (
                    <QrisPayment booking={booking} enabled={qrisEnabled} autoStart={autoQris} />
                )}
            {customer && cashInstructions && (
                <section
                    aria-label="Pembayaran tunai di cabang"
                    className="grid gap-3 rounded-xl border border-line bg-night p-4"
                >
                    <div className="flex items-start gap-3">
                        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-lime/10 text-lime">
                            <Icon name="pin" className="size-4" />
                        </span>
                        <div>
                            <h3 className="font-bold">
                                {booking.payment_option === 'cash' ? 'Bayar tunai di cabang' : 'Pelunasan di cabang'}
                            </h3>
                            <p className="mt-1 text-sm text-muted">
                                {booking.branch} · {booking.branch_address || booking.city}
                            </p>
                        </div>
                    </div>
                    {booking.paid_in_full ? (
                        <p className="text-sm font-semibold text-lime">Biaya sewa sudah lunas.</p>
                    ) : booking.status === 'pending' || booking.status === 'confirmed' ? (
                        <p className="text-sm leading-relaxed text-muted">
                            {booking.payment_option === 'cash'
                                ? `Datang sebelum ${formatTime(booking.payment_due_at)}.`
                                : 'Datang ke kasir sebelum mengambil barang.'}{' '}
                            Tunjukkan kode SB-{booking.id} dan bayar tunai{' '}
                            <strong className="text-lime">{remaining !== null && money.format(remaining)}</strong>.
                        </p>
                    ) : (
                        <p className="text-sm text-muted">Booking ini sudah tidak menerima pembayaran tunai.</p>
                    )}
                    {booking.branch_maps_url && (
                        <a
                            className={secondary + ' w-fit'}
                            href={booking.branch_maps_url}
                            target="_blank"
                            rel="noreferrer"
                        >
                            Buka lokasi <Icon name="upRight" className="size-4" />
                        </a>
                    )}
                </section>
            )}
            {booking.can_record_cash && booking.cash_due && remaining !== null && remaining > 0 && (
                <CashReceiptForm endpoint={endpoint + '/cash'} amount={remaining} />
            )}
            {legacy && booking.status === 'pending' && customer && !qrisActive && (
                <details
                    className="rounded-xl border border-line bg-panel"
                    open={booking.payment_reference ? true : undefined}
                >
                    <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">Metode pembayaran lain</summary>
                    <div className="border-t border-line p-4">
                        <PaymentForm booking={booking} endpoint={endpoint} />
                    </div>
                </details>
            )}
            {booking.status === 'pending' &&
                (customer || (booking.walk_in && booking.can_record_cash)) &&
                !booking.payment_reference &&
                !qrisActive && (
                    <div className="grid gap-2">
                        {cancelOpen ? (
                            <p className="text-sm text-muted">Batalkan booking dan lepaskan unit yang dialokasikan?</p>
                        ) : null}
                        <button
                            type="button"
                            className={secondary}
                            disabled={cancellation.processing}
                            onClick={() => {
                                if (!cancelOpen) setCancelOpen(true);
                                else
                                    cancellation.delete(endpoint, {
                                        preserveScroll: true,
                                        onSuccess: () => setCancelOpen(false),
                                    });
                            }}
                        >
                            {cancelOpen ? 'Ya, batalkan booking' : 'Batalkan booking'}
                        </button>
                        <Errors errors={cancellation.errors} />
                    </div>
                )}
            {legacy &&
                booking.status === 'pending' &&
                manager &&
                booking.payment_reference &&
                !booking.payment_rejection && (
                    <div className="grid gap-2">
                        <p className="text-sm text-muted">
                            Cocokkan referensi dengan mutasi pembayaran sebelum mengonfirmasi.
                        </p>
                        <button
                            type="button"
                            className={primary}
                            disabled={verification.processing}
                            onClick={() => verification.patch(endpoint + '/payment', { preserveScroll: true })}
                        >
                            Verifikasi pembayaran
                        </button>
                        <Errors errors={verification.errors} />
                    </div>
                )}
            {booking.late_fee_amount > 0 && (
                <section
                    aria-label="Denda keterlambatan"
                    className="grid gap-3 rounded-xl border border-line bg-night p-4"
                >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                            <h3 className="font-bold">Denda keterlambatan</h3>
                            <p className="mt-1 text-xs text-muted">
                                Tarif {booking.late_fee_rate}% per {booking.rental_unit} ·{' '}
                                {unpaidLateFee ? 'Belum dibayar' : 'Lunas'}
                            </p>
                        </div>
                        <strong className={unpaidLateFee ? 'text-amber-300' : 'text-lime'}>
                            {money.format(booking.late_fee_amount)}
                        </strong>
                    </div>
                    {unpaidLateFee &&
                        (customer ? (
                            <p className="text-sm text-muted">Bayar denda tunai di {booking.branch}.</p>
                        ) : (
                            <CashReceiptForm
                                endpoint={endpoint + '/late-fee-receipt'}
                                amount={booking.late_fee_amount}
                                label="Catat pembayaran denda"
                            />
                        ))}
                </section>
            )}
            {booking.late_fee_rate > 0 && booking.status === 'in_use' && (
                <p className="text-sm text-muted">
                    Saat pengembalian dicatat, keterlambatan dikenai {booking.late_fee_rate}% dari tarif per{' '}
                    {booking.rental_unit} untuk setiap {booking.rental_unit} yang terlewati.
                </p>
            )}
            {collateral.length > 0 && (
                <section
                    aria-label="Jaminan tercatat"
                    className="grid gap-2 rounded-xl border border-line bg-night p-4"
                >
                    <h3 className="text-sm font-bold">Jaminan tercatat</h3>
                    <ul className="flex flex-wrap gap-2">
                        {collateral.map((label) => (
                            <li
                                key={label}
                                className="rounded-lg bg-lime/10 px-2.5 py-1.5 text-sm break-words text-lime"
                            >
                                {label}
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            {!customer &&
                !unpaidLateFee &&
                handover &&
                (waitingForPickupPayment ? (
                    <p className="text-sm text-amber-200">
                        {booking.qris_status === 'review'
                            ? 'Finance sedang memeriksa pembayaran QRIS.'
                            : 'Catat pelunasan di cabang sebelum serah terima.'}
                    </p>
                ) : (
                    <HandoverForm
                        key={handover.action}
                        endpoint={endpoint}
                        next={handover}
                        onStartingRental={setStartingRental}
                        onRentalStarted={onRentalStarted}
                    />
                ))}
            {(customer || booking.can_record_cash) && canDownloadInvoice(booking) && (
                <a href={endpoint + '/invoice.pdf'} className={secondary}>
                    Unduh invoice PDF
                </a>
            )}
            {booking.status === 'completed' && customer && !booking.reviewed && <ReviewForm endpoint={endpoint} />}
        </div>
    );
}

function PaymentForm({ booking, endpoint }: { booking: BookingRow; endpoint: string }) {
    const form = useForm({
        method: booking.payment_method ?? 'transfer_bank',
        reference: booking.payment_reference ?? '',
    });
    return (
        <form
            className="grid gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                form.post(endpoint + '/payment', { preserveScroll: true });
            }}
        >
            <p className="text-sm leading-relaxed text-muted">
                Setelah membayar lewat kanal yang diberikan pengelola cabang, masukkan referensinya untuk diverifikasi.
            </p>
            {booking.payment_rejection && (
                <div className="rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-200">
                    <p className="font-bold">Perbaiki referensi pembayaran</p>
                    <p className="mt-1 wrap-break-word">{booking.payment_rejection}</p>
                </div>
            )}
            <label className="grid gap-1.5 text-sm font-semibold">
                Metode pembayaran
                <select
                    className={field}
                    value={form.data.method}
                    onChange={(event) => form.setData('method', event.target.value)}
                >
                    {Object.entries(paymentMethods)
                        .filter(([key]) => key !== 'qris' || booking.payment_method === 'qris')
                        .map(([key, label]) => (
                            <option value={key} key={key}>
                                {label}
                            </option>
                        ))}
                </select>
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
                Referensi pembayaran
                <input
                    className={field}
                    maxLength={120}
                    required
                    value={form.data.reference}
                    onChange={(event) => form.setData('reference', event.target.value)}
                />
            </label>
            <Errors errors={form.errors} />
            <button type="submit" disabled={form.processing} className={primary}>
                {booking.payment_reference ? 'Perbarui referensi' : 'Kirim referensi'}
            </button>
        </form>
    );
}

const collateralOptions = [
    { kind: 'ktp', label: 'KTP' },
    { kind: 'ktm', label: 'KTM' },
    { kind: 'sim', label: 'SIM' },
    { kind: 'other', label: 'Lainnya' },
] as const;

function HandoverForm({
    endpoint,
    next,
    onStartingRental,
    onRentalStarted,
}: {
    endpoint: string;
    next: { action: string; label: string; notes: boolean };
    onStartingRental: (pending: boolean) => void;
    onRentalStarted: () => void;
}) {
    const form = useForm({
        action: next.action,
        notes: '',
        collateral: [] as string[],
        other_collateral: '',
        photo: '',
        units: [] as number[],
    });
    return (
        <form
            className="grid gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                form.post(endpoint + '/handover', {
                    preserveScroll: true,
                    ...(next.action === 'start'
                        ? {
                              onStart: () => onStartingRental(true),
                              onSuccess: onRentalStarted,
                              onFinish: () => onStartingRental(false),
                          }
                        : {}),
                });
            }}
        >
            {next.notes && (
                <>
                    <UnitScan units={form.data.units} onChange={(ids) => form.setData('units', ids)} />
                    <CameraInput photo label="Foto kondisi barang" onRead={(value) => form.setData('photo', value)} />
                    {form.data.photo && (
                        <div>
                            <img src={form.data.photo} alt="Pratinjau kondisi" className="max-h-40 rounded-xl" />
                            <button
                                type="button"
                                className="text-sm text-muted"
                                onClick={() => form.setData('photo', '')}
                            >
                                Hapus foto
                            </button>
                        </div>
                    )}
                </>
            )}
            {next.notes && (
                <label className="grid gap-1.5 text-sm font-semibold">
                    {next.action === 'pickup' ? 'Kondisi awal barang' : 'Kondisi akhir, kerusakan, atau keterlambatan'}
                    <textarea
                        className={field}
                        required
                        maxLength={500}
                        value={form.data.notes}
                        onChange={(event) => form.setData('notes', event.target.value)}
                    />
                </label>
            )}
            {next.action === 'pickup' && (
                <fieldset className="grid gap-3 rounded-xl border border-line bg-night p-3">
                    <legend className="px-1 text-sm font-bold">
                        Jaminan yang diterima <span className="font-normal text-muted">(opsional)</span>
                    </legend>
                    <div className="grid grid-cols-2 gap-2">
                        {collateralOptions.map(({ kind, label }) => (
                            <label
                                key={kind}
                                className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 text-sm font-semibold has-checked:border-lime/55 has-checked:bg-lime/8"
                            >
                                <input
                                    type="checkbox"
                                    className="size-4 shrink-0 accent-lime"
                                    checked={form.data.collateral.includes(kind)}
                                    onChange={(event) => {
                                        const checked = event.target.checked;
                                        form.setData(
                                            'collateral',
                                            checked
                                                ? [...form.data.collateral, kind]
                                                : form.data.collateral.filter((selected) => selected !== kind),
                                        );
                                        form.clearErrors('collateral', 'other_collateral');
                                    }}
                                />
                                {label}
                            </label>
                        ))}
                    </div>
                    {form.data.collateral.includes('other') && (
                        <label className="grid gap-1.5 text-sm font-semibold">
                            Jenis jaminan lainnya
                            <input
                                type="text"
                                className={field}
                                maxLength={60}
                                placeholder="Misalnya kartu pelajar"
                                value={form.data.other_collateral}
                                onChange={(event) => {
                                    form.setData('other_collateral', event.target.value);
                                    form.clearErrors('other_collateral');
                                }}
                            />
                        </label>
                    )}
                </fieldset>
            )}
            <Errors errors={form.errors} />
            <button type="submit" disabled={form.processing} className={primary}>
                {form.processing ? 'Menyimpan…' : next.label}
            </button>
        </form>
    );
}

function ReviewForm({ endpoint }: { endpoint: string }) {
    const form = useForm({ rating: 5, comment: '' });
    return (
        <form
            className="grid gap-3"
            onSubmit={(event) => {
                event.preventDefault();
                form.post(endpoint + '/review', { preserveScroll: true });
            }}
        >
            <label className="grid gap-1.5 text-sm font-semibold">
                Rating
                <select
                    className={field}
                    value={form.data.rating}
                    onChange={(event) => form.setData('rating', Number(event.target.value))}
                >
                    {[5, 4, 3, 2, 1].map((rating) => (
                        <option key={rating} value={rating}>
                            {rating} dari 5
                        </option>
                    ))}
                </select>
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
                Ulasan
                <textarea
                    className={field}
                    maxLength={500}
                    value={form.data.comment}
                    onChange={(event) => form.setData('comment', event.target.value)}
                />
            </label>
            <Errors errors={form.errors} />
            <button type="submit" disabled={form.processing} className={primary}>
                Simpan ulasan
            </button>
        </form>
    );
}
