import { useState } from 'react';
import { money } from './catalog';
import { AddProductForm } from './DashboardForms';
import { Action, Approval, Badge, Empty, RentalList, approvalOptions, link, panel, row } from './RentalControls';
import { Dialog, field, Icon, primary } from './ui';
import type { Product, RentalProps } from './rental';

function EditProduct({ p, close }: { p: Product; close: () => void }) {
    return (
        <Dialog title="Kelola barang" onClose={close}>
            <div className="grid gap-4 text-sm">
                <h3 className="font-bold wrap-anywhere">{p.name}</h3>
                <p className="text-muted">
                    {p.orders} sewa selesai · {money.format(p.income)} dalam 30 hari terakhir
                </p>
                <Action
                    onDone={close}
                    url={'/inventory/' + p.id}
                    method="patch"
                    params={{ maintenance: p.maintenance, active: p.active }}
                    label="Simpan produk"
                >
                    <label>
                        Harga per {p.unit} (Rp)
                        <input className={field} name="price" type="number" min={1} required defaultValue={p.price} />
                    </label>
                    <label>
                        Stok
                        <input type="number" name="stock" className={field} min={0} required defaultValue={p.stock} />
                    </label>
                </Action>
            </div>
        </Dialog>
    );
}

export function Vendors({
    data,
    branches,
    categories,
    admin,
}: Pick<RentalProps, 'data' | 'branches' | 'categories'> & { admin: boolean }) {
    const own = data.vendors?.[0];
    const [adding, add] = useState(false);
    const [selected, select] = useState<Product | null>(null);
    if (admin)
        return (
            <RentalList
                rows={data.vendors}
                title="Mitra rental"
                hint="Tinjau pengajuan usaha dan lihat cabang pengelolanya."
                options={approvalOptions}
                placeholder="Cari usaha atau cabang"
                empty={
                    <Empty icon="user" title="Belum ada mitra">
                        Pengajuan kemitraan dari pelanggan akan muncul di sini.
                    </Empty>
                }
            >
                {(v) => (
                    <article className={row + ' flex-wrap'} key={v.user_id}>
                        <div className="min-w-0 flex-1 basis-40 wrap-anywhere">
                            <h3 className="font-bold">{v.name}</h3>
                            <p className="mt-1 text-muted">{branches.find((b) => b.id === v.branch_id)?.name}</p>
                        </div>
                        <Approval status={v.status} />
                        {v.status === 'pending' && (
                            <div className="flex flex-wrap gap-2">
                                {[true, false].map((approve) => (
                                    <Action
                                        key={String(approve)}
                                        url={'/rental/vendors/' + v.user_id}
                                        method="patch"
                                        label={approve ? 'Setujui' : 'Tolak'}
                                        params={{ approve }}
                                        confirm={(approve ? 'Setujui' : 'Tolak') + ' pengajuan ' + v.name + '?'}
                                    />
                                ))}
                            </div>
                        )}
                    </article>
                )}
            </RentalList>
        );
    if (!own || own.status === 'rejected')
        return (
            <section className={panel + ' grid gap-5 p-5 sm:p-6 md:grid-cols-2 md:gap-10'}>
                <div>
                    <span className="mb-4 grid size-11 place-items-center rounded-xl bg-lime/10 text-lime">
                        <Icon name="logo" />
                    </span>
                    <h2 className="text-xl font-bold tracking-tight">Jadi mitra SewaBray</h2>
                    <p className="mt-2 max-w-md leading-relaxed text-muted">
                        Sewakan barangmu lewat cabang pilihanmu. Setelah admin menyetujui pengajuan, kamu bisa
                        menambahkan barang dan mengatur harga sewa di sini.
                    </p>
                    {own && (
                        <p className="mt-4 wrap-anywhere text-amber-200">
                            Pengajuan {own.name} ditolak. Periksa data usaha sebelum mengajukan kembali.
                        </p>
                    )}
                </div>
                <Action url="/rental/vendors" label="Ajukan kemitraan">
                    <label>
                        Nama usaha
                        <input className={field} required name="name" maxLength={100} />
                    </label>
                    <label>
                        Cabang pengelola
                        <select name="branch" className={field}>
                            {branches.map((b) => (
                                <option value={b.id} key={b.id}>
                                    {b.name}
                                </option>
                            ))}
                        </select>
                    </label>
                </Action>
            </section>
        );
    return (
        <>
            <section className={panel + ' flex flex-wrap items-center justify-between gap-4 p-5'}>
                <div className="min-w-0 wrap-anywhere">
                    <h2 className="text-lg font-bold">{own.name}</h2>
                    <p className="mt-1 text-muted">{branches.find((b) => b.id === own.branch_id)?.name}</p>
                    {own.status === 'pending' && (
                        <p className="mt-2">Admin akan meninjau data usahamu. Cek statusnya di sini.</p>
                    )}
                </div>
                <Approval status={own.status} />
            </section>
            {own.status === 'approved' && (
                <RentalList
                    rows={data.products}
                    title="Barang saya"
                    placeholder="Cari nama barang"
                    options={{ active: 'Ditampilkan', hidden: 'Disembunyikan' }}
                    local={{ text: (p) => p.name, filter: (p) => (p.active ? 'active' : 'hidden') }}
                    action={
                        <button type="button" className={primary} onClick={() => add(true)}>
                            Tambah barang
                        </button>
                    }
                    empty={
                        <Empty icon="logo" title="Belum ada barang">
                            Pilih Tambah barang untuk mulai menyewakan produkmu.
                        </Empty>
                    }
                >
                    {(p) => (
                        <button
                            type="button"
                            className={row + ' w-full flex-wrap text-left hover:bg-white/3'}
                            key={p.id}
                            onClick={() => select(p)}
                        >
                            <div className="min-w-0 flex-1 basis-44 wrap-anywhere">
                                <h3 className="font-bold">{p.name}</h3>
                                <p className="mt-1 text-muted">
                                    {money.format(p.price)} per {p.unit} · Stok {p.stock}
                                </p>
                            </div>
                            <Badge tone={p.active ? 'good' : 'neutral'}>
                                {p.active ? 'Ditampilkan' : 'Disembunyikan'}
                            </Badge>
                            <span className={link}>
                                Kelola <Icon name="down" className="size-4 -rotate-90" />
                            </span>
                        </button>
                    )}
                </RentalList>
            )}
            {adding && (
                <Dialog title="Tambah barang mitra" onClose={() => add(false)} wide>
                    <AddProductForm
                        branches={branches.filter((b) => b.id === own.branch_id)}
                        categories={categories}
                        onDone={() => add(false)}
                    />
                </Dialog>
            )}
            {selected && <EditProduct p={selected} close={() => select(null)} />}
        </>
    );
}
