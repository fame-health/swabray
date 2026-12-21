import type { InventoryProduct } from './database';
import { Icon, type IconName } from './ui';

const categoryIcons: Record<string, IconName> = {
    Kamera: 'camera',
    Kendaraan: 'car',
    Ruangan: 'room',
    Outdoor: 'tent',
    Olahraga: 'trophy',
    Elektronik: 'monitor',
};

export function categoryIcon(category: string): IconName {
    return categoryIcons[category] ?? 'grid';
}

export function ProductImage({
    product,
    className,
}: {
    product: Pick<InventoryProduct, 'category' | 'image_key'>;
    className: string;
}) {
    return product.image_key ? (
        <img src={'/sewabray/' + encodeURIComponent(product.image_key) + '.webp'} alt="" className={className} />
    ) : (
        <div aria-hidden="true" className={className + ' grid place-items-center bg-night text-muted'}>
            <Icon name={categoryIcon(product.category)} className="size-9" />
        </div>
    );
}

export function ProductStatus({ product }: { product: InventoryProduct }) {
    let label = 'Tersedia';
    let tone = 'bg-lime/10 text-lime';

    if (!product.active) {
        label = 'Nonaktif';
        tone = 'bg-white/8 text-muted';
    } else if (product.maintenance) {
        label = 'Perawatan';
        tone = 'bg-amber-400/10 text-amber-300';
    } else if (product.stock === 0) {
        label = 'Stok habis';
        tone = 'bg-red-400/10 text-red-300';
    } else if (product.available_units === 0) {
        label = product.rented_units >= product.stock ? 'Sedang disewa' : 'Jadwal penuh';
        tone = 'bg-sky-400/10 text-sky-300';
    } else if (product.available_units <= 2) {
        label = 'Stok terbatas';
        tone = 'bg-amber-400/10 text-amber-300';
    }

    return (
        <span className={'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ' + tone}>
            <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
            {label}
        </span>
    );
}
