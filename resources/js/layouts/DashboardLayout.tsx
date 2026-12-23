import { Link } from '@inertiajs/react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Role } from '../booking/database';
import { Icon, type IconName } from '../booking/ui';
import { ChatWidget } from '../chat/ChatWidget';

export type DashboardSection =
    | 'Ringkasan'
    | 'Booking'
    | 'Daftar Produk'
    | 'Finance'
    | 'Inventaris'
    | 'Cabang'
    | 'Manajemen User'
    | 'Pengaturan'
    | 'AI Chatbot'
    | 'Pusat rental'
    | 'Log aktivitas';

export interface DashboardNavItem {
    name: DashboardSection;
    label?: string;
    icon: IconName;
    mobileLabel?: string;
    href?: string;
}

export const roleLabels: Record<Role, string> = {
    customer: 'Pelanggan',
    staff: 'Staff',
    admin: 'Admin',
    super_admin: 'Super Admin',
};

export const productListPath = '/dashboard?section=Daftar%20Produk';

const dashboardItems: DashboardNavItem[] = [
    { name: 'Ringkasan', icon: 'grid' },
    { name: 'Booking', icon: 'ticket' },
    { name: 'Daftar Produk', icon: 'logo', mobileLabel: 'Produk', href: productListPath },
    { name: 'Pusat rental', icon: 'grid', mobileLabel: 'Rental', href: '/rental' },
    { name: 'Finance', icon: 'card', href: '/admin/finance' },
    { name: 'Inventaris', icon: 'logo' },
    { name: 'Cabang', icon: 'pin' },
    { name: 'Manajemen User', icon: 'user', mobileLabel: 'User', href: '/rental?tab=akun' },
    { name: 'Pengaturan', icon: 'settings', mobileLabel: 'Setelan', href: '/admin/settings' },
    { name: 'AI Chatbot', icon: 'chat', mobileLabel: 'Chatbot', href: '/admin/chatbot' },
    { name: 'Log aktivitas', icon: 'shield', mobileLabel: 'Log' },
];

export function dashboardNavigation(role: Role) {
    const manager = role === 'admin' || role === 'super_admin';
    const customer = role === 'customer';
    return dashboardItems
        .filter(
            ({ name }) =>
                (manager || !['Finance', 'Inventaris', 'Manajemen User', 'Pengaturan', 'AI Chatbot'].includes(name)) &&
                (name !== 'Daftar Produk' || customer) &&
                (name !== 'Cabang' || !customer) &&
                (name !== 'Log aktivitas' || role === 'super_admin'),
        )
        .map((item) => (customer && item.name === 'Booking' ? { ...item, label: 'Riwayat Booking' } : item));
}

interface LayoutProps {
    accountName: string;
    roleLabel: string;
    section: DashboardSection;
    navigation: DashboardNavItem[];
    onNavigate: (section: DashboardSection) => void;
    title: string;
    description: string;
    action?: ReactNode;
    compactMobile?: boolean;
    children: ReactNode;
}

