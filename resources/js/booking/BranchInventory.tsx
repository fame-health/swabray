import { useState } from 'react';
import { money } from './catalog';
import type { Branch, InventoryProduct } from './database';
import { categoryIcon, ProductImage, ProductStatus } from './ProductVisual';
import { field, Icon, secondary } from './ui';

export function BranchInventory({
    branches,
    inventory,
    onEdit,
}: {
    branches: Branch[];
    inventory: InventoryProduct[];
    onEdit?: (product: InventoryProduct) => void;
}) {
    const [branchId, setBranchId] = useState('');
    const [category, setCategory] = useState('');
    const visibleBranches = branches.filter((branch) => !branchId || branchId === String(branch.id));
    const matchingBranches = inventory.filter((product) => !branchId || branchId === String(product.branch_id));
    const categories = [...new Set(matchingBranches.map((product) => product.category))].sort();

    return (
        <section className="grid gap-5" aria-label="Barang per cabang">
            <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-line bg-panel p-4">
                <label className="grid gap-1.5 text-sm font-semibold">
                    Cabang
                    <select
                        value={branchId}
                        className={field}
                        onChange={(event) => {
                            setBranchId(event.target.value);
                            setCategory('');
                        }}
                    >
                        <option value="">Semua cabang</option>
                        {branches.map((branch) => (
                            <option key={branch.id} value={String(branch.id)}>
                                {branch.name}
                            </option>
                        ))}
                    </select>
                </label>
                <label className="grid gap-1.5 text-sm font-semibold">
                    Kategori
                    <select value={category} onChange={(event) => setCategory(event.target.value)} className={field}>
                        <option value="">Semua kategori</option>
                        {categories.map((name) => (
                            <option key={name} value={name}>
                                {name}
                            </option>
                        ))}
                    </select>
                </label>
            </div>
            {visibleBranches.map((branch) => {
                const products = matchingBranches.filter(
                    (product) => product.branch_id === branch.id && (!category || category === product.category),
                );
                const groups = [...new Set(products.map((product) => product.category))].sort();
                return (
                    <section
                        key={branch.id}
                        className="rounded-2xl border border-line bg-panel"
                        aria-label={branch.name}
                    >
                        <div className="flex items-center gap-3 border-b border-line p-4 sm:p-5">
                            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
                                <Icon name="pin" />
                            </span>
                            <div>
                                <h2 className="text-lg font-bold">{branch.name}</h2>
                                <p className="text-sm text-muted">
                                    {products.length} barang · {groups.length} kategori
                                </p>
                            </div>
                        </div>
                        {groups.length ? (
                            <div className={'grid gap-5 p-4 sm:p-5' + (groups.length > 1 ? ' lg:grid-cols-2' : '')}>
                                {groups.map((name) => (
                                    <section key={name} aria-label={name} className="min-w-0">
                                        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold">
                                            <Icon name={categoryIcon(name)} className="size-4 text-lime" />
                                            {name}
                                        </h3>
                                        <ul className="grid gap-3">
                                            {products
                                                .filter((product) => product.category === name)
                                                .map((product) => (
                                                    <BranchProductRow
                                                        key={product.id}
                                                        product={product}
                                                        onEdit={onEdit}
                                                    />
                                                ))}
                                        </ul>
                                    </section>
                                ))}
                            </div>
                        ) : (
                            <p className="p-5 text-sm text-muted">Belum ada barang untuk filter ini.</p>
                        )}
                    </section>
                );
            })}
        </section>
    );
}

export function BranchProductRow({
    product,
    onEdit,
    showCategory = false,
}: {
    product: InventoryProduct;
    onEdit?: ((product: InventoryProduct) => void) | undefined;
    showCategory?: boolean;
}) {
    return (
        <li className="flex min-w-0 items-start gap-3 rounded-xl border border-line bg-night/60 p-3">
            <ProductImage product={product} className="size-14 shrink-0 rounded-lg object-cover" />
            <div className="min-w-0 flex-1">
                <p className="font-semibold wrap-break-word">{product.name}</p>
                <p className="mt-1 text-xs text-muted">
                    {showCategory && <>{product.category} · </>}
                    {product.location}
                </p>
                <p className="mt-1 text-sm font-semibold">
                    {money.format(product.price)}{' '}
                    <span className="text-xs font-normal text-muted">/ {product.unit}</span>
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <ProductStatus product={product} />
                    {product.stock > 0 && (
                        <span className="text-xs text-muted">
                            {product.available_units} / {product.stock} unit
                        </span>
                    )}
                </div>
            </div>
            {onEdit && (
                <button
                    type="button"
                    className={secondary}
                    onClick={() => onEdit(product)}
                    aria-label={'Edit inventaris ' + product.name}
                >
                    Edit
                </button>
            )}
        </li>
    );
}
