import { Head, router, useForm, usePage } from '@inertiajs/react';
import type { BookingSettings, Role } from '../booking/database';
import { Errors, field, Icon, primary, type IconName } from '../booking/ui';
import { VoucherSettings, type Voucher } from '../booking/VoucherSettings';
import { dashboardNavigation, DashboardLayout, roleLabels } from '../layouts/DashboardLayout';

interface Props {
    account: { name: string; role: Role };
    settings: BookingSettings;
    vouchers: Voucher[];
    now: number;
}

export default function Settings({ account, settings, vouchers, now }: Props) {
    const notice = usePage().flash.settings_notice;
    const form = useForm({
        deposit_rate: String(settings.deposit_rate),
        late_fee_rate: String(settings.late_fee_rate),
    });

    return (
        <>
            <Head title="Pengaturan | SewaBray" />
            <DashboardLayout
                accountName={account.name}
                roleLabel={roleLabels[account.role]}
                section="Pengaturan"
                navigation={dashboardNavigation(account.role)}
                onNavigate={(name) => {
                    if (name !== 'Pengaturan') router.visit('/dashboard?section=' + encodeURIComponent(name));
                }}
                title="Pengaturan"
                description="Kelola aturan penyewaan dan voucher untuk semua cabang."
                compactMobile
            >
                <form
                    aria-labelledby="rental-rates"
                    className="min-w-0 rounded-2xl border border-line bg-panel"
                    onSubmit={(event) => {
                        event.preventDefault();
                        form.transform(({ deposit_rate, late_fee_rate }) => ({
                            deposit_rate: Number(deposit_rate),
                            late_fee_rate: Number(late_fee_rate),
                        }));
                        form.patch('/admin/settings', { preserveScroll: true });
                    }}
                >
                    <div className="border-b border-line px-4 py-4 sm:px-5">
                        <h2 id="rental-rates" className="text-lg font-bold tracking-tight">
                            Aturan pembayaran
                        </h2>
                        <p className="mt-1 text-sm text-muted">Berlaku untuk booking baru.</p>
                    </div>
                    <div className="grid divide-y divide-line md:grid-cols-2 md:divide-x md:divide-y-0">
                        <RateField
                            label="Uang muka QRIS"
                            help="Dihitung dari total sewa setelah voucher. Pelunasan dilakukan di cabang."
                            icon="card"
                            minimum={1}
                            value={form.data.deposit_rate}
                            onChange={(value) => form.setData('deposit_rate', value)}
                        />
                        <RateField
                            label="Denda keterlambatan"
                            help="Dikenakan per jam atau hari sesuai satuan sewa. Isi 0% untuk menonaktifkan denda."
                            icon="clock"
                            minimum={0}
                            value={form.data.late_fee_rate}
                            onChange={(value) => form.setData('late_fee_rate', value)}
                        />
                    </div>
                    <div className="grid items-center gap-3 border-t border-line p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:px-5">
                        <div>
                            <Errors errors={form.errors} />
                            {typeof notice === 'string' && (
                                <p role="status" className="flex items-center gap-2 text-sm font-semibold text-lime">
                                    <Icon name="check" className="size-4 shrink-0" /> {notice}
                                </p>
                            )}
                        </div>
                        <button type="submit" className={primary} disabled={form.processing || !form.isDirty}>
                            {form.processing ? 'Menyimpan…' : 'Simpan pengaturan'}
                        </button>
                    </div>
                </form>
                <VoucherSettings vouchers={vouchers} now={now} />
            </DashboardLayout>
        </>
    );
}

function RateField({
    label,
    help,
    icon,
    minimum,
    value,
    onChange,
}: {
    label: string;
    help: string;
    icon: IconName;
    minimum: number;
    value: string;
    onChange: (value: string) => void;
}) {
    return (
        <div className="grid content-start gap-3 p-4 sm:p-5">
            <label className="flex flex-wrap items-center justify-between gap-2 text-sm font-semibold">
                <span className="flex items-center gap-2.5">
                    <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-lime/10 text-lime">
                        <Icon name={icon} className="size-4" />
                    </span>
                    {label}
                </span>
                <span className="relative w-23">
                    <input
                        className={field + ' pr-7 font-bold tabular-nums'}
                        type="number"
                        min={minimum}
                        max="100"
                        step="1"
                        required
                        value={value}
                        onChange={(event) => onChange(event.target.value)}
                    />
                    <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-y-0 right-3 grid place-items-center text-muted"
                    >
                        %
                    </span>
                </span>
            </label>
            <p className="text-sm leading-relaxed text-muted">{help}</p>
        </div>
    );
}
