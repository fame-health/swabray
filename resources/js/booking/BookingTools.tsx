import { useForm } from '@inertiajs/react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { money, startTime, today } from './catalog';
import type { BookingRow } from './database';
import { Errors, field, Icon, primary, secondary } from './ui';

export function CameraInput({
    onRead,
    label,
    photo = false,
}: {
    onRead: (value: string) => void;
    label: string;
    photo?: boolean;
}) {
    const [error, setError] = useState('');
    const [busy, setBusy] = useState(false);
    async function read(file: File) {
        setBusy(true);
        setError('');
        try {
            const bitmap = await createImageBitmap(file);
            const scale = Math.min(1, (photo ? 960 : 1500) / Math.max(bitmap.width, bitmap.height));
            const canvas = document.createElement('canvas');
            canvas.width = Math.round(bitmap.width * scale);
            canvas.height = Math.round(bitmap.height * scale);
            const ctx = canvas.getContext('2d');
            if (!ctx) throw Error();
            ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
            bitmap.close();
            if (photo) {
                const value = canvas.toDataURL('image/jpeg', 0.7);
                if (value.length > 700000) throw Error();
                onRead(value);
            } else {
                const scan = (await import('jsqr')).default;
                const result = scan(
                    ctx.getImageData(0, 0, canvas.width, canvas.height).data,
                    canvas.width,
                    canvas.height,
                );
                if (!result || !/^(U|SB)-[1-9]\d{0,14}$/.test(result.data)) throw Error();
                onRead(result.data);
            }
        } catch {
            setError(
                photo ? 'Foto gagal diproses. Pilih foto lebih kecil.' : 'QR tidak terbaca. Ambil foto lebih dekat.',
            );
        } finally {
            setBusy(false);
        }
    }
    return (
        <div>
            <label className={secondary + ' relative cursor-pointer focus-within:border-lime'}>
                <Icon name="camera" className="size-4" />
                {busy ? 'Memproses…' : label}
                <input
                    className="absolute inset-0 w-full cursor-pointer opacity-0"
                    type="file"
                    disabled={busy}
                    accept="image/*"
                    capture="environment"
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void read(file);
                        e.target.value = '';
                    }}
                />
            </label>
            {error && (
                <p className="text-sm text-amber-200" role="alert">
                    {error}
                </p>
            )}
        </div>
    );
}

export function UnitScan({ units, onChange }: { units: number[]; onChange: (ids: number[]) => void }) {
    const [error, setError] = useState('');
    return (
        <div className="grid gap-2 text-sm">
            <CameraInput
                label="Pindai QR unit"
                onRead={(code) => {
                    if (!code.startsWith('U-')) {
                        setError('Pindai label unit U-, bukan kode booking.');
                        return;
                    }
                    setError('');
                    onChange([...new Set([...units, Number(code.slice(2))])]);
                }}
            />
            <div className="flex flex-wrap gap-2">
                {units.map((id) => (
                    <button
                        type="button"
                        className="rounded-lg bg-lime/10 p-2 text-lime"
                        onClick={() => onChange(units.filter((n) => n !== id))}
                        key={id}
                    >
                        U-{id} ×
                    </button>
                ))}
            </div>
            {error && <p className="text-amber-200">{error}</p>}
        </div>
    );
}

interface Evidence {
    units: number[] | null;
    photos: { photo: string | null; notes: string; kind: string }[] | null;
}

