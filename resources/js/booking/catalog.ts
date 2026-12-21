import type { BookingRow } from './database';

export const money = new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 });
export const paymentMethods = { transfer_bank: 'Transfer bank', qris: 'QRIS', virtual_account: 'Virtual Account' };
const dateKey = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' });
const dateTime = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
});

export function today() {
    return dateKey.format(new Date());
}

export function formatTime(time: number) {
    return dateTime.format(time) + ' WIB';
}

export function startTime(date: string, time: string) {
    return Date.parse(`${date}T${time}:00+07:00`);
}

export const statusLabels = {
    pending: 'Menunggu pembayaran',
    confirmed: 'Dikonfirmasi',
    checkedIn: 'Sudah diambil',
    inUse: 'Sedang disewa',
    checkedOut: 'Sudah dikembalikan',
    completed: 'Selesai',
    cancelled: 'Dibatalkan',
    expired: 'Kedaluwarsa',
};

export type Status = keyof typeof statusLabels;

export function download(name: string, type: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function canDownloadInvoice(booking: BookingRow) {
    return (
        booking.paid_in_full &&
        (booking.late_fee_amount === 0 || booking.late_fee_paid_at !== null) &&
        ['confirmed', 'checked_in', 'in_use', 'checked_out', 'completed'].includes(booking.status)
    );
}
