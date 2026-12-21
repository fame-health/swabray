import { useForm, usePage } from '@inertiajs/react';
import { useRef, useState, type FormEvent } from 'react';
import { formatTime } from './catalog';
import { Dialog, Errors, field, Icon, primary, secondary } from './ui';

export interface Voucher {
    id: number;
    code: string;
    discount_percent: number;
    active: boolean;
    expires_at: number | null;
}

const endpoint = '/admin/settings/vouchers';
const rowAction = secondary + ' px-3 py-1.5';

export function VoucherSettings({ vouchers, now }: { vouchers: Voucher[]; now: number }) {
    const { generated_voucher, voucher_notice } = usePage().flash;
    const [editor, setEditor] = useState<Voucher | 'new' | null>(null);
    const [deleting, setDeleting] = useState<Voucher | null>(null);
    const [copyNotice, setCopyNotice] = useState('');
    const notice =
        copyNotice ||
        (typeof generated_voucher === 'string'
            ? `Voucher ${generated_voucher} berhasil dibuat.`
            : typeof voucher_notice === 'string'
              ? voucher_notice
              : '');

    async function copy(code: string) {
        try {
            await navigator.clipboard.writeText(code);
            setCopyNotice(`Kode ${code} disalin.`);
        } catch {
            setCopyNotice(`Pilih teks kode ${code} untuk menyalinnya.`);
        }
    }

    return (
        <section aria-labelledby="voucher-settings" className="min-w-0 rounded-2xl border border-line bg-panel">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line p-4 sm:p-5">
                <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
                        <Icon name="ticket" />
                    </span>
                    <div>
                        <h2 id="voucher-settings" className="text-lg font-bold tracking-tight">
                            Voucher
                        </h2>
                        <p className="mt-1 text-sm text-muted">Pelanggan bisa memasukkan kode aktif saat booking.</p>
                    </div>
                </div>
                <button
                    type="button"
                    className={primary + ' w-full sm:w-auto'}
                    onClick={() => {
                        setCopyNotice('');
                        setEditor('new');
                    }}
                >
                    Buat voucher
                </button>
            </div>
            {notice && (
                <p
                    role="status"
                    className="flex items-center gap-2 border-b border-line px-4 py-3 text-sm text-lime sm:px-5"
                >
                    <Icon name="check" className="size-4 shrink-0" /> {notice}
                </p>
            )}
            {vouchers.length ? (
                <ul aria-label="Daftar voucher" className="divide-y divide-line">
                    {vouchers.map((voucher) => {
                        const end = typeof voucher.expires_at === 'number' ? voucher.expires_at : null;
                        const expired = end !== null && end <= now;
                        const valid = voucher.active && !expired;
                        const remaining = end === null ? null : Math.ceil((end - now) / 86_400_000);

                        return (
                            <li
                                key={voucher.id}
                                className="grid min-w-0 gap-3 px-4 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-center sm:gap-4 sm:px-5"
                            >
                                <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-2">
                                        <code className="text-sm font-bold break-all select-all">{voucher.code}</code>
                                        <span
                                            className={
                                                'rounded-full px-2.5 py-1 text-xs font-semibold ' +
                                                (valid ? 'bg-lime/10 text-lime' : 'bg-line text-muted')
                                            }
                                        >
                                            {expired ? 'Kedaluwarsa' : voucher.active ? 'Aktif' : 'Nonaktif'}
                                        </span>
                                    </div>
                                    <p className="mt-1 text-sm text-muted">Diskon {voucher.discount_percent}%</p>
                                </div>
                                <div className="min-w-0 text-xs leading-relaxed text-muted">
                                    {end === null ? (
                                        'Tanpa batas waktu'
                                    ) : (
                                        <>
                                            <p className="font-semibold text-white">{formatTime(end)}</p>
                                            <p>{expired ? 'Masa berlaku berakhir' : `Sisa ${remaining} hari`}</p>
                                        </>
                                    )}
                                </div>
                                <div className="flex flex-wrap gap-2 sm:justify-end">
                                    <button
                                        type="button"
                                        className={rowAction}
                                        aria-label={'Salin kode ' + voucher.code}
                                        onClick={() => copy(voucher.code)}
                                    >
                                        Salin
                                    </button>
                                    <button
                                        type="button"
                                        className={rowAction}
                                        aria-label={'Ubah voucher ' + voucher.code}
                                        onClick={() => {
                                            setCopyNotice('');
                                            setEditor(voucher);
                                        }}
                                    >
                                        Ubah
                                    </button>
                                    <button
                                        type="button"
                                        className={rowAction + ' text-red-300 hover:border-red-400/60'}
                                        aria-label={'Hapus voucher ' + voucher.code}
                                        onClick={() => {
                                            setCopyNotice('');
                                            setDeleting(voucher);
                                        }}
                                    >
                                        Hapus
                                    </button>
                                </div>
                            </li>
                        );
                    })}
                </ul>
            ) : (
                <p className="p-5 text-sm text-muted">Belum ada voucher.</p>
            )}
            {editor && <VoucherEditor voucher={editor === 'new' ? null : editor} onClose={() => setEditor(null)} />}
            {deleting && <DeleteVoucher voucher={deleting} onClose={() => setDeleting(null)} />}
        </section>
    );
}

