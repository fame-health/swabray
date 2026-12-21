import type { UseFormSubmitOptions } from '@inertiajs/core';
import { useForm } from '@inertiajs/react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { money, startTime, today } from './catalog';
import { Availability, lastDay, useAvailability } from './Availability';
import type { BookingSettings, InventoryProduct } from './database';
import { Errors, field, Icon, primary } from './ui';

type VoucherPreview = {
    code: string;
    discount_percent?: number;
    message?: string;
    unavailable?: boolean;
};

export type BookingSlot = { time: string; duration: string; quantity: string };

export function useBookingDraft(
    inventory: InventoryProduct[],
    selected: string,
    date: string,
    settings: BookingSettings,
    walkIn = false,
    slot?: BookingSlot,
) {
    const requestId = useRef('');
    const currentDate = today();
    const defaultDate =
        startTime(currentDate, '09:00') > Date.now()
            ? currentDate
            : new Date(Date.parse(currentDate) + 86_400_000).toISOString().slice(0, 10);
    const defaultProduct =
        inventory.find((entry) => entry.slug === selected) ??
        inventory.find((entry) => entry.active && !entry.maintenance && entry.stock > 0);
    const form = useForm({
        product: defaultProduct?.slug ?? '',
        date: date && date >= currentDate && date <= lastDay() ? date : defaultDate,
        extras: [] as number[],
        bundle: null as number | null,
        points: '0',
        zone: null as number | null,
        address: '',
        expected_amount: null as number | null,
        time: slot?.time ?? '09:00',
        duration: slot?.duration ?? '1',
        quantity: slot?.quantity ?? '1',
        voucher: '',
        payment_option: walkIn ? 'cash' : '',
        customer_name: '',
        customer_phone: '',
        start_now: walkIn,
    });

    function submit(path: string, options: UseFormSubmitOptions, catalogDate?: string | null) {
        requestId.current ||= crypto.randomUUID();
        form.transform(
            ({
                product,
                date,
                time,
                duration,
                quantity,
                voucher,
                payment_option,
                customer_name,
                customer_phone,
                start_now,
                extras,
                bundle,
                points,
                zone,
                address,
                expected_amount,
            }) => ({
                product,
                request_id: requestId.current,
                extras,
                bundle,
                zone,
                address: zone ? address : null,
                points: Number(points),
                expected_amount,
                starts_at: walkIn && start_now ? Date.now() : startTime(date, time),
                duration: Number(duration),
                quantity: Number(quantity),
                voucher: voucher.trim() || null,
                payment_option: payment_option === 'qris_full' ? 'qris' : payment_option,
                pay_in_full: walkIn && payment_option === 'qris_full',
                ...settings,
                customer_name: walkIn ? customer_name : null,
                customer_phone: walkIn ? customer_phone : null,
                start_now: walkIn && start_now,
                catalog_date: catalogDate,
            }),
        );
        form.post(path, { preserveScroll: true, ...options });
    }

    return { form, submit };
}

