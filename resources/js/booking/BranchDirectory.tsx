import { Link, useForm } from '@inertiajs/react';
import { useEffect, useRef, useState, type Ref } from 'react';
import { BranchProductRow } from './BranchInventory';
import type { Branch, InventoryProduct } from './database';
import { Dialog, field, Icon, primary, secondary } from './ui';

function mapsSearch(...places: string[]) {
    const parameters = new URLSearchParams({ api: '1', query: places.filter(Boolean).join(', ') });
    return 'https://www.google.com/maps/search/?' + parameters.toString();
}

export function BranchDirectory({
    branches,
    inventory,
    canEdit,
}: {
    branches: Branch[];
    inventory: InventoryProduct[];
    canEdit: boolean;
}) {
    const [branchId, setBranchId] = useState<number | null>(null);
    const [editing, setEditing] = useState(false);
    const branchList = useRef<HTMLUListElement>(null);
    const backToBranches = useRef<HTMLButtonElement>(null);
    const lastBranchId = useRef<number | null>(null);
    const selected = branches.find(({ id }) => id === branchId);
    useEffect(() => {
        if (branchId !== null) {
            backToBranches.current?.focus({ preventScroll: true });
            backToBranches.current?.scrollIntoView({ block: 'nearest' });
        } else if (lastBranchId.current !== null) {
            branchList.current?.querySelector<HTMLButtonElement>(`[data-branch-id="${lastBranchId.current}"]`)?.focus();
        }
    }, [branchId]);

    if (!selected) {
        return (
            <div className="grid gap-3">
                <h2 className="text-lg font-bold">Pilih cabang</h2>
                <BranchPicker
                    branches={branches}
                    inventory={inventory}
                    listRef={branchList}
                    onSelect={(id) => {
                        lastBranchId.current = id;
                        setBranchId(id);
                    }}
                />
            </div>
        );
    }

    const branch = selected;
    const products = inventory.filter((product) => product.branch_id === branch.id);
    return (
        <section aria-label={'Detail ' + branch.name} className="grid gap-4">
            <button
                ref={backToBranches}
                type="button"
                onClick={() => setBranchId(null)}
                className={secondary + ' w-fit scroll-mt-20'}
            >
                <Icon name="arrow" className="size-4 rotate-180" /> Kembali ke daftar cabang
            </button>
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_290px] xl:grid-cols-[minmax(0,1fr)_315px]">
                <BranchStock key={branch.id} branch={branch} products={products} />
                <BranchMap branch={branch} products={products} onEdit={canEdit ? () => setEditing(true) : undefined} />
            </div>

            {editing && canEdit && (
                <Dialog title={'Edit lokasi ' + branch.name} onClose={() => setEditing(false)}>
                    <BranchLocationForm branch={branch} onDone={() => setEditing(false)} />
                </Dialog>
            )}
        </section>
    );
}

type BranchPickerProps = {
    branches: Branch[];
    inventory: InventoryProduct[];
    listRef?: Ref<HTMLUListElement>;
} & ({ onSelect: (id: number) => void } | { href: (id: number) => string });

