import { Head, Link, router, useForm, usePage } from '@inertiajs/react';
import { useState } from 'react';
import { formatTime } from '../booking/catalog';
import type { Role } from '../booking/database';
import { Errors, field, Icon, primary, secondary, type IconName } from '../booking/ui';
import { DashboardLayout, dashboardNavigation, roleLabels } from '../layouts/DashboardLayout';

type Settings = {
    enabled: boolean;
    name: string;
    avatar: IconName;
    greeting: string;
    instructions: string;
    whatsapp: string | null;
    telegram: boolean;
    daily_limit: number;
    retention_days: number;
};
type Entry = { id: number; title: string; kind: string; published: boolean; state: string };
type Editor = Entry & { body: string; revision: number };
interface Props {
    account: { name: string; role: Role };
    settings: Settings;
    connections: {
        ai: boolean;
        telegram: boolean;
        provider: string;
        model: string | null;
        semantic: boolean;
        cost: number | null;
    };
    stats: {
        daily: number;
        monthly: number;
        pending: number;
        turns: number;
        input: number;
        output: number;
        embedding: number;
    };
    entries: Entry[];
    edit: Editor | null;
    conversations: { id: number; question: string; reason: string | null; follow_up: boolean; updated_ms: number }[];
    selected: number | null;
    history: { id: number; question: string; answer: string; reason: string | null; answered_ms: number }[];
    page: number;
    sources: number;
    filter: string | null;
}
const base = '/admin/chatbot';
const box = 'min-w-0 rounded-2xl border border-line bg-panel p-4 sm:p-5';
const label = 'grid min-w-0 content-start gap-2 text-sm font-semibold';
const hint = 'text-xs leading-relaxed font-normal text-muted';
const tabNames = ['Pengaturan', 'Pengetahuan', 'Percakapan'];
const states: Record<string, string> = {
    pending: 'Dalam antrean',
    processing: 'Memproses',
    draft: 'Draf',
    invalid: 'Teks tidak valid',
    ready: 'Terindeks',
    local: 'Terindeks lokal',
    waiting: 'Menunggu API',
    failed: 'Indeks gagal',
};
function go(tab: number, params: Record<string, string | number> = {}) {
    return (
        base +
        '?tab=' +
        tab +
        Object.entries(params)
            .map(([k, v]) => '&' + k + '=' + encodeURIComponent(v))
            .join('')
    );
}