export function BookingFields({
    inventory,
    form,
    settings,
    fixedProduct,
    walkIn = false,
    submitLabel,
    customer = !walkIn,
    onSubmit,
}: {
    inventory: InventoryProduct[];
    form: ReturnType<typeof useBookingDraft>['form'];
    settings: BookingSettings;
    fixedProduct?: boolean;
    walkIn?: boolean;
    submitLabel?: string;
    customer?: boolean;
    onSubmit: () => void;
}) {
    const product = inventory.find((entry) => entry.slug === form.data.product);
    const available = product && product.active && !product.maintenance && product.stock > 0;
    const startsNow = walkIn && form.data.start_now;
    const paymentMessage = useId();
    const voucherMessageId = useId();
    const voucherDetails = useRef<HTMLDetailsElement>(null);
    const voucherInput = useRef<HTMLInputElement>(null);
    const [preview, setPreview] = useState<VoucherPreview | null>(null);
    const [checkAttempt, setCheckAttempt] = useState(0);
    const { payment_option: paymentError, voucher: voucherError, ...otherErrors } = form.errors;
    const voucherCode = form.data.voucher.trim();
    const voucherResult = preview?.code === voucherCode ? preview : null;
    const voucherTooLong = voucherCode.length > 20;
    const voucherPercent = voucherError ? 0 : (voucherResult?.discount_percent ?? 0);
    const voucherInvalid = Boolean(
        voucherError || voucherTooLong || (voucherResult?.message && !voucherResult.unavailable),
    );
    const calendar = useAvailability(form, product);
    const options = calendar.quote?.options;
    const price = options?.price ?? product?.price ?? 0;
    const lines = options?.extras.filter((e) => form.data.extras.includes(e.id)) ?? [];
    const selectedZone = options?.zones.find((z) => z.id === form.data.zone);
    const shipping = selectedZone ? selectedZone.km * selectedZone.per_km : 0;
    const bundle = options?.bundles.find((b) => b.id === form.data.bundle);
    const estimate =
        (price * Number(form.data.quantity) + lines.reduce((sum, item) => sum + item.price, 0)) *
        Number(form.data.duration);
    const discount = Math.floor((estimate * (bundle?.percent ?? voucherPercent)) / 100);
    const redeemed = Number(form.data.points) * 100;
    const total = estimate - discount - redeemed + shipping;
    const ready =
        available &&
        (calendar.selected ?? -1) >= +form.data.quantity &&
        lines.length === form.data.extras.length &&
        (!form.data.zone || selectedZone) &&
        (!form.data.bundle || bundle) &&
        estimate - discount > redeemed;
    const { setData } = form;
    useEffect(() => {
        if (ready && form.data.expected_amount !== total) setData('expected_amount', total);
    }, [ready, total, setData, form.data.expected_amount]);
    const deposit = Math.ceil((total * settings.deposit_rate) / 100);
    const voucherMessage =
        voucherError ||
        (voucherTooLong
            ? 'Kode voucher terlalu panjang. Cek kodenya, atau hapus untuk lanjut.'
            : voucherResult?.message);
    const action =
        submitLabel ?? (form.data.payment_option.startsWith('qris') ? 'Buat booking dan tampilkan QR' : 'Buat booking');
    const paymentOptions = [
        {
            value: 'qris',
            label: `QRIS · DP ${settings.deposit_rate}%`,
            description:
                settings.deposit_rate === 100
                    ? 'Bayar seluruh biaya sewa melalui QRIS.'
                    : 'Bayar DP sekarang. Lunasi sisanya secara tunai di cabang.',
        },
        ...(walkIn
            ? [
                  {
                      value: 'qris_full',
                      label: 'QRIS · Bayar lunas',
                      description: 'Bayar seluruh biaya sewa melalui satu kode QR.',
                  },
              ]
            : []),
        {
            value: 'cash',
            label: 'Tunai di cabang',
            description: 'Bayar total sewa di kasir cabang.',
        },
    ];

    useEffect(() => {
        if (!voucherCode || voucherTooLong) return;

        const controller = new AbortController();
        let disposed = false;
        async function checkVoucher() {
            const timeout = window.setTimeout(() => controller.abort(), 8000);
            try {
                const response = await fetch(
                    `/catalog/vouchers/preview?${new URLSearchParams({ code: voucherCode })}`,
                    {
                        headers: { Accept: 'application/json' },
                        cache: 'no-store',
                        signal: controller.signal,
                    },
                );
                if (!response.ok) throw new Error('Voucher preview failed');
                const result = (await response.json()) as Pick<VoucherPreview, 'discount_percent' | 'message'>;
                if (!disposed) setPreview({ code: voucherCode, ...result });
            } catch {
                if (!disposed) {
                    setPreview({
                        code: voucherCode,
                        message: 'Voucher belum bisa dicek. Coba lagi, atau hapus kode untuk lanjut.',
                        unavailable: true,
                    });
                }
            } finally {
                window.clearTimeout(timeout);
            }
        }
        const timer = window.setTimeout(() => void checkVoucher(), 250);
        return () => {
            disposed = true;
            window.clearTimeout(timer);
            controller.abort();
        };
    }, [voucherCode, voucherTooLong, checkAttempt]);

    function changeVoucher(value: string) {
        if (value.trim() !== voucherCode) setPreview(null);
        form.clearErrors('voucher');
        form.setData('voucher', value);
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (voucherCode && !voucherPercent) {
            if (voucherDetails.current) voucherDetails.current.open = true;
            voucherInput.current?.focus();
            return;
        }
        if (!ready || total !== form.data.expected_amount) return;
        form.clearErrors();
        if (!startsNow && startTime(form.data.date, form.data.time) <= Date.now()) {
            form.setError('date', 'Pilih tanggal dan jam mulai yang masih akan datang.');
            return;
        }
        if (!form.data.payment_option) {
            form.setError('payment_option', 'Pilih QRIS atau Tunai di cabang untuk melanjutkan.');
            event.currentTarget.querySelector<HTMLInputElement>('input[name=payment_option]')?.focus();
            return;
        }
        onSubmit();
    }

    return (
        <form onSubmit={submit} className="grid min-w-0 grid-cols-1 gap-4">
            {walkIn && (
                <div className="grid gap-3">
                    <label className="grid gap-1.5 text-sm font-semibold">
                        Nama pelanggan
                        <input
                            className={field}
                            required
                            maxLength={80}
                            value={form.data.customer_name}
                            onChange={(event) => form.setData('customer_name', event.target.value)}
                        />
                    </label>
                    <label className="grid gap-1.5 text-sm font-semibold">
                        Nomor telepon (opsional)
                        <input
                            className={field}
                            type="tel"
                            maxLength={40}
                            value={form.data.customer_phone}
                            onChange={(event) => form.setData('customer_phone', event.target.value)}
                        />
                    </label>
                    <label className="flex items-center gap-2 text-sm font-semibold">
                        <input
                            className="size-4 accent-lime"
                            type="checkbox"
                            checked={form.data.start_now}
                            onChange={(event) => form.setData('start_now', event.target.checked)}
                        />{' '}
                        Mulai sewa sekarang
                    </label>
                </div>
            )}
            {!fixedProduct && (
                <label className="grid gap-1.5 text-sm font-semibold">
                    Barang atau ruang
                    <select
                        className={field}
                        value={form.data.product}
                        required
                        onChange={(event) => form.setData('product', event.target.value)}
                    >
                        {inventory.map((entry) => (
                            <option key={entry.id} value={entry.slug}>
                                {entry.name} · {entry.branch}
                            </option>
                        ))}
                    </select>
                </label>
            )}
            {product && (
                <div className="rounded-xl border border-line bg-night p-3 text-sm text-muted">
                    {fixedProduct && (
                        <p className="mb-1 font-semibold text-white">
                            {product.name} · {product.branch}
                        </p>
                    )}
                    <p>
                        {fixedProduct
                            ? `${product.branch} · ${product.location}`
                            : `${product.location} · ${product.city}`}
                    </p>
                    {product.vendor && <p>Mitra · {product.vendor}</p>}
                    <p className="mt-1 text-lime">
                        {money.format(price)} / {product.unit}
                        {price !== product.price ? ' · Tarif khusus' : ''}
                    </p>
                </div>
            )}
            <div className="grid grid-cols-1 gap-3 min-[375px]:grid-cols-2">
                {!startsNow && (
                    <>
                        <label className="grid gap-1.5 text-sm font-semibold">
                            Tanggal mulai
                            <input
                                className={field}
                                type="date"
                                min={today()}
                                max={lastDay()}
                                required
                                value={form.data.date}
                                onChange={(event) => form.setData('date', event.target.value)}
                            />
                        </label>
                        <label className="grid gap-1.5 text-sm font-semibold">
                            Jam mulai (WIB)
                            <input
                                className={field}
                                type="time"
                                required
                                value={form.data.time}
                                onChange={(event) => form.setData('time', event.target.value)}
                            />
                        </label>
                    </>
                )}
                <label className="grid gap-1.5 text-sm font-semibold">
                    Durasi ({product?.unit ?? 'hari'})
                    <input
                        className={field}
                        type="number"
                        min="1"
                        max={product?.unit === 'jam' ? 24 : 30}
                        required
                        value={form.data.duration}
                        onChange={(event) => form.setData('duration', event.target.value)}
                    />
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Jumlah unit
                    <input
                        className={field}
                        type="number"
                        min="1"
                        max={form.data.bundle ? 1 : product?.stock || 1}
                        required
                        value={form.data.quantity}
                        onChange={(event) => form.setData('quantity', event.target.value)}
                    />
                </label>
            </div>
            {product && (
                <Availability form={form} product={product} calendar={calendar} walkIn={walkIn} customer={customer} />
            )}
            <fieldset className="grid gap-2" aria-describedby={paymentError ? paymentMessage : undefined}>
                <legend className="mb-2 text-base font-bold">Pilih cara bayar</legend>
                {paymentOptions.map(({ value, label, description }) => (
                    <label
                        key={value}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${form.data.payment_option === value ? 'border-lime/60 bg-lime/10' : 'border-line bg-night hover:border-muted'}`}
                    >
                        <input
                            type="radio"
                            name="payment_option"
                            value={value}
                            checked={form.data.payment_option === value}
                            aria-required="true"
                            aria-invalid={Boolean(paymentError)}
                            className="mt-0.5 size-4 shrink-0 accent-lime"
                            onChange={() => {
                                form.clearErrors('payment_option');
                                form.setData('payment_option', value);
                            }}
                        />
                        <span className="grid gap-1">
                            <span className="text-sm font-bold">{label}</span>
                            <span className="text-xs leading-relaxed text-muted">{description}</span>
                        </span>
                    </label>
                ))}
                {paymentError && (
                    <p id={paymentMessage} role="alert" className="text-sm text-amber-300">
                        {paymentError}
                    </p>
                )}
            </fieldset>
            <details
                hidden={!!form.data.bundle}
                ref={voucherDetails}
                className="rounded-xl border border-line bg-night px-3 py-2"
                open={voucherCode || voucherError ? true : undefined}
            >
                <summary className="cursor-pointer text-sm font-semibold">Punya voucher?</summary>
                <label className="mt-2 grid gap-1.5 text-sm font-semibold">
                    Kode voucher
                    <input
                        ref={voucherInput}
                        className={field + ' uppercase' + (voucherInvalid ? ' border-amber-400/55' : '')}
                        aria-describedby={voucherMessageId}
                        aria-invalid={voucherInvalid}
                        autoComplete="off"
                        spellCheck={false}
                        value={form.data.voucher}
                        onChange={(event) => changeVoucher(event.target.value)}
                        placeholder="Tempel atau ketik kode"
                    />
                </label>
                <p id={voucherMessageId} role="status" className="mt-2 flex items-start gap-2 text-sm empty:hidden">
                    {voucherMessage ? (
                        <span className="text-amber-300">{voucherMessage}</span>
                    ) : voucherPercent ? (
                        <span className="inline-flex items-center gap-1.5 font-semibold text-lime">
                            <Icon name="check" className="size-4 shrink-0" /> Voucher berhasil dipakai.
                        </span>
                    ) : voucherCode ? (
                        <span className="text-muted">Sedang memeriksa kode voucher…</span>
                    ) : null}
                </p>
                {voucherCode && (
                    <div className="flex flex-wrap gap-x-4 text-sm font-semibold">
                        {(voucherResult?.unavailable || voucherError) && (
                            <button
                                type="button"
                                className="min-h-9 text-lime hover:underline"
                                onClick={() => {
                                    form.clearErrors('voucher');
                                    setPreview(null);
                                    setCheckAttempt((attempt) => attempt + 1);
                                }}
                            >
                                Cek lagi
                            </button>
                        )}
                        <button
                            type="button"
                            className="min-h-9 text-muted hover:text-white"
                            onClick={() => changeVoucher('')}
                        >
                            Hapus kode
                        </button>
                    </div>
                )}
            </details>
            {product && (
                <dl aria-label="Estimasi biaya" className="grid gap-2 border-t border-line pt-3 text-sm">
                    {(voucherPercent > 0 || bundle) && (
                        <>
                            <div className="flex justify-between gap-4 text-muted">
                                <dt>Sewa sebelum diskon</dt>
                                <dd>{money.format(estimate)}</dd>
                            </div>
                            <div className="flex justify-between gap-4 font-semibold text-lime">
                                <dt>
                                    Diskon {bundle ? 'paket' : 'voucher'} {bundle?.percent ?? voucherPercent}%
                                </dt>
                                <dd>−{money.format(discount)}</dd>
                            </div>
                        </>
                    )}
                    <div className="flex justify-between gap-4">
                        <dt className="font-semibold">Estimasi total sewa</dt>
                        <dd className="font-bold text-lime">{money.format(total)}</dd>
                    </div>
                    {shipping > 0 && (
                        <div className="flex justify-between">
                            <dt>Termasuk ongkir</dt>
                            <dd>{money.format(shipping)}</dd>
                        </div>
                    )}
                    {redeemed > 0 && (
                        <div className="flex justify-between">
                            <dt>Potongan poin</dt>
                            <dd>−{money.format(redeemed)}</dd>
                        </div>
                    )}
                    {redeemed > 0 && estimate - discount <= redeemed && (
                        <div className="text-amber-200">Kurangi poin agar nilai sewa tetap positif.</div>
                    )}
                    {form.data.payment_option === 'qris' && (
                        <>
                            <div className="flex justify-between gap-4">
                                <dt className="text-muted">Estimasi DP QRIS {settings.deposit_rate}%</dt>
                                <dd className="font-semibold">{money.format(deposit)}</dd>
                            </div>
                            {deposit < total && (
                                <div className="flex justify-between gap-4 text-muted">
                                    <dt>Sisa bayar di cabang</dt>
                                    <dd>{money.format(total - deposit)}</dd>
                                </div>
                            )}
                        </>
                    )}
                </dl>
            )}
            {product && settings.late_fee_rate > 0 && (
                <p className="text-xs leading-relaxed text-muted">
                    Denda keterlambatan {settings.late_fee_rate}% dari tarif per {product.unit}. Waktu terlambat
                    dibulatkan ke atas per {product.unit}.
                </p>
            )}
            {!available && <p className="text-sm text-amber-300">Barang ini belum bisa disewa. Pilih barang lain.</p>}
            <Errors errors={otherErrors} />
            <button
                type="submit"
                disabled={form.processing || !ready || total !== form.data.expected_amount}
                className={primary}
            >
                {form.processing ? 'Menyimpan booking…' : action}
                <Icon name="arrow" className="size-4" />
            </button>
        </form>
    );
}
