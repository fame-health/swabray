import { useState } from 'react';
import { money } from './catalog';
import type { Branch, InventoryProduct } from './database';
import { ProductImage, ProductStatus } from './ProductVisual';
import { field, Icon, primary, secondary } from './ui';

interface ProductCardsProps {
    products: InventoryProduct[];
    onSelect: (slug: string) => void;
}

export function ProductDirectory({ products, branch, onSelect }: ProductCardsProps & { branch: Branch }) {
    const [query, setQuery] = useState('');
    const term = query.trim().toLowerCase();
    const visible = products.filter(
        (product) =>
            product.branch_id === branch.id &&
            [product.name, product.category, product.location].some((value) => value.toLowerCase().includes(term)),
    );

    return (
        <section aria-label="Produk yang bisa disewa" className="grid gap-3 sm:gap-4">
            <div className="rounded-2xl border border-line bg-panel p-3 sm:p-5">
                <label className="grid gap-1.5 text-sm font-semibold">
                    Cari produk
                    <input
                        className={field + ' max-sm:text-base!'}
                        type="search"
                        placeholder="Nama barang atau kategori"
                        value={query}
                        onChange={(event) => setQuery(event.target.value)}
                    />
                </label>
            </div>
            {visible.length ? (
                <ProductCards products={visible} onSelect={onSelect} />
            ) : (
                <p role="status" className="rounded-2xl border border-line bg-panel p-5 text-sm text-muted">
                    {term ? 'Produk tidak ditemukan di cabang ini.' : 'Belum ada produk di cabang ini.'}
                </p>
            )}
        </section>
    );
}

function ProductCards({ products, onSelect }: ProductCardsProps) {
    return (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {products.map((product) => {
                const available = canBook(product);
                const action = available ? 'Booking' : 'Lihat detail';
                return (
                    <article
                        key={product.id}
                        className="flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-line bg-panel p-3 sm:gap-0 sm:p-0"
                    >
                        <div className="grid grid-cols-[5rem_minmax(0,1fr)] items-start gap-3 sm:block">
                            <ProductImage
                                product={product}
                                className="aspect-square w-full rounded-lg object-cover sm:aspect-[2] sm:rounded-none"
                            />
                            <div className="grid min-w-0 gap-1 sm:px-4 sm:pt-4">
                                <h3 className="text-sm leading-snug font-bold wrap-break-word sm:text-base">
                                    {product.name}
                                </h3>
                                <p className="text-xs leading-snug wrap-break-word text-muted">
                                    {product.category} · {product.location}
                                </p>
                                <p className="mt-0.5 text-sm font-semibold text-lime">
                                    {money.format(product.price)}{' '}
                                    <span className="text-xs font-normal text-muted">/ {product.unit}</span>
                                </p>
                            </div>
                        </div>
                        <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 sm:border-0 sm:p-4">
                            <ProductStatus product={product} />
                            <button
                                type="button"
                                className={available ? primary : secondary}
                                aria-label={`${action} ${product.name} di ${product.branch}`}
                                onClick={() => onSelect(product.slug)}
                            >
                                {action} <Icon name="arrow" className="size-4 shrink-0" />
                            </button>
                        </div>
                    </article>
                );
            })}
        </div>
    );
}

export function ProductDetail({ product, onBook }: { product: InventoryProduct; onBook: () => void }) {
    return (
        <section className="grid gap-4">
            <ProductImage product={product} className="aspect-[2] w-full rounded-xl object-cover" />
            <div>
                <h3 className="text-lg leading-tight font-bold wrap-break-word sm:text-xl">{product.name}</h3>
                <p className="mt-1 text-sm text-muted">{product.category}</p>
            </div>
            {product.description && <p className="text-sm leading-relaxed wrap-break-word">{product.description}</p>}
            <dl className="grid gap-3 rounded-xl border border-line bg-night p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="text-muted">Tarif sewa</dt>
                    <dd>
                        <strong className="text-lime">{money.format(product.price)}</strong> / {product.unit}
                    </dd>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <dt className="text-muted">Stok saat ini</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                        <ProductStatus product={product} />
                        {product.stock > 0 && (
                            <span className="text-xs text-muted">{product.available_units} unit</span>
                        )}
                    </dd>
                </div>
                <div className="grid gap-1">
                    <dt className="text-muted">Lokasi pengambilan</dt>
                    <dd className="font-semibold wrap-break-word">
                        {product.branch} · {product.location}
                    </dd>
                </div>
            </dl>
            <button type="button" className={primary} disabled={!canBook(product)} onClick={onBook}>
                Lanjut booking <Icon name="arrow" className="size-4" />
            </button>
        </section>
    );
}

function canBook(product: InventoryProduct) {
    return product.active && !product.maintenance && product.stock > 0;
}
