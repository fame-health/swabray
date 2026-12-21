import type { Role, Branch, Category } from './database';

export type RentalTab = 'ringkasan' | 'pengajuan' | 'tunggu' | 'mitra' | 'unit' | 'akun' | 'harga' | 'aktivitas';
export type RentalQuery = { page: number; size: number; q: string; filter: string };
export type Product = {
    id: number;
    name: string;
    branch_id: number;
    vendor_id: number | null;
    vendor_name: string | null;
    unit: string;
    stock: number;
    price: number;
    active: boolean;
    maintenance: boolean;
    income: number;
    orders: number;
    usage: number;
    costs: number;
};
export type Unit = {
    id: number;
    name: string;
    branch: string;
    condition: string;
    retired: boolean;
    serviced: boolean;
    history: string | null;
    repairs:
        | {
              id: number;
              notes: string;
              cost: number;
              compensation: number;
              opened_at: number;
              closed_at: number | null;
          }[]
        | null;
};
export type Change = {
    id: number;
    booking_id: number;
    kind: 'move' | 'extend' | 'refund';
    name: string;
    customer: string;
    amount: number;
    status: 'pending' | 'approved' | 'rejected';
    reason: string;
    starts_at: number;
    ends_at: number;
    reference: string | null;
};
export type Member = {
    id: number;
    name: string;
    role: Role;
    email: string;
    staff_branch_id: number | null;
    blocks: { reason: string; since: number; until: number | null }[] | null;
};
export type RentalProps = {
    account: { name: string; role: Role };
    branches: Branch[];
    categories: Category[];
    tab: RentalTab;
    query: RentalQuery;
    data: {
        pending: number;
        waitingCount: number;
        phone: string | null;
        points: number;
        notices: { key: string; created_ms: number; body: string }[] | null;
        waiting:
            | {
                  id: number;
                  name: string;
                  quantity: number;
                  branch_id: number;
                  branch: string;
                  slug: string;
                  active: boolean;
                  date: string;
                  time: string;
                  duration: number;
                  starts_at: number;
                  ends_at: number;
                  notified_at: number | null;
              }[]
            | null;
        changes: Change[] | null;
        units: Unit[] | null;
        members: Member[] | null;
        products: Product[] | null;
        vendors:
            | { user_id: number; name: string; branch_id: number; status: 'pending' | 'approved' | 'rejected' }[]
            | null;
        offers: { id: number; name: string; kind: 'bundle' | 'rate' | 'zone'; value: number }[] | null;
        activity:
            | { id: number; name: string | null; label: string; recorded_at: number; booking_id: number | null }[]
            | null;
    };
};
export const names = {
    move: 'Pindah jadwal',
    extend: 'Perpanjangan',
    refund: 'Pengembalian dana',
    bundle: 'Paket',
    rate: 'Tarif khusus',
    zone: 'Antar jemput',
    pending: 'Menunggu persetujuan',
    approved: 'Disetujui',
    rejected: 'Ditolak',
};
