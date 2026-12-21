import { useForm } from '@inertiajs/react';
import { useRef, useState, type FormEvent } from 'react';
import { CashReceiptForm } from '../booking/CashReceiptForm';
import { formatTime, money, paymentMethods } from '../booking/catalog';
import type { Branch } from '../booking/database';
import { Dialog, Errors, field, Icon, primary, secondary } from '../booking/ui';

export const expenseCategories = {
    operasional: 'Operasional',
    perawatan: 'Perawatan',
    transportasi: 'Transportasi',
    pemasaran: 'Pemasaran',
    lainnya: 'Lainnya',
};

export interface OpenPayment {
    id: number;
    product: string;
    customer: string;
    branch: string;
    amount: number;
    payment_due_at: number;
    method: string | null;
    reference: string | null;
    submitted_at: number | null;
    rejection_reason: string | null;
    stage: 'waiting' | 'review' | 'revision' | 'cash' | 'late_fee';
}

export function methodLabel(method: string) {
    if (method === 'cash') return 'Tunai di cabang';
    return paymentMethods[method as keyof typeof paymentMethods] ?? method;
}

export function ReviewPaymentDialog({
    payment,
    endpoint,
    cashEndpoint,
    close,
}: {
    payment: OpenPayment;
    endpoint: string;
    cashEndpoint: string;
    close: () => void;
}) {
    const revisable = payment.submitted_at !== null && !payment.rejection_reason;
    const [revision, setRevision] = useState(false);
    const form = useForm({ submitted_at: payment.submitted_at, decision: 'verify', reason: '' });

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        form.transform((data) => ({ ...data, decision: revision ? 'revise' : 'verify' }));
        form.patch(endpoint, { preserveScroll: true, onSuccess: close });
    }

    return (
        <Dialog title={'Pembayaran SB-' + payment.id} onClose={close} busy={form.processing}>
            <div className="rounded-xl border border-line bg-night p-4">
                <p className="font-bold">{payment.product}</p>
                <p className="mt-1 text-sm text-muted">
                    {payment.customer} · {payment.branch}
                </p>
                <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                    <div>
                        <dt className="text-muted">Total tagihan</dt>
                        <dd className="mt-1 font-bold text-lime">{money.format(payment.amount)}</dd>
                    </div>
                    <div>
                        <dt className="text-muted">Metode</dt>
                        <dd className="mt-1 font-semibold">
                            {payment.method ? methodLabel(payment.method) : 'Belum dipilih'}
                        </dd>
                    </div>
                    <div className="col-span-2">
                        <dt className="text-muted">Referensi</dt>
                        <dd className="mt-1 font-mono wrap-break-word">{payment.reference ?? 'Belum dikirim'}</dd>
                    </div>
                    <div className="col-span-2">
                        <dt className="text-muted">
                            {payment.stage === 'cash' ? 'Jadwal ke cabang' : 'Batas konfirmasi'}
                        </dt>
                        <dd className="mt-1">{formatTime(payment.payment_due_at)}</dd>
                    </div>
                </dl>
            </div>
            {payment.stage === 'cash' && (
                <div className="mt-4">
                    <CashReceiptForm endpoint={cashEndpoint} amount={payment.amount} fromFinance done={close} />
                </div>
            )}
            {payment.rejection_reason && (
                <p className="mt-4 rounded-xl border border-amber-400/25 bg-amber-400/10 p-3 text-sm text-amber-200">
                    <strong className="block">Menunggu revisi pelanggan</strong>
                    {payment.rejection_reason}
                </p>
            )}
            {revisable && (
                <form onSubmit={submit} className="mt-4 grid gap-3">
                    {revision ? (
                        <label className="grid gap-1.5 text-sm font-semibold">
                            Alasan revisi
                            <textarea
                                className={field}
                                rows={3}
                                required
                                maxLength={240}
                                value={form.data.reason}
                                placeholder="Nomor referensi belum cocok dengan mutasi bank"
                                onChange={(event) => form.setData('reason', event.target.value)}
                            />
                        </label>
                    ) : (
                        <p className="text-sm text-muted">
                            Cocokkan nominal dan referensi dengan mutasi pembayaran cabang sebelum verifikasi.
                        </p>
                    )}
                    <Errors errors={form.errors} />
                    <div className="flex flex-wrap gap-2">
                        <button className={primary} type="submit" disabled={form.processing}>
                            {revision ? 'Kirim permintaan revisi' : 'Verifikasi pembayaran'}
                        </button>
                        <button
                            className={secondary}
                            type="button"
                            disabled={form.processing}
                            onClick={() => {
                                form.clearErrors();
                                setRevision(!revision);
                            }}
                        >
                            {revision ? 'Kembali' : 'Minta revisi'}
                        </button>
                    </div>
                </form>
            )}
        </Dialog>
    );
}