export function BranchPicker(props: BranchPickerProps) {
    const { branches, inventory, listRef } = props;
    if (!branches.length) {
        return (
            <p className="rounded-2xl border border-line bg-panel p-6 text-sm text-muted">
                Belum ada cabang yang terdaftar.
            </p>
        );
    }

    const card =
        'group flex h-full w-full min-w-0 flex-col gap-4 rounded-2xl border border-line bg-panel p-4 text-left transition hover:border-lime/40 sm:p-5';
    return (
        <ul ref={listRef} aria-label="Daftar cabang" className="grid gap-3 sm:grid-cols-2 lg:gap-4 xl:grid-cols-3">
            {branches.map((branch) => {
                const products = inventory.filter((product) => product.branch_id === branch.id);
                const ready = products.filter((product) => product.available_units > 0).length;
                const content = (
                    <>
                        <span className="flex w-full items-center gap-3">
                            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
                                <Icon name="pin" />
                            </span>
                            <span className="min-w-0 flex-1">
                                <span className="block text-base leading-tight font-bold sm:text-lg">
                                    {branch.name}
                                </span>
                                <span className="mt-1 block text-sm text-muted">{branch.city}</span>
                            </span>
                            <Icon name="arrow" className="size-4 shrink-0 text-muted group-hover:text-lime" />
                        </span>
                        <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted sm:text-sm">
                            <span>{products.length} barang</span>
                            <span className={ready > 0 ? 'font-semibold text-lime' : ''}>{ready} tersedia</span>
                        </span>
                    </>
                );

                return (
                    <li key={branch.id} className="min-w-0">
                        {'href' in props ? (
                            <Link href={props.href(branch.id)} data-branch-id={branch.id} className={card}>
                                {content}
                            </Link>
                        ) : (
                            <button
                                type="button"
                                data-branch-id={branch.id}
                                className={card}
                                onClick={() => props.onSelect(branch.id)}
                            >
                                {content}
                            </button>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

function BranchMap({
    branch,
    products,
    onEdit,
}: {
    branch: Branch;
    products: InventoryProduct[];
    onEdit?: (() => void) | undefined;
}) {
    const locations = [...new Set(products.map((product) => product.location).filter(Boolean))].sort();
    const mapUrl = branch.maps_url || mapsSearch(branch.address ?? '', branch.city, 'Indonesia');
    const mapLabel = branch.maps_url
        ? 'Buka Google Maps'
        : branch.address
          ? 'Cari alamat di Google Maps'
          : 'Lihat area di Google Maps';

    return (
        <aside aria-label="Lokasi cabang" className="grid gap-3 lg:col-start-2 lg:row-start-1">
            <div className="relative isolate overflow-hidden rounded-2xl border border-line bg-panel p-4 sm:p-5">
                <div
                    aria-hidden="true"
                    className="absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_top_right,#d3fa5520,transparent_68%)]"
                />
                <span className="grid size-10 place-items-center rounded-xl bg-lime/12 text-lime">
                    <Icon name="pin" />
                </span>
                <h2 className="mt-3 text-lg font-bold">Lokasi cabang</h2>
                <p className="mt-1 text-sm leading-relaxed wrap-break-word text-muted">
                    {branch.address || branch.city + ', Indonesia'}
                </p>
                {!branch.address && !branch.maps_url && (
                    <p className="mt-2 text-xs leading-relaxed text-muted">
                        Peta menampilkan area kota. Gunakan area pengambilan untuk melihat lokasi barang.
                    </p>
                )}
                <a href={mapUrl} target="_blank" rel="noopener noreferrer" className={primary + ' mt-4 w-full'}>
                    {mapLabel}
                    <Icon name="upRight" className="size-4 shrink-0" />
                </a>
                {onEdit && (
                    <button type="button" onClick={onEdit} className={secondary + ' mt-2 w-full'}>
                        Edit lokasi
                    </button>
                )}
            </div>

            {locations.length > 0 && (
                <details className="group rounded-2xl border border-line bg-panel">
                    <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 rounded-2xl px-4 py-3 text-sm font-bold [&::-webkit-details-marker]:hidden">
                        <span>
                            Area pengambilan <span className="ml-1 font-normal text-muted">({locations.length})</span>
                        </span>
                        <Icon name="down" className="size-4 shrink-0 text-muted transition group-open:rotate-180" />
                    </summary>
                    <ul className="grid gap-1 border-t border-line p-2">
                        {locations.map((location) => (
                            <li key={location}>
                                <a
                                    href={mapsSearch(location, branch.city, 'Indonesia')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    aria-label={'Buka peta area ' + location}
                                    className="flex min-h-10 items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-sm text-muted transition hover:bg-night hover:text-lime"
                                >
                                    {location}
                                    <Icon name="upRight" className="size-4 shrink-0" />
                                </a>
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </aside>
    );
}

function BranchStock({ branch, products }: { branch: Branch; products: InventoryProduct[] }) {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('');
    const [availableOnly, setAvailableOnly] = useState(false);
    const categories = [...new Set(products.map((product) => product.category))].sort();
    const term = query.trim().toLowerCase();
    const visible = products.filter(
        (product) =>
            (!category || product.category === category) &&
            (!availableOnly || product.available_units > 0) &&
            [product.name, product.category, product.location].some((value) => value.toLowerCase().includes(term)),
    );
    const hasFilters = term || category || availableOnly;

    return (
        <section
            aria-labelledby="branch-stock-title"
            className="min-w-0 rounded-2xl border border-line bg-panel lg:col-start-1 lg:row-start-1"
        >
            <div className="border-b border-line p-4 sm:p-5">
                <h2 id="branch-stock-title" className="text-xl font-bold tracking-tight">
                    Barang di {branch.name}
                </h2>
                <p className="mt-1 text-sm text-muted">
                    {products.length} barang · {categories.length} kategori
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]">
                    <label className="relative min-w-0">
                        <span className="sr-only">Cari barang atau area pengambilan</span>
                        <Icon
                            name="search"
                            className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted"
                        />
                        <input
                            type="search"
                            className={field + ' pl-9'}
                            placeholder="Cari barang atau area"
                            value={query}
                            onChange={(event) => setQuery(event.target.value)}
                        />
                    </label>
                    <label className="min-w-0">
                        <span className="sr-only">Kategori barang</span>
                        <select
                            className={field}
                            value={category}
                            onChange={(event) => setCategory(event.target.value)}
                        >
                            <option value="">Semua kategori</option>
                            {categories.map((item) => (
                                <option key={item} value={item}>
                                    {item}
                                </option>
                            ))}
                        </select>
                    </label>
                </div>
                <div className="mt-3 flex min-h-6 flex-wrap items-center justify-between gap-2 text-sm">
                    <label className="flex min-h-7 items-center gap-2 font-semibold">
                        <input
                            type="checkbox"
                            checked={availableOnly}
                            onChange={(event) => setAvailableOnly(event.target.checked)}
                            className="accent-lime"
                        />
                        Tersedia saja
                    </label>
                    <p role="status" className="text-muted">
                        {visible.length} ditampilkan
                    </p>
                </div>
            </div>
            {visible.length > 0 ? (
                <ul className="grid gap-3 p-4 sm:grid-cols-2 sm:p-5 lg:grid-cols-1 xl:grid-cols-2">
                    {visible.map((product) => (
                        <BranchProductRow key={product.id} product={product} showCategory />
                    ))}
                </ul>
            ) : (
                <div className="grid justify-items-center gap-2 p-8 text-center">
                    <Icon name="search" className="size-5 text-lime" />
                    <p className="font-semibold">
                        {hasFilters ? 'Tidak ada barang yang cocok' : 'Belum ada barang di cabang ini'}
                    </p>
                    {hasFilters && (
                        <button
                            type="button"
                            onClick={() => {
                                setQuery('');
                                setCategory('');
                                setAvailableOnly(false);
                            }}
                            className="text-sm font-semibold text-lime hover:underline"
                        >
                            Hapus filter
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

function BranchLocationForm({ branch, onDone }: { branch: Branch; onDone: () => void }) {
    const form = useForm({ address: branch.address ?? '', maps_url: branch.maps_url ?? '' });

    return (
        <form
            className="grid gap-4"
            onSubmit={(event) => {
                event.preventDefault();
                form.transform(({ address, maps_url }) => ({
                    address: address.trim() || null,
                    maps_url: maps_url.trim() || null,
                }));
                form.put('/branches/' + branch.id + '/location', { preserveScroll: true, onSuccess: onDone });
            }}
        >
            <div className="grid gap-1.5">
                <label htmlFor="branch-location-address" className="text-sm font-semibold">
                    Alamat cabang
                </label>
                <textarea
                    id="branch-location-address"
                    className={field}
                    rows={3}
                    maxLength={500}
                    placeholder="Nama jalan, nomor, dan kecamatan"
                    value={form.data.address}
                    aria-invalid={Boolean(form.errors.address)}
                    aria-describedby={form.errors.address ? 'branch-address-error' : undefined}
                    onChange={(event) => {
                        form.setData('address', event.target.value);
                        form.clearErrors('address');
                    }}
                />
                {form.errors.address && (
                    <p role="alert" id="branch-address-error" className="text-sm text-amber-300">
                        {form.errors.address}
                    </p>
                )}
            </div>
            <div className="grid gap-1.5">
                <label htmlFor="branch-location-maps" className="text-sm font-semibold">
                    Tautan Google Maps
                </label>
                <input
                    id="branch-location-maps"
                    type="url"
                    className={field}
                    maxLength={2048}
                    placeholder="https://maps.app.goo.gl/…"
                    value={form.data.maps_url}
                    aria-invalid={Boolean(form.errors.maps_url)}
                    aria-describedby={form.errors.maps_url ? 'branch-maps-error' : 'branch-maps-help'}
                    onChange={(event) => {
                        form.setData('maps_url', event.target.value);
                        form.clearErrors('maps_url');
                    }}
                />
                {form.errors.maps_url ? (
                    <p role="alert" id="branch-maps-error" className="text-sm text-amber-300">
                        {form.errors.maps_url}
                    </p>
                ) : (
                    <p id="branch-maps-help" className="text-xs leading-relaxed text-muted">
                        Tempel tautan dari menu Bagikan di Google Maps untuk membuka titik cabang.
                    </p>
                )}
            </div>
            <button type="submit" disabled={form.processing} className={primary}>
                {form.processing ? 'Menyimpan…' : 'Simpan lokasi'}
            </button>
        </form>
    );
}
