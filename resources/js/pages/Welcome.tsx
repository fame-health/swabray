import { Head, Link, router } from '@inertiajs/react';
import { useState, useSyncExternalStore, type FormEvent } from 'react';
import { CatalogCheckout } from '../booking/CatalogCheckout';
import { money, today } from '../booking/catalog';
import type { BookingSettings, Branch, InventoryProduct, Role } from '../booking/database';
import { categoryIcon, ProductImage, ProductStatus } from '../booking/ProductVisual';
import { Icon, primary, secondary, type IconName } from '../booking/ui';
import { ChatWidget } from '../chat/ChatWidget';

const storageKey = 'sewabray-favorites';
const storageEvent = 'sewabray:favorites';
let memorySnapshot = '';

function readSnapshot() {
    try {
        return localStorage.getItem(storageKey) ?? memorySnapshot;
    } catch {
        return memorySnapshot;
    }
}

function subscribe(listener: () => void) {
    window.addEventListener('storage', listener);
    window.addEventListener(storageEvent, listener);
    return () => {
        window.removeEventListener('storage', listener);
        window.removeEventListener(storageEvent, listener);
    };
}

function readSaved(snapshot: string): string[] {
    try {
        const saved: unknown = JSON.parse(snapshot || '[]');
        return Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string') : [];
    } catch {
        return [];
    }
}

const steps: { title: string; body: string; icon: IconName }[] = [
    {
        title: 'Temukan kebutuhanmu',
        body: 'Pilih barang atau ruang yang mau kamu sewa dan tentukan jadwalnya.',
        icon: 'search',
    },
    {
        title: 'Booking dan bayar',
        body: 'Periksa total sewa, gunakan voucher jika ada, lalu selesaikan pembayaran.',
        icon: 'card',
    },
    {
        title: 'Ambil dan kembalikan',
        body: 'Tunjukkan kode booking saat pengambilan dan kembalikan sesuai jadwal.',
        icon: 'ticket',
    },
];

type Sort = 'popular' | 'price-asc' | 'price-desc';
const emptySearch = { query: '', branch: '', date: '' };

interface Props {
    account: string | null;
    accountRole: Role | null;
    inventory: InventoryProduct[];
    branches: Branch[];
    availabilityDate: string | null;
    initialProduct?: string | null;
    qrisEnabled: boolean;
    bookingSettings: BookingSettings;
}