export function BookingTools({ booking, customer }: { booking: BookingRow; customer: boolean }) {
    const [data, setData] = useState<Evidence>();
    const [error, setError] = useState(false);
    const base = '/bookings/' + booking.id;
    const extend = booking.status === 'in_use';
    const change = useForm({
        kind: extend ? 'extend' : 'move',
        reason: '',
        periods: '1',
        date: today(),
        time: '09:00',
    });
    async function load() {
        try {
            setError(false);
            const result = await fetch(base + '/evidence', {
                headers: { Accept: 'application/json' },
                cache: 'no-store',
            });
            if (!result.ok) throw Error();
            setData((await result.json()) as Evidence);
        } catch {
            setError(true);
        }
    }
    return (
        <>
            {booking.destination && (
                <p className="rounded-xl border border-line p-3 text-sm">
                    Antar jemput · {booking.destination} · {money.format(booking.delivery_fee)}
                </p>
            )}
            {customer && ['confirmed', 'in_use'].includes(booking.status) && (
                <details className="rounded-xl border border-line p-3 text-sm">
                    <summary className="cursor-pointer font-semibold text-lime">
                        {extend ? 'Perpanjang sewa' : 'Ubah jadwal atau ajukan refund'}
                    </summary>
                    <form
                        className="mt-3 grid gap-3"
                        onSubmit={(e) => {
                            e.preventDefault();
                            change.transform((d) => ({
                                kind: d.kind,
                                reason: d.reason,
                                periods: extend ? +d.periods : null,
                                starts_at: d.kind === 'move' ? startTime(d.date, d.time) : null,
                            }));
                            change.post(base + '/changes');
                        }}
                    >
                        {extend ? (
                            <label>
                                Tambahan {booking.rental_unit}
                                <input
                                    className={field}
                                    required
                                    min={1}
                                    max={30}
                                    type="number"
                                    value={change.data.periods}
                                    onChange={(e) => change.setData('periods', e.target.value)}
                                />
                                Biaya tambahan {money.format(+change.data.periods * booking.period_rate)} · bayar tunai
                                saat disetujui
                            </label>
                        ) : (
                            <select
                                className={field}
                                aria-label="Jenis pengajuan"
                                value={change.data.kind}
                                onChange={(e) => change.setData('kind', e.target.value)}
                            >
                                <option value="move">Pindah jadwal dengan tarif semula</option>
                                <option value="refund">
                                    Batalkan dan minta refund {money.format(booking.paid_amount ?? 0)}
                                </option>
                            </select>
                        )}
                        {change.data.kind === 'move' && (
                            <>
                                <label>
                                    Tanggal baru
                                    <input
                                        type="date"
                                        className={field}
                                        min={today()}
                                        required
                                        value={change.data.date}
                                        onChange={(e) => change.setData('date', e.target.value)}
                                    />
                                </label>
                                <label>
                                    Jam mulai (WIB)
                                    <input
                                        className={field}
                                        type="time"
                                        required
                                        value={change.data.time}
                                        onChange={(e) => change.setData('time', e.target.value)}
                                    />
                                </label>
                            </>
                        )}
                        <label>
                            Alasan pengajuan
                            <textarea
                                className={field}
                                maxLength={300}
                                required
                                value={change.data.reason}
                                onChange={(e) => change.setData('reason', e.target.value)}
                            />
                        </label>
                        <Errors errors={change.errors} />
                        <button type="submit" className={primary} disabled={change.processing}>
                            Ajukan ke admin
                        </button>
                    </form>
                </details>
            )}
            <details
                className="rounded-xl border border-line p-3 text-sm"
                onToggle={(e) => {
                    if (e.currentTarget.open && !data) void load();
                }}
            >
                <summary className="cursor-pointer font-semibold">QR booking & bukti serah terima</summary>
                <QRCodeSVG className="my-3 rounded-lg" marginSize={3} value={'SB-' + booking.id} size={120} />
                {error ? (
                    'Bukti belum bisa dimuat.'
                ) : !data ? (
                    'Memuat…'
                ) : (
                    <>
                        <p>{data.units?.map((n) => 'U-' + n).join(', ') ?? 'Unit belum ditetapkan'}</p>
                        {data.photos?.map((item) => (
                            <div key={item.kind} className="mt-3">
                                <strong>{item.kind === 'pickup' ? 'Pengambilan' : 'Pengembalian'}</strong>
                                <p className="wrap-anywhere text-muted">{item.notes}</p>
                                {item.photo && (
                                    <img className="mt-2 max-h-72 rounded-lg" alt="Kondisi unit" src={item.photo} />
                                )}
                            </div>
                        ))}
                    </>
                )}
            </details>
        </>
    );
}
