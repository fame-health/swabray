import { App } from '@inertiajs/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, test } from 'vite-plus/test';
import Rental from '../resources/js/pages/Rental';
import Dashboard from '../resources/js/pages/Dashboard';
import { today } from '../resources/js/booking/catalog';
import type { RentalProps, RentalTab } from '../resources/js/booking/rental';

function render(role: RentalProps['account']['role'], tab: RentalTab, data: Partial<RentalProps['data']>, q = '') {
    const props: RentalProps = {
        account: { name: 'Rani', role },
        branches: [],
        categories: [],
        tab,
        query: { page: 1, size: 8, q, filter: '' },
        data: {
            phone: null,
            points: 0,
            waitingCount: 0,
            pending: 0,
            notices: null,
            waiting: null,
            changes: null,
            units: null,
            members: null,
            products: null,
            vendors: null,
            offers: null,
            activity: null,
            ...data,
        },
    };
    return renderToStaticMarkup(
        <App
            initialComponent={Rental}
            initialPage={{
                component: 'Rental',
                props: { ...props, errors: {} },
                url: '/rental?tab=' + tab,
                version: null,
                flash: {},
                rememberedState: {},
                rescuedProps: [],
            }}
        />,
    );
}

test('customer overview explains rewards and links directly to requests and availability', () => {
    const html = render('customer', 'ringkasan', { points: 25, pending: 2, waitingCount: 3 });
    expect(html).toContain('2.500');
    expect(html).toContain('2 menunggu persetujuan');
    expect(html).toContain('3 permintaan aktif');
    expect(html).toContain('href="/rental?tab=tunggu"');
    expect(html).toContain('Belum ada notifikasi');
    expect(html).not.toContain('Omzet sewa');
});

test('only managers see the user management shortcut and account form button', () => {
    for (const role of ['admin', 'super_admin'] as const) {
        expect(render(role, 'ringkasan', {})).toContain('aria-label="Manajemen User"');
        expect(render(role, 'akun', {})).toContain('Tambah akun');
    }
    for (const role of ['staff', 'customer'] as const) {
        const html = render(role, 'akun', {});
        expect(html).not.toContain('Manajemen User');
        expect(html).not.toContain('Tambah akun');
    }
});

test('admin overview ranks the full catalog but only renders the first eight results', () => {
    const products = Array.from({ length: 101 }, (_, i) => ({
        id: i + 1,
        name: 'Produk #' + (i + 1),
        price: 1000,
        income: 1000 * i,
        orders: i,
        usage: 10,
        costs: 0,
        branch_id: 1,
        unit: 'hari',
        stock: 1,
        active: true,
        maintenance: false,
        vendor_id: null,
        vendor_name: null,
    }));
    const html = render('admin', 'ringkasan', { products });
    expect(html).toContain('Produk #101');
    expect(html.match(/Produk #/g)).toHaveLength(8);
    expect(html).toContain('8 dari 101');
    expect(html).toContain('Halaman berikutnya');
});

test('staff can scan without loading QR labels for every row', () => {
    const units = [
        {
            id: 10,
            name: 'Kamera',
            branch: 'Bandung',
            condition: 'Baik',
            serviced: false,
            retired: false,
            repairs: null,
            history: null,
            total_rows: 1,
        },
    ];
    const html = render('staff', 'unit', { units });
    expect(html).toContain('Pindai QR');
    expect(html).toContain('Kamera');
    expect(html).not.toContain('Unduh label QR');
    expect(html).not.toContain('Menu pusat rental');
});

test('a failed search offers a reset and an empty waitlist explains how to join', () => {
    expect(render('customer', 'tunggu', {}, 'lensa')).toContain('Tampilkan semua');
    expect(render('customer', 'tunggu', {})).toContain('Saat stok habis');
});

test('a stock check from the waitlist opens the matching branch with the original booking details', () => {
    const date = today();
    const html = render('customer', 'tunggu', {
        waiting: [
            {
                id: 1,
                name: 'Kamera',
                slug: 'kamera',
                branch: 'Bandung',
                branch_id: 7,
                active: true,
                date,
                time: '16:30',
                duration: 4,
                quantity: 2,
                starts_at: 1,
                ends_at: 2,
                notified_at: 1,
            },
        ],
    });
    const url = html
        .match(/href="(\/dashboard\?section=Daftar%20Produk[^"]+product=kamera[^"]+)"/)?.[1]
        .replaceAll('&amp;', '&');
    if (!url) throw new Error('Missing link to the waitlisted product');
    const query = new URL(url, 'http://localhost').searchParams;
    const page = renderToStaticMarkup(
        <App
            initialComponent={Dashboard}
            initialPage={{
                component: 'Dashboard',
                url,
                version: null,
                flash: {},
                rememberedState: {},
                rescuedProps: [],
                props: {
                    errors: {},
                    account: { name: 'Rani', role: 'customer' },
                    metrics: { total: 0, active: 0, completed: 0, awaiting_payment: 0, revenue: null },
                    branches: [{ id: 7, name: 'Bandung', city: 'Bandung', address: null, maps_url: null }],
                    categories: [],
                    bookings: [],
                    activity: [],
                    inventory: [
                        {
                            id: 1,
                            slug: 'kamera',
                            name: 'Kamera',
                            price: 1000,
                            active: true,
                            maintenance: false,
                            stock: 3,
                            available_units: 3,
                            rented_units: 0,
                            branch_id: 7,
                            branch: 'Bandung',
                            city: 'Bandung',
                            location: 'Bandung',
                            vendor: null,
                            category: 'Kamera',
                            description: '',
                            image_key: null,
                            rating: null,
                            unit: 'jam',
                        },
                    ],
                    selectedProduct: query.get('product'),
                    selectedDate: query.get('date'),
                    selectedBooking: null,
                    selectedSection: query.get('section'),
                    bookingSettings: { deposit_rate: 20, late_fee_rate: 0 },
                    qrisEnabled: false,
                },
            }}
        />,
    );
    expect(page).toContain('value="16:30"');
    expect(page).toContain('value="' + date + '"');
    expect(page).toContain('value="4"');
    expect(page).toContain('value="2"');
});