export default function Welcome({
    account,
    accountRole,
    inventory,
    branches,
    availabilityDate,
    initialProduct,
    qrisEnabled,
    bookingSettings,
}: Props) {
    const saved = readSaved(useSyncExternalStore(subscribe, readSnapshot, () => ''));
    const [search, setSearch] = useState({ ...emptySearch, date: availabilityDate ?? '' });
    const [activeSearch, setActiveSearch] = useState(emptySearch);
    const [checkingDate, setCheckingDate] = useState(false);
    const [availableOnly, setAvailableOnly] = useState(false);
    const [category, setCategory] = useState('Semua');
    const [sort, setSort] = useState<Sort>('popular');
    const [savedOnly, setSavedOnly] = useState(false);
    const [menuOpen, setMenuOpen] = useState(false);
    const [selectedSlug, setSelectedSlug] = useState<string | null>(initialProduct ?? null);
    const selectedProduct = inventory.find((product) => product.slug === selectedSlug);
    const selectedBranch = branches.find((branch) => String(branch.id) === activeSearch.branch);
    const branchInventory = selectedBranch
        ? inventory.filter((product) => product.branch_id === selectedBranch.id)
        : inventory;
    const categories = ['Semua', ...new Set(branchInventory.map((product) => product.category))];
    const visible = branchInventory.filter((product) => {
        const terms = [product.name, product.category, product.location, product.city, product.branch]
            .join(' ')
            .toLowerCase();
        return (
            terms.includes(activeSearch.query.trim().toLowerCase()) &&
            (category === 'Semua' || category === product.category) &&
            (!savedOnly || saved.includes(product.slug)) &&
            (!availableOnly || product.available_units > 0)
        );
    });
    if (sort === 'price-asc') visible.sort((first, second) => first.price - second.price);
    if (sort === 'price-desc') visible.sort((first, second) => second.price - first.price);

    function goTo(section: string) {
        setMenuOpen(false);
        document.getElementById(section)?.scrollIntoView({
            behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
        });
    }

    function checkDate(date: string, done?: () => void) {
        if (date === (availabilityDate ?? '')) {
            done?.();
            return;
        }
        router.get('/', date ? { date } : {}, {
            only: ['inventory', 'availabilityDate'],
            preserveState: true,
            preserveScroll: true,
            replace: true,
            onStart: () => setCheckingDate(true),
            onSuccess: () => done?.(),
            onFinish: () => setCheckingDate(false),
        });
    }

    function submitSearch(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (search.branch !== activeSearch.branch) setCategory('Semua');
        setActiveSearch(search);
        setSavedOnly(false);
        checkDate(search.date, () => goTo('katalog'));
    }

    function selectBranch(branch: string) {
        setSearch({ ...search, branch });
        setActiveSearch({ ...activeSearch, branch });
        setCategory('Semua');
    }

    function resetFilters() {
        setSearch(emptySearch);
        setActiveSearch(emptySearch);
        setCategory('Semua');
        setSavedOnly(false);
        setAvailableOnly(false);
        checkDate('');
    }

    function toggleSaved(product: InventoryProduct) {
        memorySnapshot = JSON.stringify(
            saved.includes(product.slug) ? saved.filter((slug) => slug !== product.slug) : [...saved, product.slug],
        );
        try {
            localStorage.setItem(storageKey, memorySnapshot);
        } catch {
            // Keep favorites available for the current page when browser storage is blocked.
        }
        window.dispatchEvent(new Event(storageEvent));
    }

    const nav = (
        <>
            <button
                type="button"
                onClick={() => {
                    setSavedOnly(false);
                    goTo('katalog');
                }}
                className="text-left text-sm font-bold text-lime hover:text-white"
            >
                Jelajahi
            </button>
            <button
                type="button"
                onClick={() => goTo('cara-sewa')}
                className="text-left text-sm font-semibold text-muted hover:text-white"
            >
                Cara Sewa
            </button>
            <Link href="/dashboard" className="text-left text-sm font-semibold text-muted hover:text-white">
                Booking Saya
            </Link>
        </>
    );

    return (
        <>
            <Head title="SewaBray — Sewa apa aja, tanpa ribet" />
            <header className="border-b border-line/75 bg-night">
                <div className="relative mx-auto flex min-h-[73px] max-w-[1360px] items-center justify-between gap-1.5 px-5 sm:gap-4 sm:px-8 lg:px-12">
                    <button
                        type="button"
                        aria-label="SewaBray, kembali ke atas"
                        onClick={() => {
                            resetFilters();
                            goTo('awal');
                        }}
                    >
                        <Brand />
                    </button>
                    <nav
                        aria-label="Navigasi utama"
                        className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-8 md:flex"
                    >
                        {nav}
                    </nav>
                    <div className="flex min-w-0 items-center gap-1.5 sm:gap-3">
                        <button
                            type="button"
                            aria-label="Barang tersimpan"
                            aria-pressed={savedOnly}
                            className={`grid h-10 w-8 shrink-0 place-items-center rounded-xl transition hover:bg-panel sm:w-10 ${savedOnly ? 'text-lime' : 'text-muted'}`}
                            onClick={() => {
                                resetFilters();
                                setSavedOnly(!savedOnly);
                                goTo('katalog');
                            }}
                        >
                            <Icon name="heart" className="size-[22px]" />
                        </button>
                        <Link
                            href={account ? '/dashboard' : '/login'}
                            className="inline-flex min-h-10 min-w-0 max-w-38 items-center gap-1.5 rounded-xl border border-line px-2 text-sm font-bold hover:border-muted sm:gap-2.5 sm:px-4"
                        >
                            <Icon name="user" className="size-4 shrink-0" />
                            <span className="truncate">{account ?? 'Masuk'}</span>
                        </Link>
                        <button
                            type="button"
                            aria-label="Menu"
                            aria-expanded={menuOpen}
                            onClick={() => setMenuOpen(!menuOpen)}
                            className="grid h-10 w-8 shrink-0 place-items-center rounded-xl text-muted hover:bg-panel sm:w-10 md:hidden"
                        >
                            <Icon name={menuOpen ? 'close' : 'menu'} />
                        </button>
                    </div>
                </div>
                {menuOpen && (
                    <nav aria-label="Navigasi utama" className="grid gap-4 border-t border-line px-5 py-5 md:hidden">
                        {nav}
                    </nav>
                )}
            </header>

            <main id="awal" className="mx-auto max-w-[1360px] px-5 sm:px-8 lg:px-12">
                <section
                    aria-labelledby="hero"
                    className="relative mt-6 isolate overflow-hidden rounded-[26px] border border-[#303829] bg-[#161b12] sm:mt-7"
                >
                    <img
                        alt=""
                        src="/sewabray/hero.webp"
                        fetchPriority="high"
                        className="absolute inset-0 -z-20 size-full object-cover object-[64%_35%] opacity-60 sm:inset-auto sm:inset-y-0 sm:right-0 sm:h-full sm:w-[73%] sm:object-[center_45%] sm:opacity-100"
                    />
                    <div className="absolute inset-0 -z-10 bg-[linear-gradient(0deg,#121610_4%,#121610b8_49%,#12161014_100%)] sm:bg-[linear-gradient(90deg,#151b12_4%,#151b12_26%,#141a12de_39%,#141a1254_60%,#12161004_86%)]" />
                    <div className="relative flex min-h-[275px] flex-col justify-center px-6 pt-8 pb-6 sm:min-h-[305px] sm:px-10 sm:pt-6 sm:pb-5 lg:px-12">
                        <p className="mb-5 inline-flex w-fit items-center gap-2 rounded-full border border-lime/25 bg-lime/10 px-3 py-1.5 text-[11px] font-bold tracking-[0.12em] text-lime uppercase">
                            <span className="size-1.5 rounded-full bg-lime" /> Sewa harian &amp; per jam
                        </p>
                        <h1
                            id="hero"
                            className="text-[clamp(2.8rem,5.65vw,5.5rem)] leading-[0.94] font-bold tracking-[-0.066em]"
                        >
                            Sewa apa aja.
                            <br />
                            <span className="text-lime">Tanpa ribet.</span>
                        </h1>
                        <p className="mt-5 max-w-[355px] text-sm leading-relaxed text-[#d2d6c7] sm:text-[15px]">
                            Dari kamera sampai ruang meeting. Temukan, booking, dan sewa kebutuhanmu dalam satu tempat.
                        </p>
                    </div>
                    <form
                        onSubmit={submitSearch}
                        className="relative mx-4 mb-4 grid gap-2 rounded-2xl border border-[#414736] bg-[#1a1e17]/98 p-2.5 sm:mx-7 sm:mb-6 sm:grid-cols-[1.3fr_1fr_1fr_auto] sm:items-stretch sm:gap-0 lg:mx-10"
                    >
                        <label className="flex min-w-0 items-center gap-3 rounded-xl px-3 py-2 focus-within:bg-white/5 sm:rounded-r-none sm:border-r sm:border-line lg:px-4">
                            <Icon name="search" className="size-5 shrink-0 text-lime" />
                            <span className="grid min-w-0 flex-1 gap-0.5">
                                <span className="text-xs font-bold text-white">Apa yang kamu cari?</span>
                                <input
                                    type="search"
                                    value={search.query}
                                    onChange={(event) => setSearch({ ...search, query: event.target.value })}
                                    placeholder="Kamera, tenda, motor..."
                                    className="w-full bg-transparent text-sm text-white placeholder:text-muted focus:outline-none"
                                />
                            </span>
                        </label>
                        <label className="flex min-w-0 items-center gap-3 rounded-xl px-3 py-2 focus-within:bg-white/5 sm:rounded-none sm:border-r sm:border-line lg:px-5">
                            <Icon name="pin" className="size-5 shrink-0 text-lime" />
                            <span className="grid min-w-0 flex-1 gap-0.5">
                                <span className="text-xs font-bold text-white">Cabang</span>
                                <select
                                    value={search.branch}
                                    onChange={(event) => setSearch({ ...search, branch: event.target.value })}
                                    className="w-full truncate bg-transparent text-sm text-muted focus:outline-none"
                                >
                                    <option value="">Semua cabang</option>
                                    {branches.map((branch) => (
                                        <option key={branch.id} value={String(branch.id)}>
                                            {branch.name}
                                        </option>
                                    ))}
                                </select>
                            </span>
                        </label>
                        <label className="flex min-w-0 items-center gap-3 rounded-xl px-3 py-2 focus-within:bg-white/5 lg:px-5">
                            <Icon name="calendar" className="size-5 shrink-0 text-lime" />
                            <span className="grid min-w-0 flex-1 gap-0.5">
                                <span className="text-xs font-bold text-white">Tanggal mulai</span>
                                <input
                                    type="date"
                                    value={search.date}
                                    min={today()}
                                    onChange={(event) => setSearch({ ...search, date: event.target.value })}
                                    className="min-h-5 w-full min-w-0 bg-transparent text-sm text-muted focus:outline-none"
                                />
                            </span>
                        </label>
                        <button
                            className={`${primary} sm:self-stretch sm:px-4 lg:px-7`}
                            type="submit"
                            disabled={checkingDate}
                        >
                            <Icon name="search" className="size-[17px]" />{' '}
                            <span>{checkingDate ? 'Mengecek...' : 'Cari Sewa'}</span>
                        </button>
                    </form>
                </section>

                <section id="katalog" aria-labelledby="catalog" className="mt-8 scroll-mt-6">
                    <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Pilih cabang">
                        <span className="mr-1 text-sm font-semibold text-muted">Cabang</span>
                        {[
                            { id: '', name: 'Semua cabang' },
                            ...branches.map((branch) => ({ id: String(branch.id), name: branch.name })),
                        ].map((branch) => (
                            <button
                                key={branch.id}
                                type="button"
                                aria-pressed={activeSearch.branch === branch.id}
                                onClick={() => selectBranch(branch.id)}
                                className={
                                    'inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold ' +
                                    (activeSearch.branch === branch.id
                                        ? 'border-lime/40 bg-lime/10 text-lime'
                                        : 'border-line bg-panel text-white hover:border-muted')
                                }
                            >
                                {branch.id && <Icon name="pin" className="size-4" />}
                                {branch.name}
                            </button>
                        ))}
                    </div>
                    <div
                        className="-mx-5 flex gap-2.5 overflow-x-auto px-5 py-1 [scrollbar-width:none] sm:mx-0 sm:flex-wrap sm:px-0"
                        role="group"
                        aria-label="Kategori penyewaan"
                    >
                        {categories.map((label) => (
                            <button
                                key={label}
                                type="button"
                                onClick={() => setCategory(label)}
                                aria-pressed={category === label}
                                className={`flex min-h-10 shrink-0 items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold transition ${category === label ? 'border-lime bg-lime text-night' : 'border-line bg-panel text-[#e5e7db] hover:border-muted'}`}
                            >
                                <Icon name={categoryIcon(label)} className="size-[17px]" />
                                {label}
                            </button>
                        ))}
                    </div>
                    <div className="mt-7 flex flex-wrap items-end justify-between gap-3">
                        <div>
                            <h2 id="catalog" className="text-3xl font-bold tracking-[-0.04em] sm:text-[36px]">
                                {savedOnly
                                    ? 'Barang tersimpan'
                                    : selectedBranch
                                      ? 'Barang di ' + selectedBranch.name
                                      : 'Katalog penyewaan'}
                            </h2>
                            <p className="mt-1 text-sm text-muted" aria-live="polite">
                                {visible.length} pilihan sewa
                                {availabilityDate
                                    ? ' · Ketersediaan ' + availabilityDate + ', mulai 09.00 WIB'
                                    : ' · Status saat ini'}
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <label className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm font-semibold">
                                <input
                                    type="checkbox"
                                    className="accent-lime"
                                    checked={availableOnly}
                                    onChange={(event) => setAvailableOnly(event.target.checked)}
                                />
                                Tersedia saja
                            </label>
                            <label className="flex min-h-10 items-center gap-2 rounded-xl border border-line bg-panel px-3 text-sm text-muted">
                                <Icon name="sort" className="size-4" />
                                <select
                                    aria-label="Urutkan katalog"
                                    value={sort}
                                    onChange={(event) => setSort(event.target.value as Sort)}
                                    className="bg-transparent py-2 text-sm font-semibold text-white"
                                >
                                    <option value="popular">Terpopuler</option>
                                    <option value="price-asc">Harga terendah</option>
                                    <option value="price-desc">Harga tertinggi</option>
                                </select>
                            </label>
                        </div>
                    </div>
                    {(activeSearch.query || selectedBranch || availabilityDate || savedOnly || availableOnly) && (
                        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">
                            <span>
                                {[activeSearch.query, savedOnly && 'Tersimpan', availableOnly && 'Tersedia saja']
                                    .filter(Boolean)
                                    .join(' · ')}
                            </span>
                            <button
                                type="button"
                                onClick={resetFilters}
                                className="font-semibold text-lime hover:underline"
                            >
                                Hapus filter
                            </button>
                        </div>
                    )}
                    {visible.length === 0 ? (
                        <div className="mt-5 grid justify-items-center gap-3 rounded-2xl border border-line bg-panel p-10 text-center">
                            <Icon name={savedOnly ? 'heart' : 'search'} className="size-8 text-lime" />
                            <p className="text-lg font-bold">
                                {savedOnly ? 'Belum ada barang tersimpan' : 'Tidak ada pilihan yang cocok'}
                            </p>
                            <button type="button" className={secondary} onClick={resetFilters}>
                                Lihat semua pilihan
                            </button>
                        </div>
                    ) : (
                        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                            {visible.map((product) => (
                                <ProductCard
                                    key={product.id}
                                    product={product}
                                    saved={saved.includes(product.slug)}
                                    onSave={() => toggleSaved(product)}
                                    onSelect={() => setSelectedSlug(product.slug)}
                                />
                            ))}
                        </div>
                    )}
                </section>

                <section id="cara-sewa" aria-labelledby="how" className="my-16 scroll-mt-6 border-t border-line pt-10">
                    <h2 id="how" className="text-3xl font-bold tracking-tight">
                        Cara sewa
                    </h2>
                    <div className="mt-5 grid gap-4 sm:grid-cols-3">
                        {steps.map((step) => (
                            <div key={step.title} className="rounded-2xl border border-line bg-panel p-5 sm:p-6">
                                <span className="grid size-10 place-items-center rounded-xl bg-lime/10 text-lime">
                                    <Icon name={step.icon} />
                                </span>
                                <h3 className="mt-4 font-bold">{step.title}</h3>
                                <p className="mt-2 text-sm leading-relaxed text-muted">{step.body}</p>
                            </div>
                        ))}
                    </div>
                </section>
            </main>

            <footer className="border-t border-line">
                <div className="mx-auto flex max-w-[1360px] flex-wrap items-center justify-between gap-4 px-5 py-7 sm:px-8 lg:px-12">
                    <Brand />
                    <p className="text-sm text-muted">Demo penyewaan · Bandung dan Jakarta</p>
                    <Link
                        href="/dashboard"
                        className="flex items-center gap-2 text-sm font-semibold text-muted hover:text-lime"
                    >
                        <Icon name="shield" className="size-4" /> Dashboard
                    </Link>
                </div>
            </footer>
            <ChatWidget key={account} onProduct={setSelectedSlug} />
            {selectedProduct && (
                <CatalogCheckout
                    key={selectedProduct.slug}
                    product={selectedProduct}
                    date={availabilityDate}
                    role={accountRole ?? null}
                    qrisEnabled={qrisEnabled}
                    settings={bookingSettings}
                    onClose={() => setSelectedSlug(null)}
                />
            )}
        </>
    );
}

