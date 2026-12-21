import { useForm } from '@inertiajs/react';
import { useState } from 'react';
import { money } from './catalog';
import { Errors, Icon, primary, secondary } from './ui';

export function CashReceiptForm({
    endpoint,
    amount,
    fromFinance = false,
    done,
    label = 'Catat pembayaran tunai',
}: {
    endpoint: string;
    amount: number;
    fromFinance?: boolean;
    done?: () => void;
    label?: string;
}) {
    const [review, setReview] = useState(false);
    const form = useForm({ amount, from_finance: fromFinance });
    return (
        <div className="grid gap-2">
            {review ? (
                <>
                    <p className="text-sm text-muted">
                        Pastikan kasir sudah menerima {money.format(amount)} secara tunai.
                    </p>
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            className={primary}
                            disabled={form.processing}
                            onClick={() => {
                                form.transform(() => ({ amount, from_finance: fromFinance }));
                                form.post(endpoint, { preserveScroll: true, onSuccess: done });
                            }}
                        >
                            {form.processing ? 'Mencatat…' : 'Konfirmasi tunai diterima'}
                        </button>
                        <button
                            type="button"
                            className={secondary}
                            disabled={form.processing}
                            onClick={() => setReview(false)}
                        >
                            Kembali
                        </button>
                    </div>
                </>
            ) : (
                <button type="button" className={primary} onClick={() => setReview(true)}>
                    {label} <Icon name="card" className="size-4" />
                </button>
            )}
            <Errors errors={form.errors} />
        </div>
    );
}
