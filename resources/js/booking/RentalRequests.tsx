import { Link } from '@inertiajs/react';
import { useState } from 'react';
import { formatTime, money } from './catalog';
import { productListPath } from '../layouts/DashboardLayout';
import { Dialog, field, Icon, primary } from './ui';
import { Action, Approval, Badge, Empty, RentalList, approvalOptions, bookingUrl, link, row } from './RentalControls';
import { names, type RentalProps, type Change } from './rental';

function RequestDetail({ r, admin, close }: { r: Change; admin: boolean; close: () => void }) {
    return (
        <Dialog title={names[r.kind] + ' · SB-' + r.booking_id} onClose={close}>
            <div className="grid min-w-0 gap-4 text-sm wrap-anywhere">
                <Approval status={r.status} />
                <div>
                    <h3 className="text-lg font-bold">{r.name}</h3>
                    {admin && <p className="mt-1 text-muted">{r.customer}</p>}
                </div>
                <dl className="grid gap-3 rounded-xl bg-night p-4 [&_dt]:mb-1 [&_dt]:text-xs [&_dt]:text-muted">
                    <div>
                        <dt>Alasan pengajuan</dt>
                        <dd>{r.reason || 'Tidak ada keterangan'}</dd>
                    </div>
                    {r.kind !== 'refund' && (
                        <div>
                            <dt>Jadwal yang diajukan</dt>
                            <dd>
                                {formatTime(r.starts_at)} – {formatTime(r.ends_at)}
                            </dd>
                        </div>
                    )}
                    {r.amount > 0 && (
                        <div>
                            <dt>{r.kind === 'refund' ? 'Jumlah pengembalian' : 'Biaya tambahan'}</dt>
                            <dd className="font-bold">{money.format(r.amount)}</dd>
                        </div>
                    )}
                    {r.reference && (
                        <div>
                            <dt>Nomor bukti transaksi</dt>
                            <dd>{r.reference}</dd>
                        </div>
                    )}
                </dl>
                <Link className={link + ' justify-self-start'} href={bookingUrl + '&booking=' + r.booking_id}>
                    Lihat booking <Icon name="upRight" className="size-4" />
                </Link>
                {admin && r.status === 'pending' && (
                    <>
                        <Action
                            onDone={close}
                            url={'/bookings/' + r.booking_id + '/changes'}
                            method="patch"
                            params={{ approve: true, change_id: r.id }}
                            label={
                                r.kind === 'refund'
                                    ? 'Dana sudah dikembalikan'
                                    : r.kind === 'extend'
                                      ? 'Tunai diterima, perpanjang'
                                      : 'Setujui jadwal'
                            }
                        >
                            {r.amount > 0 && (
                                <label>
                                    Nomor bukti transaksi
                                    <input className={field} name="reference" required maxLength={120} />
                                    <span className="text-xs text-muted">
                                        Konfirmasi setelah transaksi selesai. Tombol ini hanya mencatat pembayaran.
                                    </span>
                                </label>
                            )}
                        </Action>
                        <Action
                            onDone={close}
                            url={'/bookings/' + r.booking_id + '/changes'}
                            method="patch"
                            label="Tolak pengajuan"
                            confirm="Tolak pengajuan ini?"
                            params={{ approve: false, change_id: r.id }}
                        />
                    </>
                )}
            </div>
        </Dialog>
    );
}

export function BookingChanges({ rows, admin }: { rows: Change[] | null; admin: boolean }) {
    const [selected, select] = useState<Change | null>(null);
    return (
        <>
            <RentalList
                rows={rows}
                title={admin ? 'Pengajuan pelanggan' : 'Pengajuan saya'}
                hint={
                    admin
                        ? 'Tinjau permintaan perubahan jadwal, perpanjangan, atau pengembalian dana.'
                        : 'Untuk mengajukan perubahan, buka detail booking dan pilih jenis pengajuan.'
                }
                action={
                    <Link className={link} href={bookingUrl}>
                        Buka booking <Icon name="arrow" className="size-4" />
                    </Link>
                }
                placeholder={admin ? 'Cari kode, barang, atau pelanggan' : 'Cari kode booking atau barang'}
                options={approvalOptions}
                empty={
                    <Empty icon="ticket" title="Belum ada pengajuan">
                        {admin
                            ? 'Permintaan baru akan muncul di sini.'
                            : 'Kamu bisa memantau status pengajuan di sini setelah mengirim permintaan.'}
                    </Empty>
                }
            >
                {(r) => (
                    <button
                        type="button"
                        key={r.id}
                        onClick={() => select(r)}
                        className={row + ' w-full flex-wrap text-left hover:bg-white/3'}
                    >
                        <div className="min-w-0 flex-1 basis-52 wrap-anywhere">
                            <span className="text-xs font-medium text-muted">
                                SB-{r.booking_id} · {names[r.kind]}
                            </span>
                            <h3 className="mt-1 font-semibold">{r.name}</h3>
                            {admin && <p className="mt-1 text-muted">{r.customer}</p>}
                        </div>
                        <Approval status={r.status} />
                        <span className={link + ' ml-auto'}>
                            {admin && r.status === 'pending' ? 'Tinjau' : 'Detail'}{' '}
                            <Icon name="down" className="size-4 -rotate-90" />
                        </span>
                    </button>
                )}
            </RentalList>
            {selected && <RequestDetail r={selected} admin={admin} close={() => select(null)} />}
        </>
    );
}

export function Waitlist({ data }: Pick<RentalProps, 'data'>) {
    return (
        <RentalList
            title="Daftar tunggu"
            rows={data.waiting}
            hint="Kami akan memberi kabar saat stok tersedia. Kamu tetap perlu melakukan booking untuk mengamankan barang."
            action={
                <Link href={productListPath} className={link}>
                    Cari barang <Icon name="arrow" className="size-4" />
                </Link>
            }
            options={{ waiting: 'Menunggu stok', notified: 'Sudah diberi kabar' }}
            placeholder="Cari nama barang"
            empty={
                <Empty icon="clock" title="Daftar tunggu masih kosong">
                    Saat stok habis di tanggal pilihanmu, pilih daftar tunggu di halaman barang.
                </Empty>
            }
        >
            {(w) => (
                <article key={w.id} className={row + ' flex-wrap gap-y-4'}>
                    <div className="grid min-w-0 flex-1 basis-64 gap-1.5">
                        {!w.active ? (
                            <Badge>Tidak tersedia di katalog</Badge>
                        ) : w.notified_at ? (
                            <Badge tone="good">Stok sempat tersedia</Badge>
                        ) : (
                            <Badge tone="wait">Menunggu stok</Badge>
                        )}
                        <h3 className="font-semibold wrap-anywhere">
                            {w.name} · {w.quantity} unit · {w.branch}
                        </h3>
                        <p className="text-sm text-muted">
                            {formatTime(w.starts_at)} – {formatTime(w.ends_at)}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        {w.active && (
                            <Link
                                href={
                                    productListPath +
                                    '&' +
                                    new URLSearchParams({
                                        branch: String(w.branch_id),
                                        product: w.slug,
                                        date: w.date,
                                        time: w.time,
                                        duration: String(w.duration),
                                        quantity: String(w.quantity),
                                    }).toString()
                                }
                                className={w.notified_at ? primary : link}
                            >
                                Cek stok
                            </Link>
                        )}
                        <Action
                            method="delete"
                            label="Hapus dari daftar"
                            confirm={'Berhenti menerima kabar untuk ' + w.name + ' pada jadwal ini?'}
                            url={'/rental/waitlist/' + w.id}
                        />
                    </div>
                </article>
            )}
        </RentalList>
    );
}