function Brand() {
    return (
        <span className="inline-flex items-center gap-2.5">
            <span className="grid size-[35px] place-items-center rounded-[10px] bg-lime text-night">
                <Icon name="logo" className="size-[21px]" />
            </span>
            <span className="text-[23px] leading-none font-bold tracking-[-0.06em] text-white">
                Sewa<span className="text-lime">Bray</span>
            </span>
        </span>
    );
}

function ProductCard({
    product,
    saved,
    onSave,
    onSelect,
}: {
    product: InventoryProduct;
    saved: boolean;
    onSave: () => void;
    onSelect: () => void;
}) {
    return (
        <article className="group relative overflow-hidden rounded-2xl border border-line bg-panel transition hover:border-[#66734c]">
            <div className="relative overflow-hidden">
                <ProductImage
                    product={product}
                    className="aspect-[1.7] w-full object-cover transition duration-500 group-hover:scale-[1.04] motion-reduce:transition-none"
                />
                <span className="absolute top-3 left-3 rounded-md border border-white/15 bg-night/90 px-2.5 py-1 text-xs font-semibold">
                    {product.category}
                </span>
            </div>
            <button
                type="button"
                onClick={onSave}
                aria-label={`Simpan ${product.name}`}
                aria-pressed={saved}
                className={`absolute top-3 right-3 z-10 grid size-9 place-items-center rounded-full border border-white/15 bg-night/90 transition hover:border-lime ${saved ? 'text-lime' : 'text-white'}`}
            >
                <Icon name="heart" className={`size-[19px] ${saved ? 'fill-current' : ''}`} />
            </button>
            <div className="p-4">
                <div className="flex items-start justify-between gap-2">
                    <h3 className="min-w-0 text-base leading-tight font-bold sm:text-[17px]">
                        <button
                            type="button"
                            onClick={onSelect}
                            aria-haspopup="dialog"
                            aria-label={`Booking ${product.name}, ${product.branch}`}
                            className="text-left after:absolute after:inset-0 focus-visible:outline-offset-4"
                        >
                            {product.name}
                        </button>
                    </h3>
                    {product.rating && (
                        <span className="flex shrink-0 items-center gap-1 text-xs font-bold">
                            <Icon name="star" className="size-3.5 fill-lime text-lime" />
                            {product.rating.replace('.', ',')}
                        </span>
                    )}
                </div>
                <p className="mt-2 flex items-center gap-1.5 text-sm text-muted">
                    <Icon name="pin" className="size-3.5" />
                    {product.location} · {product.city}
                    {product.vendor && ' · ' + product.vendor}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <ProductStatus product={product} />
                    {product.available_units > 0 && (
                        <span className="text-xs text-muted">{product.available_units} unit</span>
                    )}
                </div>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-line pt-3">
                    <p>
                        <strong className="text-[17px] leading-none text-lime">{money.format(product.price)}</strong>
                        <span className="ml-1 text-xs text-muted">/ {product.unit}</span>
                    </p>
                    <span className="flex items-center gap-1 text-xs font-semibold text-muted group-hover:text-lime">
                        Booking <Icon name="upRight" className="size-4" />
                    </span>
                </div>
            </div>
        </article>
    );
}
