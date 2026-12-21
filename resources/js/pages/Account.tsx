import { Head, Link } from '@inertiajs/react';
import { AccountForm } from '../booking/AccountForm';
import { Icon } from '../booking/ui';
import { ChatWidget } from '../chat/ChatWidget';

export default function Account({ register }: { register: boolean }) {
    const title = register ? 'Daftar akun pelanggan' : 'Masuk ke SewaBray';

    return (
        <main className="mx-auto flex min-h-screen max-w-[1080px] flex-col justify-center px-4 py-6 sm:px-8 sm:py-10">
            <ChatWidget />
            <Head title={title} />
            <header className="mb-5 flex flex-wrap items-center justify-between gap-3 sm:mb-7">
                <Link
                    href="/"
                    aria-label="SewaBray, halaman utama"
                    className="inline-flex items-center gap-2.5 text-xl font-bold"
                >
                    <span className="grid size-9 place-items-center rounded-[10px] bg-lime text-night">
                        <Icon name="logo" />
                    </span>
                    <span>
                        Sewa<span className="text-lime">Bray</span>
                    </span>
                </Link>
                <Link
                    href="/"
                    className="inline-flex min-h-10 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-muted hover:text-lime"
                >
                    <Icon name="arrow" className="size-4 rotate-180" /> Kembali ke katalog
                </Link>
            </header>

            <section className="grid overflow-hidden rounded-3xl border border-line bg-panel lg:grid-cols-[1.06fr_0.94fr]">
                <div className="p-5 sm:p-8 lg:p-10">
                    <nav
                        aria-label="Akses akun"
                        className="mb-6 grid grid-cols-2 gap-1 rounded-xl border border-line bg-night p-1 text-center text-sm font-bold"
                    >
                        {[
                            { href: '/login', label: 'Masuk', active: !register },
                            { href: '/register', label: 'Daftar', active: register },
                        ].map(({ href, label, active }) =>
                            active ? (
                                <span
                                    key={href}
                                    aria-current="page"
                                    className="rounded-lg bg-lime px-3 py-2.5 text-night"
                                >
                                    {label}
                                </span>
                            ) : (
                                <Link
                                    key={href}
                                    href={href}
                                    className="rounded-lg px-3 py-2.5 text-muted hover:bg-panel hover:text-white"
                                >
                                    {label}
                                </Link>
                            ),
                        )}
                    </nav>

                    <h1 className="text-[1.8rem] leading-tight font-bold tracking-[-0.035em] sm:text-4xl">{title}</h1>
                    <p className="mt-2 text-sm leading-relaxed text-muted">
                        {register
                            ? 'Daftar sebagai pelanggan untuk memesan barang dan melihat status penyewaan.'
                            : 'Gunakan email akun pelanggan, staff, atau admin untuk membuka dashboard.'}
                    </p>

                    <AccountForm key={String(register)} register={register} />
                </div>
                <img src="/sewabray/hero.webp" alt="" className="hidden size-full object-cover object-[59%] lg:block" />
            </section>
        </main>
    );
}