export default function Chatbot(props: Props) {
    const { account, stats, settings, connections } = props;
    const page = usePage();
    const notice = page.flash.chat_notice;
    const initial = Number(new URLSearchParams(page.url.split('?')[1]).get('tab'));
    const [tab, setTab] = useState([1, 2].includes(initial) ? initial : 0);
    const cost =
        connections.cost === null
            ? 'Atur tarif'
            : (connections.cost / 100_000_000).toLocaleString('id-ID', {
                  style: 'currency',
                  currency: 'USD',
                  minimumFractionDigits: 4,
              });
    return (
        <>
            <Head title="AI Chatbot | SewaBray" />
            <DashboardLayout
                accountName={account.name}
                roleLabel={roleLabels[account.role]}
                section="AI Chatbot"
                navigation={dashboardNavigation(account.role)}
                onNavigate={(section) => {
                    if (section !== 'AI Chatbot') router.visit('/dashboard?section=' + encodeURIComponent(section));
                }}
                title="AI Chatbot"
                description="Pengaturan asisten, sumber jawaban, dan tindak lanjut pelanggan."
                compactMobile
                action={
                    <button className={secondary} type="button" onClick={() => router.reload()}>
                        Perbarui data
                    </button>
                }
            >
                <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                    {[
                        ['Percakapan hari ini', stats.daily, stats.monthly + ' bulan ini'],
                        ['Perlu ditinjau', stats.pending, 'Percakapan terbuka'],
                        ['Jawaban AI hari ini', stats.turns + ' / ' + settings.daily_limit, 'Termasuk upaya gagal'],
                        [
                            'Estimasi bulan ini',
                            cost,
                            (stats.input + stats.output + stats.embedding).toLocaleString('id-ID') + ' token',
                        ],
                    ].map(([title, value, detail]) => (
                        <div key={title} className={box}>
                            <p className={hint}>{title}</p>
                            <p className="my-1 text-xl font-bold tracking-tight text-lime sm:text-2xl">{value}</p>
                            <p className={hint}>{detail}</p>
                        </div>
                    ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className={hint}>
                        Token bulan ini · {stats.input.toLocaleString('id-ID')} masukan ·{' '}
                        {stats.output.toLocaleString('id-ID')} keluaran · {stats.embedding.toLocaleString('id-ID')}{' '}
                        embedding
                    </p>
                    <span className="max-w-full rounded-2xl bg-lime/10 px-3 py-1 text-xs font-semibold wrap-anywhere text-lime">
                        {!settings.enabled
                            ? 'Chat nonaktif'
                            : connections.ai && settings.daily_limit > 0
                              ? connections.provider + ' · ' + connections.model
                              : 'Bantuan dasar'}
                    </span>
                </div>
                <nav className="flex gap-4 overflow-x-auto border-b border-line" aria-label="Menu chatbot">
                    {tabNames.map((name, i) => (
                        <button
                            key={name}
                            type="button"
                            onClick={() => setTab(i)}
                            className={
                                'min-h-11 shrink-0 border-b-2 text-sm font-semibold ' +
                                (tab === i ? 'border-lime text-lime' : 'border-transparent text-muted hover:text-white')
                            }
                        >
                            {name}
                        </button>
                    ))}
                </nav>
                {typeof notice === 'string' && (
                    <p role="status" className="text-sm text-lime">
                        {notice}
                    </p>
                )}
                {tab === 0 && <Options settings={settings} connections={connections} />}
                {tab === 1 && <Knowledge {...props} key={props.edit?.id ?? 'new'} />}
                {tab === 2 && <Conversations {...props} />}
            </DashboardLayout>
        </>
    );
}

function Options({ settings, connections }: Pick<Props, 'settings' | 'connections'>) {
    const form = useForm({ ...settings, whatsapp: settings.whatsapp ?? '' });
    const { data, setData } = form;
    return (
        <form
            className={box + ' grid gap-5 md:grid-cols-2'}
            onSubmit={(e) => {
                e.preventDefault();
                form.patch(base, { preserveScroll: true });
            }}
        >
            <label className="flex items-center gap-3 font-semibold md:col-span-2">
                <input
                    type="checkbox"
                    className="size-5 accent-lime"
                    checked={data.enabled}
                    onChange={(e) => setData('enabled', e.target.checked)}
                />
                Tampilkan chatbot
            </label>
            <label className={label}>
                Nama asisten
                <input
                    className={field}
                    value={data.name}
                    required
                    maxLength={48}
                    onChange={(e) => setData('name', e.target.value)}
                />
            </label>
            <fieldset>
                <legend className="mb-2 text-sm font-semibold">Avatar</legend>
                <div className="flex gap-2">
                    {(['logo', 'chat', 'user', 'star'] as const).map((icon) => (
                        <button
                            key={icon}
                            type="button"
                            aria-label={'Avatar ' + icon}
                            aria-pressed={data.avatar === icon}
                            className={
                                'grid size-11 place-items-center rounded-xl border ' +
                                (data.avatar === icon ? 'border-lime bg-lime text-night' : 'border-line')
                            }
                            onClick={() => setData('avatar', icon)}
                        >
                            <Icon name={icon} />
                        </button>
                    ))}
                </div>
            </fieldset>
            <label className={label}>
                Pesan sambutan
                <textarea
                    className={field}
                    rows={4}
                    required
                    maxLength={350}
                    value={data.greeting}
                    onChange={(e) => setData('greeting', e.target.value)}
                />
            </label>
            <label className={label}>
                Gaya bahasa dan instruksi AI
                <textarea
                    className={field}
                    rows={4}
                    required
                    maxLength={900}
                    value={data.instructions}
                    onChange={(e) => setData('instructions', e.target.value)}
                />
                <span className={hint}>Gunakan arahan publik tanpa informasi rahasia.</span>
            </label>
            <label className={label}>
                Batas pertanyaan AI per hari
                <input
                    className={field}
                    type="number"
                    min={0}
                    max={100000}
                    required
                    value={data.daily_limit}
                    onChange={(e) => setData('daily_limit', Number(e.target.value))}
                />
                <span className={hint}>
                    Berlaku untuk semua pelanggan. Isi 0 untuk bantuan dasar. Pengindeksan dokumen dihitung terpisah.
                </span>
            </label>
            <label className={label}>
                Retensi percakapan (hari)
                <input
                    className={field}
                    type="number"
                    required
                    min={1}
                    max={365}
                    value={data.retention_days}
                    onChange={(e) => setData('retention_days', Number(e.target.value))}
                />
                <span className={hint}>Riwayat dihapus otomatis setelah batas ini sejak pesan terakhir.</span>
            </label>
            <label className={label}>
                WhatsApp admin
                <input
                    className={field}
                    type="tel"
                    placeholder="62…"
                    value={data.whatsapp}
                    onChange={(e) => setData('whatsapp', e.target.value)}
                />
                <span className={hint}>Kosongkan untuk menyembunyikan tombol.</span>
            </label>
            <div className="grid content-center gap-2">
                <label className="flex items-center gap-2 text-sm font-semibold">
                    <input
                        type="checkbox"
                        className="size-4 accent-lime"
                        checked={data.telegram}
                        onChange={(e) => setData('telegram', e.target.checked)}
                    />
                    Notifikasi Telegram
                </label>
                <p className={hint}>
                    {connections.telegram
                        ? 'Tujuan Telegram sudah dikonfigurasi.'
                        : 'Token bot dan ID chat perlu diisi di server.'}
                </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4 md:col-span-2">
                <div>
                    <Errors errors={form.errors} />
                    <p className={hint}>
                        {connections.ai
                            ? 'Penyedia AI di server · ' + connections.provider
                            : 'Konfigurasi ' +
                              connections.provider +
                              ' belum lengkap. Pencarian dasar dan FAQ tetap tersedia.'}
                    </p>
                    <p className={hint}>
                        Pencarian dokumen · {connections.semantic ? 'Embedding OpenAI' : 'Teks lokal PostgreSQL'}
                    </p>
                    {connections.cost === null && (
                        <p className={hint}>
                            Isi tarif masukan dan keluaran model di .env untuk melihat estimasi biaya.
                        </p>
                    )}
                </div>
                <button className={primary} disabled={form.processing}>
                    Simpan pengaturan
                </button>
            </div>
        </form>
    );
}

function Knowledge({ entries, edit, sources, connections }: Props) {
    const form = useForm({
        title: edit?.title ?? '',
        kind: edit?.kind ?? 'faq',
        body: edit?.body ?? '',
        published: edit?.published ?? false,
        revision: edit?.revision ?? 1,
        file: null as File | null,
    });
    const { data, setData } = form;
    const file = data.kind === 'file';
    const faq = data.kind === 'faq';
    return (
        <div className="grid min-w-0 gap-4 lg:grid-cols-2">
            <form
                className={box + ' grid content-start gap-4'}
                onSubmit={(e) => {
                    e.preventDefault();
                    if (edit) form.patch(base + '/knowledge/' + edit.id, { preserveState: 'errors' });
                    else form.post(base + '/knowledge', { preserveScroll: true, onSuccess: () => form.reset() });
                }}
            >
                <div className="flex items-center justify-between gap-2">
                    <h2 className="font-bold">{edit ? 'Periksa dan edit' : 'Tambah sumber'}</h2>
                    {edit && (
                        <Link href={go(1)} className="text-sm text-lime">
                            Batal
                        </Link>
                    )}
                </div>
                {!edit && (
                    <label className={label}>
                        Jenis sumber
                        <select
                            className={field}
                            value={data.kind}
                            onChange={(e) => setData({ ...data, kind: e.target.value, file: null, published: false })}
                        >
                            <option value="faq">FAQ</option>
                            <option value="note">Informasi bisnis</option>
                            <option value="file">Dokumen</option>
                        </select>
                    </label>
                )}
                <label className={label}>
                    {faq ? 'Pertanyaan' : 'Judul'}
                    <input
                        className={field}
                        required
                        maxLength={160}
                        value={data.title}
                        onChange={(e) => setData('title', e.target.value)}
                    />
                </label>
                {file ? (
                    <label className={label}>
                        PDF, DOCX, atau TXT
                        <input
                            className={field + ' file:mr-2 file:font-semibold file:text-lime'}
                            type="file"
                            required
                            accept=".pdf,.docx,.txt"
                            onChange={(e) => setData('file', e.target.files?.[0] ?? null)}
                        />
                        <span className={hint}>
                            Maksimal 2 MB dan 32.000 karakter. Gunakan PDF berteks. Dokumen menjadi draf sampai kamu
                            meninjau dan menerbitkan teksnya.
                        </span>
                    </label>
                ) : (
                    <>
                        <label className={label}>
                            {faq ? 'Jawaban' : 'Isi sumber'}
                            <textarea
                                className={field}
                                rows={edit ? 12 : 6}
                                required
                                maxLength={faq ? 1400 : 32000}
                                value={data.body}
                                onChange={(e) => setData('body', e.target.value)}
                            />
                        </label>
                        <label className="flex gap-2 text-sm">
                            <input
                                className="size-4 shrink-0 accent-lime"
                                type="checkbox"
                                checked={data.published}
                                onChange={(e) => setData('published', e.target.checked)}
                            />
                            <span>
                                Terbitkan untuk pelanggan dan izinkan kutipan dikirim ke penyedia AI yang dipilih di
                                server ({connections.provider}).
                                {connections.semantic && ' Teks juga dikirim ke OpenAI untuk membuat indeks.'}
                            </span>
                        </label>
                    </>
                )}
                <Errors errors={form.errors} />
                <button className={primary} disabled={form.processing}>
                    {file ? 'Unggah sebagai draf' : edit ? 'Simpan perubahan' : 'Tambah sumber'}
                </button>
            </form>
            <div className={box}>
                <h2 className="font-bold">Basis pengetahuan</h2>
                <p className={hint + ' mt-2'}>
                    Harga, stok, cabang, serta aturan pembayaran dibaca langsung dari sistem. Tambahkan jam operasional,
                    profil, syarat dan kebijakan di sini.
                </p>
                {entries.length === 0 && <p className="py-8 text-sm text-muted">Belum ada sumber tambahan.</p>}
                {entries.slice(0, 20).map((entry) => (
                    <div key={entry.id} className="mt-3 flex items-center gap-3 border-t border-line pt-3 text-sm">
                        <Link className="min-w-0 flex-1 hover:text-lime" href={go(1, { source: entry.id, sources })}>
                            <p className="truncate font-semibold">{entry.title}</p>
                            <p className={hint}>
                                {entry.kind.toUpperCase()} · {entry.published ? 'Publik' : 'Privat'} ·{' '}
                                {states[entry.state]}
                            </p>
                        </Link>
                        <Link className="text-lime" href={go(1, { source: entry.id, sources })}>
                            Edit
                        </Link>
                        <button
                            type="button"
                            className="text-red-300"
                            onClick={() => {
                                if (window.confirm('Hapus sumber dan seluruh indeksnya?'))
                                    router.delete(base + '/knowledge/' + entry.id, { preserveState: !edit });
                            }}
                        >
                            Hapus
                        </button>
                    </div>
                ))}
                <Pager page={sources} count={entries.length} href={(p) => go(1, { sources: p })} />
            </div>
        </div>
    );
}

function Conversations({ conversations, selected, history, filter, page }: Props) {
    const filters = { filter: filter ?? '', page };
    return (
        <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(280px,2fr)_3fr]">
            <div className={box}>
                <div className="mb-3 flex flex-wrap gap-3 text-sm font-bold">
                    {[
                        ['', 'Semua'],
                        ['pending', 'Tindak lanjut'],
                        ['failed', 'Tak terjawab'],
                    ].map(([key, title]) => (
                        <Link
                            key={key}
                            href={go(2, { filter: key })}
                            className={(filter ?? '') === key ? 'text-lime' : 'text-muted'}
                        >
                            {title}
                        </Link>
                    ))}
                </div>
                {conversations.length === 0 && <p className="py-6 text-sm text-muted">Belum ada percakapan di sini.</p>}
                {conversations.slice(0, 20).map((c) => (
                    <Link
                        key={c.id}
                        href={go(2, { ...filters, conversation: c.id }) + '#transkrip'}
                        className={
                            'block border-t border-line py-3 text-sm hover:text-lime ' +
                            (selected === c.id ? 'text-lime' : '')
                        }
                    >
                        <p className={hint}>
                            #{c.id} · {formatTime(c.updated_ms)} {c.follow_up ? '· Perlu ditinjau' : ''}
                        </p>
                        <p className="truncate font-semibold">{c.question}</p>
                        {c.reason && <span className="text-xs text-amber-200">{c.reason}</span>}
                    </Link>
                ))}
                <Pager page={page} count={conversations.length} href={(p) => go(2, { ...filters, page: p })} />
            </div>
            <div id="transkrip" className={box + ' scroll-mt-24'}>
                {selected ? (
                    <>
                        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                            <h2 className="font-bold">Percakapan #{selected}</h2>
                            <div className="flex items-center gap-3">
                                <button
                                    type="button"
                                    className={secondary}
                                    onClick={() =>
                                        router.patch(base + '/conversations/' + selected, {}, { preserveState: false })
                                    }
                                >
                                    Tandai selesai
                                </button>
                                <button
                                    className="text-sm text-red-300"
                                    type="button"
                                    onClick={() => {
                                        if (window.confirm('Hapus permanen semua pesan percakapan ini?'))
                                            router.delete(base + '/conversations/' + selected, {
                                                preserveState: false,
                                            });
                                    }}
                                >
                                    Hapus
                                </button>
                            </div>
                        </div>
                        {history.length > 50 && (
                            <Link
                                className="text-sm text-lime"
                                href={go(2, { ...filters, conversation: selected, before: history[49].id })}
                            >
                                Pesan sebelumnya
                            </Link>
                        )}
                        {history
                            .slice(0, 50)
                            .reverse()
                            .map((m) => (
                                <article
                                    key={m.id}
                                    className="grid gap-2 border-t border-line py-4 text-sm leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]"
                                >
                                    <p className={hint}>
                                        {formatTime(m.answered_ms)} {m.reason ? '· ' + m.reason : ''}
                                    </p>
                                    <p>
                                        <strong>Pelanggan · </strong>
                                        {m.question}
                                    </p>
                                    <p>
                                        <strong className="text-lime">Asisten · </strong>
                                        {m.answer}
                                    </p>
                                </article>
                            ))}
                    </>
                ) : (
                    <p className="text-sm text-muted">Pilih percakapan untuk melihat seluruh pesan.</p>
                )}
            </div>
        </div>
    );
}

function Pager({ page, count, href }: { page: number; count: number; href: (page: number) => string }) {
    return (
        <div className="mt-4 flex gap-4 text-sm font-semibold text-lime">
            {page > 1 && <Link href={href(page - 1)}>Sebelumnya</Link>}
            {count > 20 && <Link href={href(page + 1)}>Berikutnya</Link>}
        </div>
    );
}