export function ExpenseDialog({
    endpoint,
    branches,
    branch,
    date,
    today,
    close,
}: {
    endpoint: string;
    branches: Branch[];
    branch: number | null;
    date: string;
    today: string;
    close: () => void;
}) {
    const request = useRef('');
    const form = useForm({
        spent_on: date,
        branch_id: branch?.toString() ?? '',
        category: 'operasional',
        amount: '',
        description: '',
    });

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        request.current ||= crypto.randomUUID();
        form.transform((data) => ({
            ...data,
            request_id: request.current,
            branch_id: data.branch_id ? Number(data.branch_id) : null,
            amount: Number(data.amount),
        }));
        form.post(endpoint, { preserveScroll: true, onSuccess: close });
    }

    return (
        <Dialog title="Catat pengeluaran" onClose={close} busy={form.processing}>
            <form onSubmit={submit} className="grid gap-4">
                <div className="grid gap-3 min-[420px]:grid-cols-2">
                    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                        Tanggal pengeluaran
                        <input
                            type="date"
                            required
                            className={field}
                            max={today}
                            value={form.data.spent_on}
                            onChange={(event) => form.setData('spent_on', event.target.value)}
                        />
                    </label>
                    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                        Jumlah (Rp)
                        <input
                            type="number"
                            inputMode="numeric"
                            min="1"
                            max="1000000000000"
                            step="1"
                            required
                            className={field}
                            placeholder="Contoh 150000"
                            value={form.data.amount}
                            onChange={(event) => form.setData('amount', event.target.value)}
                        />
                    </label>
                    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                        Cabang
                        <select
                            className={field}
                            value={form.data.branch_id}
                            onChange={(event) => form.setData('branch_id', event.target.value)}
                        >
                            <option value="">Pusat</option>
                            {branches.map(({ id, name }) => (
                                <option key={id} value={id}>
                                    {name}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label className="grid min-w-0 gap-1.5 text-sm font-semibold">
                        Kategori
                        <select
                            className={field}
                            value={form.data.category}
                            onChange={(event) => form.setData('category', event.target.value)}
                        >
                            {Object.entries(expenseCategories).map(([key, label]) => (
                                <option key={key} value={key}>
                                    {label}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Keterangan
                    <textarea
                        className={field}
                        rows={3}
                        maxLength={200}
                        required
                        value={form.data.description}
                        placeholder="Servis kamera cabang Bandung"
                        onChange={(event) => form.setData('description', event.target.value)}
                    />
                </label>
                <Errors errors={form.errors} />
                <button className={primary} type="submit" disabled={form.processing}>
                    {form.processing ? 'Menyimpan…' : 'Simpan pengeluaran'} <Icon name="check" className="size-4" />
                </button>
            </form>
        </Dialog>
    );
}

export function VoidExpenseDialog({ id, endpoint, close }: { id: number; endpoint: string; close: () => void }) {
    const form = useForm({ reason: '' });
    return (
        <Dialog title={'Batalkan pengeluaran EXP-' + id} onClose={close} busy={form.processing}>
            <form
                className="grid gap-4"
                onSubmit={(event) => {
                    event.preventDefault();
                    form.patch(endpoint, { preserveScroll: true, onSuccess: close });
                }}
            >
                <p className="text-sm text-muted">
                    Pengeluaran dikurangi dari total kas keluar. Catatan dan alasan tetap tersimpan di riwayat.
                </p>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Alasan pembatalan
                    <textarea
                        className={field}
                        rows={3}
                        required
                        maxLength={240}
                        value={form.data.reason}
                        onChange={(event) => form.setData('reason', event.target.value)}
                    />
                </label>
                <Errors errors={form.errors} />
                <button
                    className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-2.5 text-sm font-bold text-red-200 hover:bg-red-400/20 disabled:opacity-50"
                    type="submit"
                    disabled={form.processing}
                >
                    Batalkan pengeluaran
                </button>
            </form>
        </Dialog>
    );
}
