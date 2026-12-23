import { Head, Link, router } from '@inertiajs/react';
import { DashboardLayout, dashboardNavigation, roleLabels } from '../layouts/DashboardLayout';
import { field } from '../booking/ui';
import { Activity, Members, Offers } from '../booking/RentalManagement';
import { Insights, Membership } from '../booking/RentalOverview';
import { BookingChanges, Waitlist } from '../booking/RentalRequests';
import { UnitList } from '../booking/RentalUnits';
import { Vendors } from '../booking/RentalVendors';
import type { RentalProps, RentalTab } from '../booking/rental';

const labels: Record<RentalTab, string> = {
    ringkasan: 'Ringkasan',
    pengajuan: 'Pengajuan',
    tunggu: 'Daftar tunggu',
    mitra: 'Mitra',
    unit: 'Unit & servis',
    harga: 'Harga & paket',
    akun: 'Akun',
    aktivitas: 'Aktivitas',
};
const adminTabs: RentalTab[] = ['ringkasan', 'pengajuan', 'unit', 'harga', 'akun', 'mitra', 'aktivitas'];
const customerTabs: RentalTab[] = ['ringkasan', 'pengajuan', 'tunggu', 'mitra'];
function tabUrl(tab: string) {
    return tab === 'ringkasan' ? '/rental' : '/rental?tab=' + tab;
}

function Navigation({ tab, admin, pending }: { tab: RentalTab; admin: boolean; pending: number }) {
    return (
        <nav aria-label="Menu pusat rental" className="min-w-0 sm:-mt-3">
            {admin && (
                <div className="flex flex-wrap items-center gap-3 md:hidden">
                    <label className="flex min-w-0 flex-1 items-center gap-3 text-sm font-medium text-muted">
                        Menu
                        <select
                            value={tab}
                            className={field + ' min-w-0 flex-1 bg-panel'}
                            onChange={(e) => router.visit(tabUrl(e.target.value))}
                        >
                            {adminTabs.map((t) => (
                                <option key={t} value={t}>
                                    {labels[t]}
                                    {t === 'pengajuan' && pending ? ' (' + pending + ')' : ''}
                                </option>
                            ))}
                        </select>
                    </label>
                    {pending > 0 && tab !== 'pengajuan' && (
                        <Link href={tabUrl('pengajuan')} className="text-sm font-semibold text-amber-200">
                            {pending} menunggu
                        </Link>
                    )}
                </div>
            )}
            <div
                className={
                    admin
                        ? 'hidden flex-wrap items-center gap-x-5 border-b border-line md:flex xl:gap-x-8'
                        : 'grid grid-cols-2 gap-1 rounded-xl border border-line bg-panel p-1 sm:flex sm:gap-x-7 sm:rounded-none sm:border-0 sm:border-b sm:bg-transparent sm:p-0'
                }
            >
                {(admin ? adminTabs : customerTabs).map((t) => (
                    <Link
                        key={t}
                        href={tabUrl(t)}
                        aria-current={t === tab ? 'page' : undefined}
                        className={
                            'inline-flex min-h-11 items-center justify-center gap-2 px-1 text-sm font-semibold transition sm:min-h-12 sm:border-b-2 ' +
                            (t === tab
                                ? 'rounded-lg bg-lime/10 text-lime sm:rounded-none sm:border-lime sm:bg-transparent'
                                : 'border-transparent text-muted hover:text-white')
                        }
                    >
                        {labels[t]}
                        {t === 'pengajuan' && pending > 0 && (
                            <span
                                aria-label={pending + ' menunggu persetujuan'}
                                className="rounded-md bg-amber-300/10 px-1.5 py-0.5 text-xs text-amber-200"
                            >
                                {pending}
                            </span>
                        )}
                    </Link>
                ))}
            </div>
        </nav>
    );
}

export default function Rental({ account, branches, categories, data, tab }: RentalProps) {
    const admin = account.role === 'admin' || account.role === 'super_admin';
    const staff = account.role === 'staff';
    const managingUsers = admin && tab === 'akun';
    const title = managingUsers ? 'Manajemen User' : 'Pusat rental';
    return (
        <>
            <Head title={managingUsers ? 'Manajemen User | SewaBray' : labels[tab] + ' · Pusat rental | SewaBray'} />
            <DashboardLayout
                accountName={account.name}
                roleLabel={roleLabels[account.role]}
                section={title}
                navigation={dashboardNavigation(account.role)}
                onNavigate={(s) => {
                    if (s === 'Manajemen User') router.visit(tabUrl('akun'));
                    else if (s === 'Pusat rental') router.visit('/rental');
                    else router.visit('/dashboard?section=' + encodeURIComponent(s));
                }}
                title={title}
                description={
                    managingUsers
                        ? 'Buat akun, atur peran, dan tentukan cabang tempat staf bekerja.'
                        : admin
                          ? 'Pantau kinerja cabang dan kelola kegiatan sewa.'
                          : staff
                            ? 'Pindai QR booking atau unit untuk memeriksa serah terima.'
                            : 'Cek poin, pengingat, dan perkembangan sewa kamu.'
                }
                compactMobile
            >
                {!staff && <Navigation tab={tab} admin={admin} pending={data.pending} />}
                {tab === 'ringkasan' &&
                    (admin ? <Insights branches={branches} data={data} /> : <Membership data={data} />)}
                {tab === 'pengajuan' && <BookingChanges rows={data.changes} admin={admin} />}
                {tab === 'tunggu' && <Waitlist data={data} />}
                {tab === 'unit' && <UnitList units={data.units} admin={admin} />}
                {tab === 'harga' && <Offers branches={branches} data={data} />}
                {managingUsers && <Members account={account} branches={branches} data={data} />}
                {tab === 'mitra' && <Vendors admin={admin} branches={branches} categories={categories} data={data} />}
                {tab === 'aktivitas' && <Activity data={data} />}
            </DashboardLayout>
        </>
    );
}