function VoucherEditor({ voucher, onClose }: { voucher: Voucher | null; onClose: () => void }) {
    const [mode, setMode] = useState<'automatic' | 'custom'>(voucher ? 'custom' : 'automatic');
    const requestId = useRef('');
    const form = useForm({
        code: voucher?.code ?? '',
        discount_percent: voucher ? String(voucher.discount_percent) : '',
        duration_days: voucher ? '' : '30',
        active: voucher?.active ?? true,
        request_id: '',
    });

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!voucher) requestId.current ||= crypto.randomUUID();
        form.transform(({ code, discount_percent, duration_days, active }) => ({
            code: mode === 'custom' ? code.trim().toUpperCase() : null,
            discount_percent: Number(discount_percent),
            duration_days: duration_days ? Number(duration_days) : null,
            active,
            request_id: requestId.current,
        }));
        if (voucher) {
            form.patch(`${endpoint}/${voucher.id}`, { preserveScroll: true, onSuccess: onClose });
        } else {
            form.post(endpoint, {
                preserveScroll: true,
                onSuccess: onClose,
                onError: (errors) => {
                    if (errors.request_id) requestId.current = '';
                },
            });
        }
    }

    return (
        <Dialog title={voucher ? 'Ubah voucher' : 'Buat voucher'} busy={form.processing} onClose={onClose}>
            <form className="grid gap-4" onSubmit={submit}>
                {!voucher && (
                    <fieldset className="grid grid-cols-2 gap-2">
                        <legend className="mb-2 text-sm font-semibold">Jenis kode</legend>
                        {(
                            [
                                { value: 'automatic', label: 'Otomatis' },
                                { value: 'custom', label: 'Kode sendiri' },
                            ] as const
                        ).map(({ value, label }) => (
                            <label
                                key={value}
                                className={
                                    'flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border px-3 text-sm font-semibold ' +
                                    (mode === value
                                        ? 'border-lime/45 bg-lime/10 text-lime'
                                        : 'border-line bg-night text-muted')
                                }
                            >
                                <input
                                    type="radio"
                                    name="voucher-mode"
                                    checked={mode === value}
                                    className="accent-lime"
                                    onChange={() => setMode(value)}
                                />
                                {label}
                            </label>
                        ))}
                    </fieldset>
                )}
                {mode === 'custom' && (
                    <label className="grid gap-2 text-sm font-semibold">
                        Kode voucher
                        <input
                            className={field + ' uppercase'}
                            required
                            minLength={3}
                            maxLength={20}
                            pattern="[A-Za-z0-9](?:[A-Za-z0-9_]|-){2,19}"
                            placeholder="HEMAT20"
                            value={form.data.code}
                            onChange={(event) => form.setData('code', event.target.value)}
                        />
                        <span className="text-xs font-normal text-muted">
                            3–20 karakter. Gunakan huruf, angka, tanda hubung, atau garis bawah.
                        </span>
                    </label>
                )}
                <div className="grid grid-cols-2 gap-3">
                    <label className="grid content-start gap-2 text-sm font-semibold">
                        Diskon (%)
                        <input
                            className={field}
                            type="number"
                            min="1"
                            max="99"
                            step="1"
                            required
                            placeholder="1–99"
                            value={form.data.discount_percent}
                            onChange={(event) => form.setData('discount_percent', event.target.value)}
                        />
                    </label>
                    <label className="grid content-start gap-2 text-sm font-semibold">
                        {voucher ? 'Masa aktif baru' : 'Masa aktif (hari)'}
                        <input
                            className={field}
                            type="number"
                            min="1"
                            max="365"
                            step="1"
                            required={!voucher}
                            placeholder="1–365 hari"
                            value={form.data.duration_days}
                            onChange={(event) => form.setData('duration_days', event.target.value)}
                        />
                    </label>
                </div>
                {voucher && (
                    <>
                        <p className="text-xs leading-relaxed text-muted">
                            Kosongkan masa aktif baru untuk mempertahankan tanggal yang ada. Jika diisi, hitungan hari
                            dimulai saat perubahan disimpan.
                        </p>
                        <label className="flex min-h-10 items-center gap-2 text-sm font-semibold">
                            <input
                                type="checkbox"
                                className="size-4 accent-lime"
                                checked={form.data.active}
                                onChange={(event) => form.setData('active', event.target.checked)}
                            />
                            Voucher aktif
                        </label>
                    </>
                )}
                <Errors errors={form.errors} />
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={secondary} onClick={onClose} disabled={form.processing}>
                        Batal
                    </button>
                    <button type="submit" className={primary} disabled={form.processing}>
                        {form.processing ? 'Menyimpan…' : voucher ? 'Simpan perubahan' : 'Buat voucher'}
                    </button>
                </div>
            </form>
        </Dialog>
    );
}

function DeleteVoucher({ voucher, onClose }: { voucher: Voucher; onClose: () => void }) {
    const form = useForm({});
    return (
        <Dialog title="Hapus voucher" busy={form.processing} onClose={onClose}>
            <div className="grid gap-4">
                <p className="text-sm leading-relaxed text-muted">
                    Kode <strong className="break-all text-white">{voucher.code}</strong> akan dihapus dari daftar dan
                    berhenti berlaku untuk booking baru. Diskon pada booking terdahulu tetap tercatat.
                </p>
                <Errors errors={form.errors} />
                <div className="grid grid-cols-2 gap-2">
                    <button type="button" className={secondary} onClick={onClose} disabled={form.processing}>
                        Batal
                    </button>
                    <button
                        type="button"
                        className="min-h-11 rounded-xl border border-red-400/40 bg-red-400/15 px-3 text-sm font-bold text-red-200 hover:bg-red-400/25 disabled:opacity-50"
                        onClick={() =>
                            form.delete(`${endpoint}/${voucher.id}`, { preserveScroll: true, onSuccess: onClose })
                        }
                        disabled={form.processing}
                    >
                        {form.processing ? 'Menghapus…' : 'Hapus voucher'}
                    </button>
                </div>
            </div>
        </Dialog>
    );
}
