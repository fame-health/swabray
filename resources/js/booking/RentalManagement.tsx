import { Link, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { formatTime, money, today } from './catalog';
import { roleLabels } from '../layouts/DashboardLayout';
import { Action, Badge, Empty, RentalList, bookingUrl, link, row } from './RentalControls';
import { names, type Member, type RentalProps } from './rental';
import { Dialog, field, Icon, primary } from './ui';

function OfferForm({ branches, data, close }: Pick<RentalProps, 'branches' | 'data'> & { close: () => void }) {
    const [kind, select] = useState('rate');
    const [id, choose] = useState(data.products?.[0]?.id);
    const product = data.products?.find((p) => p.id === id);
    const extras = data.products?.filter(
        (p) =>
            p.branch_id === product?.branch_id &&
            p.unit === product?.unit &&
            p.vendor_id === product?.vendor_id &&
            p.id !== id,
    );
    return (
        <Dialog title="Tambah aturan" onClose={close}>
            <div className="grid gap-4 text-sm">
                <label className="grid gap-1.5">
                    Jenis aturan
                    <select
                        className={field}
                        value={kind}
                        aria-label="Jenis aturan"
                        onChange={(e) => select(e.target.value)}
                    >
                        {(['rate', 'bundle', 'zone'] as const).map((k) => (
                            <option key={k} value={k}>
                                {names[k]}
                            </option>
                        ))}
                    </select>
                </label>
                {kind !== 'zone' && !product ? (
                    <p className="text-muted">Tambahkan barang ke inventaris terlebih dahulu.</p>
                ) : (
                    <Action onDone={close} key={kind} url="/rental/offers" label="Simpan aturan" params={{ kind }}>
                        {kind !== 'rate' && (
                            <label>
                                Nama {kind === 'zone' ? 'zona' : 'paket'}
                                <input className={field} name="name" required maxLength={80} />
                            </label>
                        )}
                        {kind === 'zone' ? (
                            <>
                                <label>
                                    Cabang
                                    <select className={field} name="target">
                                        {branches.map((b) => (
                                            <option key={b.id} value={b.id}>
                                                {b.name}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    Jarak total zona (km)
                                    <input className={field} required type="number" name="km" min={1} max={500} />
                                </label>
                            </>
                        ) : (
                            <label>
                                Barang utama
                                <select
                                    name="target"
                                    required
                                    className={field}
                                    value={id}
                                    onChange={(e) => choose(+e.target.value)}
                                >
                                    {data.products?.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name} · {branches.find((b) => b.id === p.branch_id)?.name}
                                        </option>
                                    ))}
                                </select>
                            </label>
                        )}
                        {kind === 'bundle' && (
                            <label>
                                Pasangan dalam paket
                                <select className={field} name="extra" required>
                                    <option value="">
                                        {extras?.length ? 'Pilih barang tambahan' : 'Tidak ada pasangan yang sesuai'}
                                    </option>
                                    {extras?.map((p) => (
                                        <option key={p.id} value={p.id}>
                                            {p.name}
                                        </option>
                                    ))}
                                </select>
                                <span className="text-xs text-muted">
                                    Pasangan harus punya cabang, pemilik, dan satuan sewa yang sama.
                                </span>
                            </label>
                        )}
                        {kind === 'rate' && (
                            <>
                                <div className="grid gap-2 sm:grid-cols-2">
                                    {['starts', 'ends'].map((k) => (
                                        <label key={k}>
                                            {k === 'starts' ? 'Mulai' : 'Sampai'}
                                            <input
                                                name={k}
                                                className={field}
                                                type="date"
                                                required
                                                defaultValue={today()}
                                            />
                                        </label>
                                    ))}
                                </div>
                                <label>
                                    <input type="checkbox" name="weekend" className="accent-lime" /> Hanya Sabtu dan
                                    Minggu
                                </label>
                                <p className="text-xs text-muted">
                                    Aturan terbaru yang cocok pada tanggal mulai berlaku sepanjang sewa.
                                </p>
                            </>
                        )}
                        <label>
                            {kind === 'zone'
                                ? 'Tarif per km (Rp)'
                                : kind === 'bundle'
                                  ? 'Diskon paket (%)'
                                  : 'Harga per ' + product?.unit + ' (Rp)'}
                            <input
                                className={field}
                                required
                                type="number"
                                name="value"
                                min={1}
                                max={kind === 'bundle' ? 90 : 100000000}
                            />
                        </label>
                    </Action>
                )}
            </div>
        </Dialog>
    );
}

export function Offers({ branches, data }: Pick<RentalProps, 'branches' | 'data'>) {
    const [adding, add] = useState(false);
    return (
        <>
            <RentalList
                rows={data.offers}
                title="Harga & paket"
                hint="Kelola tarif khusus, diskon paket, dan biaya antar jemput."
                placeholder="Cari aturan atau barang"
                filterLabel="Semua jenis"
                options={{ rate: names.rate, bundle: names.bundle, zone: names.zone }}
                local={{ text: (o) => o.name, filter: (o) => o.kind }}
                action={
                    <button type="button" className={primary} onClick={() => add(true)}>
                        Tambah aturan
                    </button>
                }
                empty={
                    <Empty icon="card" title="Belum ada aturan">
                        Pilih Tambah aturan untuk membuat tarif, paket, atau zona pengiriman pertama.
                    </Empty>
                }
            >
                {(o) => (
                    <article key={o.kind + o.id} className={row + ' flex-wrap'}>
                        <div className="min-w-0 flex-1 basis-52">
                            <p className="text-xs text-muted">{names[o.kind]}</p>
                            <h3 className="mt-1 font-semibold wrap-anywhere">{o.name}</h3>
                        </div>
                        <strong className="text-lime tabular-nums">
                            {o.kind === 'bundle' ? 'Diskon ' + o.value + '%' : money.format(o.value)}
                        </strong>
                        <Action
                            method="delete"
                            label="Hapus"
                            url={'/rental/offers/' + o.id}
                            params={{ kind: o.kind }}
                            confirm={'Hapus aturan ' + o.name + '?'}
                        />
                    </article>
                )}
            </RentalList>
            {adding && <OfferForm data={data} branches={branches} close={() => add(false)} />}
        </>
    );
}

type Accounts = Pick<RentalProps, 'branches' | 'account'>;

function MemberAccess({ account, branches, member }: Accounts & { member?: Member }) {
    const [role, setRole] = useState(member?.role ?? 'staff');
    return (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2">
            <label>
                Peran
                <select
                    name={member ? 'action' : 'role'}
                    value={role}
                    onChange={(e) => setRole(e.target.value as Member['role'])}
                    className={field}
                >
                    <option value="staff">Staf (pegawai)</option>
                    <option value="customer">Pelanggan</option>
                    {account.role === 'super_admin' && <option value="admin">Admin</option>}
                </select>
            </label>
            {role === 'staff' && (
                <label className="min-w-0">
                    Cabang staf
                    <select name="branch" required defaultValue={member?.staff_branch_id ?? ''} className={field}>
                        <option value="">Pilih cabang</option>
                        {branches.map((b) => (
                            <option key={b.id} value={b.id}>
                                {b.name}
                            </option>
                        ))}
                    </select>
                </label>
            )}
        </div>
    );
}

function NewMember({ account, branches, close }: Accounts & { close: () => void }) {
    return (
        <Dialog title="Tambah akun" onClose={close}>
            <Action url="/admin/users" label="Buat akun" onDone={close}>
                <label>
                    Nama lengkap
                    <input name="name" className={field} required maxLength={80} autoComplete="off" />
                </label>
                <label>
                    Alamat email
                    <input name="email" type="email" className={field} required maxLength={255} autoComplete="off" />
                </label>
                <MemberAccess account={account} branches={branches} />
                <label>
                    Kata sandi
                    <input
                        name="password"
                        type="password"
                        className={field}
                        autoComplete="new-password"
                        required
                        minLength={8}
                        aria-describedby="account-password-help"
                    />
                </label>
                <p id="account-password-help" className="text-xs leading-relaxed text-muted">
                    Gunakan minimal 8 karakter dengan huruf besar, huruf kecil, angka, dan simbol.
                </p>
                <label>
                    Ulangi kata sandi
                    <input
                        name="password_confirmation"
                        type="password"
                        className={field}
                        autoComplete="new-password"
                        required
                        minLength={8}
                    />
                </label>
            </Action>
        </Dialog>
    );
}

function MemberDetail({ m, account, branches, close }: Accounts & { m: Member; close: () => void }) {
    const blocked = m.blocks?.some((b) => !b.until);
    const url = '/rental/members/' + m.id;
    return (
        <Dialog title="Detail akun" onClose={close}>
            <div className="grid gap-3 text-sm">
                <div className="border-b border-line pb-4 wrap-anywhere">
                    <h3 className="text-base font-bold">
                        {m.name} · {roleLabels[m.role]}
                    </h3>
                    <p className="mt-1 text-muted">{m.email}</p>
                </div>
                {(m.role !== 'admin' || account.role === 'super_admin') && !blocked && (
                    <details>
                        <summary className="cursor-pointer py-2 font-semibold text-lime">Atur akses & cabang</summary>
                        <Action
                            onDone={close}
                            url={url}
                            method="patch"
                            label="Perbarui akses"
                            confirm={'Perbarui akses untuk ' + m.name + '?'}
                        >
                            <MemberAccess account={account} branches={branches} member={m} />
                        </Action>
                    </details>
                )}
                {m.role === 'customer' &&
                    (blocked ? (
                        <Action
                            onDone={close}
                            url={url}
                            method="patch"
                            label="Buka blokir"
                            params={{ action: 'unblock' }}
                        />
                    ) : (
                        <details>
                            <summary className="cursor-pointer py-2 font-semibold text-amber-200">
                                Blokir booking baru
                            </summary>
                            <Action
                                onDone={close}
                                url={url}
                                method="patch"
                                label="Blokir booking"
                                confirm={'Blokir booking baru untuk ' + m.name + '?'}
                                params={{ action: 'block' }}
                            >
                                <input
                                    className={field}
                                    name="reason"
                                    aria-label="Alasan pembatasan"
                                    placeholder="Alasan pembatasan"
                                    required
                                    maxLength={300}
                                />
                            </Action>
                        </details>
                    ))}
                {m.blocks?.map((b) => (
                    <p key={b.since} className="wrap-anywhere text-muted">
                        {formatTime(b.since)} · {b.reason} · {b.until ? 'Dibuka ' + formatTime(b.until) : 'Diblokir'}
                    </p>
                ))}
            </div>
        </Dialog>
    );
}

export function Members({ account, branches, data }: Accounts & Pick<RentalProps, 'data'>) {
    const [selected, select] = useState<Member | null>(null);
    const [adding, setAdding] = useState(false);
    const notice = usePage().flash.member_notice;
    return (
        <>
            {typeof notice === 'string' && (
                <p role="status" className="flex items-center gap-2 text-sm font-semibold wrap-anywhere text-lime">
                    <Icon name="check" className="size-4 shrink-0" /> {notice}
                </p>
            )}
            <RentalList
                key={typeof notice === 'string' ? notice : 'members'}
                rows={data.members}
                title="Akun pengguna"
                hint="Pilih akun untuk melihat peran, mengatur akses, atau meninjau riwayat blokir."
                placeholder="Cari nama atau email"
                filterLabel="Semua akun"
                options={{ customer: 'Pelanggan', staff: 'Staf', admin: 'Admin', blocked: 'Diblokir' }}
                action={
                    <button type="button" className={primary} onClick={() => setAdding(true)}>
                        <Icon name="plus" className="size-4" /> Tambah akun
                    </button>
                }
                empty={
                    <Empty icon="user" title="Belum ada akun lain">
                        Pilih Tambah akun untuk membuat akun staf atau pelanggan.
                    </Empty>
                }
            >
                {(m) => (
                    <button
                        type="button"
                        key={m.id}
                        className={row + ' w-full flex-wrap text-left hover:bg-white/3'}
                        onClick={() => select(m)}
                    >
                        <span className="hidden size-10 shrink-0 place-items-center rounded-full bg-white/5 font-bold text-lime sm:grid">
                            {m.name.slice(0, 1).toUpperCase()}
                        </span>
                        <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
                            <p className="font-semibold">{m.name}</p>
                            <p className="mt-1 text-muted">{m.email}</p>
                        </div>
                        {m.staff_branch_id && (
                            <p className="text-muted">{branches.find((b) => b.id === m.staff_branch_id)?.name}</p>
                        )}
                        {m.blocks?.some((b) => !b.until) ? (
                            <Badge tone="bad">Diblokir</Badge>
                        ) : (
                            <Badge>{roleLabels[m.role]}</Badge>
                        )}
                        <span className={link + ' ml-auto'}>
                            Detail <Icon name="down" className="size-4 -rotate-90" />
                        </span>
                    </button>
                )}
            </RentalList>
            {adding && <NewMember account={account} branches={branches} close={() => setAdding(false)} />}
            {selected && <MemberDetail m={selected} account={account} branches={branches} close={() => select(null)} />}
        </>
    );
}

export function Activity({ data }: Pick<RentalProps, 'data'>) {
    return (
        <RentalList
            rows={data.activity}
            title="Aktivitas rental"
            placeholder="Cari nama, kode booking, atau aktivitas"
            empty={
                <Empty icon="clock" title="Belum ada aktivitas">
                    Perubahan pada booking dan operasional sewa akan dicatat di sini.
                </Empty>
            }
        >
            {(a) => (
                <article key={a.id} className={row + ' flex-wrap'}>
                    <span className="hidden size-9 shrink-0 place-items-center rounded-xl bg-white/5 text-muted sm:grid">
                        <Icon name="clock" className="size-4" />
                    </span>
                    <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
                        <p className="font-medium">{a.label}</p>
                        <p className="mt-1 text-xs text-muted">
                            {a.name ?? 'Sistem'} · {formatTime(a.recorded_at)}
                        </p>
                    </div>
                    {a.booking_id && (
                        <Link className={link} href={bookingUrl + '&booking=' + a.booking_id}>
                            SB-{a.booking_id}
                            <Icon name="upRight" className="size-4" />
                        </Link>
                    )}
                </article>
            )}
        </RentalList>
    );
}