export function DashboardLayout({
    accountName,
    roleLabel,
    section,
    navigation,
    onNavigate,
    title,
    description,
    action,
    compactMobile = false,
    children,
}: LayoutProps) {
    const scrollRegion = useRef<HTMLDivElement>(null);

    useEffect(() => {
        scrollRegion.current?.scrollTo(0, 0);
        window.scrollTo(0, 0);
    }, [section]);

    const navigationProps = { navigation, section, onNavigate };

    return (
        <div className="min-h-dvh bg-night lg:grid lg:h-dvh lg:grid-cols-[232px_minmax(0,1fr)] lg:overflow-hidden">
            <aside
                aria-label="Sidebar dashboard"
                className="hidden min-h-0 flex-col border-r border-line bg-panel/55 lg:flex"
            >
                <div className="flex h-16 shrink-0 items-center border-b border-line px-5">
                    <Brand />
                </div>
                <DashboardNavigation {...navigationProps} />
                <div className="mt-auto border-t border-line p-4">
                    <div className="flex min-h-14 items-center gap-3 px-2">
                        <span className="grid size-9 shrink-0 place-items-center rounded-full bg-lime/10 text-lime">
                            <Icon name="user" className="size-4" />
                        </span>
                        <div className="min-w-0">
                            <p title={accountName} className="truncate text-sm font-bold">
                                {accountName}
                            </p>
                            <p className="mt-0.5 text-xs text-muted">{roleLabel}</p>
                        </div>
                    </div>
                    <Link
                        as="button"
                        method="post"
                        href="/logout"
                        className="mt-2 flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-muted hover:bg-panel hover:text-white"
                    >
                        <Icon name="logout" className="size-[18px]" /> Keluar
                    </Link>
                </div>
            </aside>

            <div
                ref={scrollRegion}
                scroll-region=""
                className="min-w-0 lg:min-h-0 lg:overflow-y-auto lg:[scrollbar-gutter:stable] lg:has-[dialog[open]]:overflow-y-hidden"
            >
                <header
                    aria-label="Header dashboard"
                    className="sticky top-0 z-20 border-b border-line bg-night/95 backdrop-blur-sm"
                >
                    <div className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
                        <div className="lg:hidden">
                            <Brand />
                        </div>
                        <div className="hidden min-w-0 items-center gap-2 text-sm lg:flex">
                            <button
                                type="button"
                                onClick={() => onNavigate('Ringkasan')}
                                className="min-h-10 rounded-md font-semibold text-muted hover:text-white"
                            >
                                Dashboard
                            </button>
                            <Icon name="down" className="size-4 -rotate-90 text-muted" />
                            <span className="truncate font-semibold">
                                {navigation.find(({ name }) => name === section)?.label ?? section}
                            </span>
                        </div>
                        <Link
                            href="/"
                            className="hidden min-h-10 shrink-0 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-muted hover:border-muted hover:text-white lg:inline-flex"
                        >
                            Katalog <Icon name="arrow" className="size-4" />
                        </Link>
                        <div className="flex shrink-0 items-center gap-2 lg:hidden">
                            <span className="hidden max-w-24 truncate rounded-full bg-lime/10 px-2.5 py-1 text-xs font-semibold text-lime min-[360px]:inline-block">
                                {roleLabel}
                            </span>
                            <Link
                                as="button"
                                method="post"
                                href="/logout"
                                className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-lg border border-line px-3 text-sm font-semibold text-muted hover:text-white"
                            >
                                <Icon name="logout" className="size-4" /> Keluar
                            </Link>
                        </div>
                    </div>
                </header>

                <main className="mx-auto min-w-0 max-w-[1320px] px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8 lg:pb-8">
                    <div
                        className={`flex flex-col justify-start gap-3 border-b border-line py-3 sm:min-h-[116px] sm:flex-row sm:items-center sm:justify-between sm:gap-4 sm:py-5 ${compactMobile ? '' : 'min-h-[164px]'}`}
                    >
                        <div className="min-w-0">
                            <h1 className="text-[clamp(1.65rem,7.2vw,1.875rem)] leading-tight font-bold tracking-[-0.04em] sm:text-[38px]">
                                {title}
                            </h1>
                            <p className="mt-1.5 line-clamp-2 max-w-2xl text-sm leading-5 text-muted">{description}</p>
                        </div>
                        {action && <div className="flex shrink-0 flex-wrap items-center gap-2">{action}</div>}
                    </div>
                    <div className={`grid min-w-0 gap-5 sm:gap-6 sm:pt-6 ${compactMobile ? 'pt-3' : 'pt-5'}`}>
                        {children}
                    </div>
                </main>
            </div>

            <DashboardNavigation {...navigationProps} mobile />
            {roleLabel === roleLabels.customer && <ChatWidget dashboard />}
        </div>
    );
}

function Brand() {
    return (
        <Link
            href="/"
            aria-label="SewaBray, buka katalog"
            className="inline-flex min-h-11 shrink-0 items-center gap-2.5 rounded-lg text-xl font-bold"
        >
            <span className="grid size-9 place-items-center rounded-[10px] bg-lime text-night">
                <Icon name="logo" />
            </span>
            <span>
                Sewa<span className="text-lime">Bray</span>
            </span>
        </Link>
    );
}

function DashboardNavigation({
    navigation,
    section,
    onNavigate,
    mobile = false,
}: {
    navigation: DashboardNavItem[];
    section: DashboardSection;
    onNavigate: (section: DashboardSection) => void;
    mobile?: boolean;
}) {
    return (
        <nav
            aria-label={mobile ? 'Navigasi bawah dashboard' : 'Menu dashboard'}
            className={
                mobile
                    ? 'fixed inset-x-0 bottom-0 z-30 flex overflow-x-auto border-t border-line bg-panel/95 px-2 pb-[env(safe-area-inset-bottom)] shadow-[0_-10px_30px_#0003] backdrop-blur-sm lg:hidden'
                    : 'grid min-h-0 gap-1 overflow-y-auto p-4'
            }
        >
            {navigation.map(({ name, label = name, icon, mobileLabel, href }) => {
                const active = section === name;
                const tone = active ? 'text-lime' : 'text-muted hover:text-white';
                const className = mobile
                    ? `flex h-16 min-w-16 flex-1 flex-col items-center justify-center gap-1 px-1 text-[11px] leading-none font-semibold ${tone}`
                    : `flex h-11 min-w-0 items-center gap-3 rounded-xl border px-3 text-left text-sm font-semibold ${tone} ${active ? 'border-lime/20 bg-lime/10' : 'border-transparent hover:bg-panel'}`;
                const attributes = {
                    className,
                    'aria-label': label,
                    'aria-current': active ? ('page' as const) : undefined,
                };
                const content = (
                    <>
                        <span
                            className={
                                mobile
                                    ? 'grid h-7 w-11 max-w-full place-items-center rounded-full ' +
                                      (active ? 'bg-lime/16' : '')
                                    : 'grid size-5 place-items-center'
                            }
                        >
                            <Icon name={icon} className="size-[18px]" />
                        </span>
                        <span className="truncate">{mobile ? (mobileLabel ?? label) : label}</span>
                    </>
                );
                return href && !active ? (
                    <Link key={name} href={href} {...attributes}>
                        {content}
                    </Link>
                ) : (
                    <button key={name} type="button" onClick={() => onNavigate(name)} {...attributes}>
                        {content}
                    </button>
                );
            })}
        </nav>
    );
}
