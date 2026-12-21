import type { Page } from '@inertiajs/core';
import { Link } from '@inertiajs/react';
import { useState } from 'react';
import { AccountForm } from './AccountForm';
import { BookingFields, useBookingDraft } from './BookingForm';
import { QrisPayment } from './QrisPayment';
import { formatTime, money, startTime } from './catalog';
import type { BookingSettings, InventoryProduct, Role } from './database';
import { Dialog, Icon, primary, secondary } from './ui';

type Step = 'details' | 'login' | 'register';
interface Receipt {
    id: number;
    option: 'qris' | 'cash';
    deposit_rate: number;
    due: number;
    remaining: number;
    due_at: number;
}

export function CatalogCheckout({
    product,
    date,
    role,
    qrisEnabled,
    settings,
    onClose,
}: {
    product: InventoryProduct;
    date: string | null;
    role: Role | null;
    qrisEnabled: boolean;
    settings: BookingSettings;
    onClose: () => void;
}) {
    const inventory = [product];
    const { form, submit } = useBookingDraft(inventory, product.slug, date ?? '', settings);
    const [step, setStep] = useState<Step>('details');
    const [receipt, setReceipt] = useState<Receipt | null>(null);
    const [message, setMessage] = useState('');
    const restricted = role !== null && role !== 'customer';
    const register = step === 'register';
    const title =
        receipt !== null
            ? receipt.option === 'qris'
                ? 'Pembayaran booking'
                : 'Booking berhasil dibuat'
            : step === 'details'
              ? 'Atur jadwal sewa'
              : register
                ? 'Daftar untuk lanjut booking'
                : 'Masuk untuk lanjut booking';

    function saveBooking() {
        setMessage('');
        submit(
            '/catalog/bookings',
            {
                onSuccess: (page) => {
                    const id = page.flash.catalog_booking_id;
                    const payment = page.flash.catalog_payment as Omit<Receipt, 'id'> | undefined;
                    if (typeof id === 'number' && payment) setReceipt({ id, ...payment });
                    else setMessage('Konfirmasi booking belum diterima. Coba kirim kembali.');
                },
                onError: (errors) => {
                    if (errors.catalog_login) {
                        form.clearErrors();
                        setStep('login');
                    } else if (errors.catalog_role) {
                        form.clearErrors();
                        setMessage(String(errors.catalog_role));
                    }
                },
            },
            date,
        );
    }

    function afterAuthentication(page: Page) {
        setStep('details');
        if (page.props.accountRole === 'customer') saveBooking();
    }

    return (
        <Dialog title={title} onClose={onClose} blurBackdrop busy={form.processing}>
            {receipt !== null ? (
                <div className="grid gap-3">
                    <div>
                        <p className="text-sm font-bold text-lime">Booking SB-{receipt.id}</p>
                        <p className="mt-1 text-sm text-muted">
                            {product.name} · {product.branch}
                        </p>
                    </div>
                    {receipt.option === 'qris' ? (
                        <QrisPayment
                            key={receipt.id}
                            booking={{
                                id: receipt.id,
                                status: 'pending',
                                payment_option: 'qris',
                                deposit_rate: receipt.deposit_rate,
                                amount: receipt.due + receipt.remaining,
                                deposit_due: receipt.due,
                                qris_status: null,
                                qris_url: null,
                                qris_expires_at: null,
                                qris_review_reason: null,
                            }}
                            enabled={qrisEnabled}
                            autoStart
                            catalog={{ date, remaining: receipt.remaining }}
                        />
                    ) : (
                        <div className="rounded-xl border border-line bg-night p-3 text-sm">
                            <p className="flex justify-between gap-3 font-bold">
                                Tunai di cabang <span className="text-lime">{money.format(receipt.due)}</span>
                            </p>
                            <p className="mt-2 leading-relaxed text-muted">
                                Datang ke {product.branch} sebelum {formatTime(receipt.due_at)}. Tunjukkan kode SB-
                                {receipt.id} dan bayar di kasir.
                            </p>
                        </div>
                    )}
                    <Link
                        href={'/dashboard?booking=' + receipt.id}
                        className={receipt.option === 'qris' ? secondary : primary}
                    >
                        {receipt.option === 'qris' ? 'Lihat detail booking' : 'Lihat lokasi dan detail'}{' '}
                        <Icon name="arrow" className="size-4" />
                    </Link>
                </div>
            ) : step !== 'details' ? (
                <>
                    <div className="grid gap-1 rounded-xl border border-line bg-night p-3 text-sm">
                        <p className="font-semibold">{product.name}</p>
                        <p className="text-muted">
                            {formatTime(startTime(form.data.date, form.data.time))} · {form.data.quantity} unit ·{' '}
                            {form.data.duration} {product.unit}
                        </p>
                        <p className="text-muted">
                            {form.data.payment_option === 'qris'
                                ? `QRIS dengan DP ${settings.deposit_rate}%`
                                : 'Tunai di cabang'}
                        </p>
                    </div>
                    <p className="mt-4 text-sm leading-relaxed text-muted">
                        {register
                            ? 'Buat akun pelanggan untuk mengirim booking ini.'
                            : 'Masuk dengan akun pelanggan untuk mengirim booking ini.'}
                    </p>
                    <div
                        role="group"
                        aria-label="Pilihan akun"
                        className="mt-4 grid grid-cols-2 gap-1 rounded-xl border border-line bg-night p-1"
                    >
                        {(['login', 'register'] as const).map((option) => (
                            <button
                                key={option}
                                type="button"
                                aria-pressed={step === option}
                                onClick={() => setStep(option)}
                                className={`min-h-11 rounded-lg px-3 text-sm font-bold ${step === option ? 'bg-lime text-night' : 'text-muted hover:bg-panel hover:text-white'}`}
                            >
                                {option === 'login' ? 'Masuk' : 'Daftar'}
                            </button>
                        ))}
                    </div>
                    <AccountForm
                        key={step}
                        register={register}
                        booking={{ date, onAuthenticated: afterAuthentication }}
                    />
                    <button
                        type="button"
                        className="mt-2 inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-muted hover:text-lime"
                        onClick={() => setStep('details')}
                    >
                        <Icon name="arrow" className="size-4 rotate-180" /> Kembali ke jadwal
                    </button>
                </>
            ) : restricted ? (
                <div className="grid gap-4">
                    <p className="text-sm text-muted">Gunakan akun pelanggan untuk membuat booking.</p>
                    <Link href="/dashboard" className={primary}>
                        Buka dashboard <Icon name="arrow" className="size-4" />
                    </Link>
                </div>
            ) : (
                <>
                    <BookingFields
                        inventory={inventory}
                        form={form}
                        settings={settings}
                        fixedProduct
                        customer={role === 'customer'}
                        onSubmit={() => (role === 'customer' ? saveBooking() : setStep('login'))}
                    />
                    {message && (
                        <p role="alert" className="mt-3 text-sm text-amber-300">
                            {message}
                        </p>
                    )}
                </>
            )}
        </Dialog>
    );
}
