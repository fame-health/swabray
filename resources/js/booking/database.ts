export type Role = 'customer' | 'staff' | 'admin' | 'super_admin';

export interface BookingSettings {
    deposit_rate: number;
    late_fee_rate: number;
}

export interface InventoryProduct {
    id: number;
    slug: string;
    name: string;
    description: string;
    branch_id: number;
    branch: string;
    vendor: string | null;
    category: string;
    city: string;
    location: string;
    unit: 'hari' | 'jam';
    price: number;
    stock: number;
    active: boolean;
    maintenance: boolean;
    image_key: string | null;
    rating: string | null;
    available_units: number;
    rented_units: number;
}

export type BookingStatus =
    | 'pending'
    | 'confirmed'
    | 'checked_in'
    | 'in_use'
    | 'checked_out'
    | 'completed'
    | 'cancelled'
    | 'expired';

export interface BookingRow {
    id: number;
    product: string;
    customer: string;
    walk_in: boolean;
    walk_in_phone: string | null;
    can_record_cash: boolean;
    city: string;
    branch: string;
    branch_address: string | null;
    branch_maps_url: string | null;
    quantity: number;
    destination: string | null;
    delivery_fee: number;
    period_rate: number;
    starts_at: number;
    ends_at: number;
    amount: number | null;
    payment_due_at: number;
    payment_option: 'legacy' | 'qris' | 'cash';
    deposit_rate: number;
    deposit_due: number | null;
    paid_amount: number | null;
    cash_due: boolean;
    paid_in_full: boolean;
    late_fee_rate: number;
    late_fee_amount: number;
    late_fee_paid_at: number | null;
    rental_unit: InventoryProduct['unit'];
    status: BookingStatus;
    payment_reference: string | null;
    payment_method: string | null;
    payment_rejection: string | null;
    qris_status: 'creating' | 'pending' | 'paid' | 'failed' | 'expired' | 'review' | null;
    qris_order_id: string | null;
    qris_url: string | null;
    qris_expires_at: number | null;
    qris_review_reason: string | null;
    collateral: string[];
    reviewed: boolean;
}

export interface Metrics {
    total: number;
    awaiting_payment: number;
    active: number;
    completed: number;
    revenue: number | null;
}

export interface Branch {
    id: number;
    name: string;
    city: string;
    address: string | null;
    maps_url: string | null;
}

export interface Category {
    id: number;
    name: string;
}

export interface Activity {
    id: number;
    booking_id: number | null;
    label: string;
    recorded_at: number;
    actor: string | null;
}
