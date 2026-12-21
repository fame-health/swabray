import type { Page } from '@inertiajs/core';
import { useForm } from '@inertiajs/react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { formatTime, money } from './catalog';
import type { BookingRow } from './database';
import { Errors, Icon, primary, secondary } from './ui';

const simulator = 'https://simulator.sandbox.midtrans.com/v2/qris/index';
const simulatorAction =
    'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-lg border border-line bg-panel px-2 py-2 text-xs font-semibold transition hover:border-muted';

type QrisState = Pick<BookingRow, 'id' | 'qris_status' | 'qris_expires_at' | 'qris_url' | 'qris_review_reason'>;
type QrisBooking = QrisState &
    Pick<BookingRow, 'status' | 'payment_option' | 'deposit_rate' | 'deposit_due' | 'amount'>;

export function QrisPayment({
    booking,
    enabled,
    autoStart = false,
    catalog,
}: {
    booking: QrisBooking;
    enabled: boolean;
    autoStart?: boolean;
    catalog?: { date: string | null; remaining: number };
}) {
    const create = useForm({});
    const sync = useForm({});
    const [now, setNow] = useState(Date.now);
    const [updated, setUpdated] = useState<QrisState | null>(null);
    const [copied, setCopied] = useState(false);
    const [copyError, setCopyError] = useState(false);
    const requested = useRef(false);
    const { qris_status: status, qris_expires_at: expiresAt, qris_url, qris_review_reason } = updated ?? booking;
    const elapsed = expiresAt !== null && now >= expiresAt;
    const qrUrl = status === 'pending' && !elapsed ? qris_url : null;
    const catalogQuery = catalog
        ? '?' + new URLSearchParams(catalog.date ? { catalog: 'true', date: catalog.date } : { catalog: 'true' })
        : '';
    const endpoint = `/bookings/${booking.id}/qris${catalogQuery}`;
    const deposit = booking.payment_option === 'qris';
    const qrAmount = deposit ? booking.deposit_due : booking.amount;
    const partial = deposit && qrAmount !== booking.amount;
    const canCreate = (!status || status === 'creating') && !elapsed && booking.status === 'pending';

    const receive = useCallback(
        (page: Page) => {
            const state = page.flash.catalog_qris as QrisState | undefined;
            if (state?.id === booking.id) {
                setUpdated(state);
                setNow(Date.now());
            }
        },
        [booking.id],
    );
    const { post } = create;
    const { clearErrors: clearSyncErrors } = sync;
    const showCode = useCallback(() => {
        clearSyncErrors();
        post(endpoint, { preserveScroll: true, onSuccess: receive });
    }, [clearSyncErrors, endpoint, post, receive]);

    useEffect(() => {
        if (!autoStart || !canCreate || !enabled || requested.current) return;
        requested.current = true;
        showCode();
    }, [autoStart, canCreate, enabled, showCode]);

    useEffect(() => {
        if (!expiresAt || (status !== 'pending' && status !== 'creating')) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [expiresAt, status]);

    async function copyLink() {
        if (!qrUrl) return;
        try {
            await navigator.clipboard.writeText(qrUrl);
            setCopied(true);
            setCopyError(false);
        } catch {
            setCopyError(true);
        }
    }

    return (
        <section
            aria-label="Pembayaran QRIS Midtrans"
            className="grid gap-3 rounded-xl border border-line bg-night p-3 sm:p-4"
        >
            <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-lime/10 text-lime">
                        <Icon name="card" className="size-4" />
                    </span>
                    <div>
                        <h3 className="font-bold">
                            {partial
                                ? `Bayar DP QRIS ${booking.deposit_rate}%`
                                : deposit
                                  ? 'Bayar lunas dengan QRIS'
                                  : 'Bayar dengan QRIS'}
                        </h3>
                        <p className="text-xs text-muted">Midtrans Sandbox</p>
                    </div>
                </div>
                {qrAmount !== null && (
                    <strong className="text-lg font-bold whitespace-nowrap text-lime">{money.format(qrAmount)}</strong>
                )}
            </div>

            {status === 'paid' ? (
                <p
                    role="status"
                    className="flex items-center gap-2 rounded-lg bg-lime/10 p-3 text-sm font-semibold text-lime"
                >
                    <Icon name="check" className="size-4 shrink-0" />
                    {partial ? 'DP QRIS terverifikasi oleh Midtrans.' : 'Pembayaran QRIS dikonfirmasi oleh Midtrans.'}
                </p>
            ) : status === 'review' ? (
                <p role="status" className="rounded-lg bg-amber-400/10 p-3 text-sm text-amber-200">
                    <strong className="block">Pembayaran sedang diperiksa</strong>
                    {qris_review_reason}
                </p>
            ) : qrUrl ? (
                <>
                    <div className="grid items-center gap-3 sm:grid-cols-[auto_minmax(0,1fr)]">
                        <div className="mx-auto w-fit rounded-xl bg-white p-3 sm:row-start-1">
                            <img
                                src={qrUrl}
                                alt="Kode QR pembayaran Midtrans Sandbox"
                                className="aspect-square w-44 max-w-full object-contain"
                            />
                        </div>
                        <div className="row-start-1 grid gap-3 sm:col-start-2">
                            {expiresAt !== null && <Countdown now={now} expiresAt={expiresAt} />}
                        </div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        <button type="button" className={simulatorAction} onClick={copyLink}>
                            {copied ? 'Tautan disalin' : 'Salin tautan QR'}
                        </button>
                        <a href={simulator} className={simulatorAction} target="_blank" rel="noreferrer">
                            Buka simulator <Icon name="upRight" className="size-3.5 shrink-0" />
                        </a>
                    </div>
                    {copyError && (
                        <label className="grid gap-1.5 text-xs font-semibold text-muted">
                            Tautan gambar QR
                            <input
                                value={qrUrl}
                                readOnly
                                className="min-w-0 rounded-lg border border-line bg-panel p-2 text-white"
                                onFocus={(event) => event.target.select()}
                            />
                        </label>
                    )}
                </>
            ) : status === 'failed' || status === 'expired' || elapsed ? (
                <p role="status" className="text-sm text-amber-200">
                    {status === 'failed'
                        ? 'Transaksi QRIS tidak berhasil.'
                        : 'Masa berlaku kode QR sudah habis. Jika sudah membayar, cek status pembayaran.'}
                </p>
            ) : create.processing ? (
                <p role="status" className="flex items-center gap-2 rounded-lg bg-panel p-3 text-sm text-muted">
                    <span
                        aria-hidden="true"
                        className="size-4 animate-spin rounded-full border-2 border-lime border-r-transparent motion-reduce:animate-none"
                    />
                    Menyiapkan kode QR pembayaran…
                </p>
            ) : (
                <p className="text-sm leading-relaxed text-muted">
                    {enabled
                        ? 'Tampilkan kode QR untuk melanjutkan pembayaran.'
                        : 'Server Key Midtrans Sandbox belum diatur oleh admin.'}
                </p>
            )}

            {status !== 'paid' && status !== 'review' && (
                <div className="flex flex-wrap gap-2">
                    {canCreate && !create.processing && (
                        <button
                            type="button"
                            className={primary}
                            disabled={!enabled || create.processing || sync.processing}
                            onClick={showCode}
                        >
                            {create.hasErrors ? 'Coba tampilkan QR lagi' : 'Tampilkan kode QR'}
                        </button>
                    )}
                    {status && status !== 'failed' && status !== 'expired' && (
                        <button
                            type="button"
                            className={qrUrl ? primary : secondary}
                            disabled={!enabled || create.processing || sync.processing}
                            onClick={() => {
                                create.clearErrors();
                                sync.patch(endpoint, { preserveScroll: true, onSuccess: receive });
                            }}
                        >
                            {sync.processing ? 'Mengecek…' : 'Cek status QRIS'}
                        </button>
                    )}
                </div>
            )}
            <Errors errors={{ ...create.errors, ...sync.errors }} />
            {!!catalog?.remaining && status !== 'failed' && status !== 'expired' && !elapsed && (
                <p className="border-t border-line pt-2 text-xs leading-relaxed text-muted">
                    Sisa <strong className="text-white">{money.format(catalog.remaining)}</strong> dibayar di cabang
                    sebelum pengambilan.
                </p>
            )}
        </section>
    );
}

function Countdown({ now, expiresAt }: { now: number; expiresAt: number }) {
    const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
    const minutes = Math.floor(seconds / 60)
        .toString()
        .padStart(2, '0');
    const remainder = (seconds % 60).toString().padStart(2, '0');
    return (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-line bg-panel p-3">
            <div>
                <p className="text-xs font-semibold text-white">Batas bayar</p>
                <time dateTime={new Date(expiresAt).toISOString()} className="text-xs text-muted">
                    {formatTime(expiresAt)}
                </time>
            </div>
            <span
                role="timer"
                aria-label="Sisa waktu pembayaran"
                className={`text-xl leading-none font-bold tabular-nums ${seconds <= 60 ? 'text-amber-300' : 'text-lime'}`}
            >
                {minutes}:{remainder}
            </span>
        </div>
    );
}
