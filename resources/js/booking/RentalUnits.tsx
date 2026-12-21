import { router, Link } from '@inertiajs/react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { CameraInput } from './BookingTools';
import { formatTime, money } from './catalog';
import type { Unit } from './rental';
import { Action, Badge, Empty, RentalList, bookingUrl, link, row } from './RentalControls';
import { Dialog, Icon, field } from './ui';

function Condition({ unit }: { unit: Unit }) {
    if (unit.retired) return <Badge>Nonaktif</Badge>;
    if (unit.serviced) return <Badge tone="wait">Dalam servis</Badge>;
    return <Badge tone="good">Aktif</Badge>;
}
function UnitDetail({ u, admin, close }: { u: Unit; admin: boolean; close: () => void }) {
    return (
        <Dialog title={'Detail unit U-' + u.id} onClose={close}>
            <div className="grid min-w-0 gap-5 text-sm wrap-anywhere">
                <div className="flex flex-wrap items-start gap-4">
                    <a
                        download={'U-' + u.id + '.svg'}
                        href="#"
                        className="shrink-0"
                        aria-label="Unduh label QR"
                        onClick={(event) => {
                            event.preventDefault();
                            const svg = event.currentTarget.querySelector('svg');
                            if (!svg) return;
                            const link = document.createElement('a');
                            link.href =
                                'data:image/svg+xml;charset=utf-8,' +
                                encodeURIComponent(new XMLSerializer().serializeToString(svg));
                            link.download = 'U-' + u.id + '.svg';
                            link.click();
                        }}
                    >
                        <QRCodeSVG marginSize={3} className="rounded-lg" size={108} value={'U-' + u.id} />
                        <span className="mt-1 block text-center text-xs text-lime">Unduh QR</span>
                    </a>

                    <div className="grid min-w-0 flex-1 basis-32 gap-1.5">
                        <Condition unit={u} />
                        <h3 className="text-lg font-bold">{u.name}</h3>
                        <p className="text-muted">{u.branch}</p>
                        <p>Kondisi · {u.condition}</p>
                    </div>
                </div>
                <details className="border-y border-line py-3">
                    <summary className="cursor-pointer py-1 font-semibold">Riwayat sewa & servis</summary>
                    <p className="my-3 text-muted">{u.history ?? 'Belum pernah disewa.'}</p>
                    {u.repairs?.map((r) => (
                        <div key={r.id} className="grid gap-1 border-t border-line py-3">
                            <p className="text-xs text-muted">
                                {formatTime(r.opened_at)} ·{' '}
                                {r.closed_at ? 'Selesai ' + formatTime(r.closed_at) : 'Dalam servis'}
                            </p>
                            <p>{r.notes}</p>
                            <p>
                                Biaya {money.format(r.cost)} · Ganti rugi {money.format(r.compensation)}
                            </p>
                        </div>
                    ))}
                </details>
                {admin && !u.retired && (
                    <details>
                        <summary className="cursor-pointer pb-3 font-semibold text-lime">
                            {u.serviced ? 'Selesaikan servis' : 'Laporkan kerusakan'}
                        </summary>
                        <Action
                            onDone={close}
                            url={'/rental/units/' + u.id}
                            method="patch"
                            params={u.serviced ? { finish: true, cost: 0, compensation: 0 } : { finish: false }}
                            label={u.serviced ? 'Aktifkan kembali' : 'Nonaktifkan selama servis'}
                        >
                            <label>
                                Kondisi unit
                                <input className={field} name="notes" required maxLength={250} />
                            </label>
                            {!u.serviced && (
                                <div className="grid grid-cols-2 gap-2">
                                    {['cost', 'compensation'].map((key) => (
                                        <label key={key}>
                                            {key === 'cost' ? 'Biaya servis' : 'Ganti rugi'}
                                            <input
                                                className={field}
                                                name={key}
                                                type="number"
                                                min={0}
                                                defaultValue={0}
                                                required
                                            />
                                        </label>
                                    ))}
                                </div>
                            )}
                        </Action>
                    </details>
                )}
            </div>
        </Dialog>
    );
}
export function UnitList({ units, admin }: { units: Unit[] | null; admin: boolean }) {
    const [selected, select] = useState<Unit | null>(null);
    return (
        <>
            <RentalList
                title="Unit & servis"
                rows={units}
                hint="Pilih unit untuk melihat QR, kondisi, dan riwayat sewa."
                placeholder="Cari barang, cabang, atau U-…"
                options={{ active: 'Aktif', service: 'Dalam servis', retired: 'Nonaktif' }}
                action={
                    <CameraInput
                        label="Pindai QR"
                        onRead={(value) => {
                            if (value.startsWith('SB-')) router.visit(bookingUrl + '&booking=' + value.slice(3));
                            else
                                router.get(
                                    '/rental',
                                    { tab: 'unit', q: value },
                                    { preserveScroll: true, replace: true },
                                );
                        }}
                    />
                }
                empty={
                    <Empty
                        icon="logo"
                        title="Belum ada unit"
                        action={
                            admin && (
                                <Link href="/dashboard?section=Inventaris" className={link}>
                                    Buka inventaris <Icon name="arrow" className="size-4" />
                                </Link>
                            )
                        }
                    >
                        Unit akan tercantum setelah stok barang ditambahkan ke inventaris cabang.
                    </Empty>
                }
            >
                {(u) => (
                    <button
                        type="button"
                        key={u.id}
                        className={row + ' w-full flex-wrap text-left hover:bg-white/3'}
                        onClick={() => select(u)}
                    >
                        <span className="hidden w-[4.75rem] rounded-lg bg-night px-2 py-2 text-center text-xs font-semibold text-lime tabular-nums sm:block">
                            U-{u.id}
                        </span>
                        <div className="min-w-0 flex-1 basis-36 wrap-anywhere">
                            <h3 className="font-semibold">
                                <span className="text-lime sm:hidden">U-{u.id} · </span>
                                {u.name}
                            </h3>
                            <p className="mt-1 line-clamp-2 text-xs text-muted sm:text-sm">
                                {u.branch} · {u.condition}
                            </p>
                        </div>
                        <Condition unit={u} />
                        <span className={link + ' ml-auto'}>
                            <span className="hidden sm:inline">Detail</span>
                            <Icon name="down" className="size-4 -rotate-90" />
                        </span>
                    </button>
                )}
            </RentalList>
            {selected && <UnitDetail u={selected} admin={admin} close={() => select(null)} />}
        </>
    );
}
