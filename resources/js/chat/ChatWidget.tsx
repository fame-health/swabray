import { Link } from '@inertiajs/react';
import { useEffect, useRef, useState } from 'react';
import { money } from '../booking/catalog';
import { ProductImage } from '../booking/ProductVisual';
import { Icon, type IconName } from '../booking/ui';

type Card = {
    slug: string;
    name: string;
    category: string;
    city: string;
    image_key: string | null;
    price: number;
    unit: string;
    available: number;
};
type Turn = {
    question: string;
    answer: string;
    asked_ms: number;
    answered_ms: number;
    cards: Card[];
    reason: string | null;
    link: string | null;
};
interface Profile {
    enabled: boolean;
    name: string;
    avatar: IconName;
    greeting: string;
    ai: boolean;
    whatsapp: string | null;
    retention: number;
    history: Turn[];
}
const links: Record<string, string> = {
    '/login': 'Masuk ke akun',
    '/dashboard?section=Booking': 'Lihat booking',
    '/#cara-sewa': 'Cara sewa',
    '/#katalog': 'Lihat katalog',
};
const questions = ['Bagaimana cara sewa?', 'Harga kamera?', 'Status booking saya', 'Hubungi admin'];
const clock = new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' });

function request(method: 'POST' | 'DELETE', message?: string) {
    const cookie = document.cookie.split('; ').find((part) => part.startsWith('XSRF-TOKEN='));
    const token = document.querySelector<HTMLMetaElement>('meta[name="csrf-token"]')?.content ?? '';
    return fetch('/chat', {
        method,
        headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(cookie ? { 'X-XSRF-TOKEN': decodeURIComponent(cookie.slice(11)) } : { 'X-CSRF-TOKEN': token }),
        },
        body: message ? JSON.stringify({ message }) : undefined,
    });
}

export function ChatWidget({
    dashboard = false,
    onProduct,
}: {
    dashboard?: boolean;
    onProduct?: (slug: string) => void;
}) {
    const [profile, setProfile] = useState<Profile>();
    const [open, setOpen] = useState(false);
    const [loading, setLoading] = useState(false);
    const [started, setStarted] = useState(0);
    const [draft, setDraft] = useState('');
    const [pending, setPending] = useState<Turn>();
    const [error, setError] = useState('');
    const [resetting, setResetting] = useState(false);
    const log = useRef<HTMLDivElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const button = useRef<HTMLButtonElement>(null);
    useEffect(() => {
        const controller = new AbortController();
        void fetch('/chat?compact=true', {
            signal: controller.signal,
            headers: { Accept: 'application/json' },
            cache: 'no-store',
        })
            .then(async (response) => {
                if (!response.ok) return;
                const data: Profile = await response.json();
                if (data.enabled) {
                    setProfile(data);
                    setStarted(data.history[0]?.asked_ms ?? Date.now());
                }
            })
            .catch(() => undefined);
        return () => controller.abort();
    }, []);
    useEffect(() => {
        if (open && log.current) log.current.scrollTop = log.current.scrollHeight;
    }, [open, pending, profile, error]);
    useEffect(() => {
        if (open) input.current?.focus({ preventScroll: true });
    }, [open]);
    if (!profile) return null;
    const busy = Boolean(pending) || resetting || loading;
    const expand = async () => {
        setOpen(true);
        if (busy) return;
        setLoading(true);
        setError('');
        try {
            const response = await fetch('/chat', { headers: { Accept: 'application/json' }, cache: 'no-store' });
            if (!response.ok) throw new Error();
            const data: Profile = await response.json();
            setProfile(data.enabled ? data : undefined);
            if (data.history?.length) setStarted(data.history[0].asked_ms);
        } catch {
            setError('Riwayat belum bisa dimuat. Tutup lalu buka kembali untuk mencoba lagi.');
        } finally {
            setLoading(false);
        }
    };
    const close = (clear: boolean) => {
        if (clear) setDraft('');
        setOpen(false);
        button.current?.focus({ preventScroll: true });
    };
    const reset = async () => {
        if (busy) return;
        setResetting(true);
        setError('');
        try {
            const response = await request('DELETE');
            if (!response.ok) throw new Error();
            setProfile({ ...profile, history: [] });
            setDraft('');
            setStarted(Date.now());
        } catch {
            setError('Percakapan baru belum bisa dimulai. Coba lagi.');
        } finally {
            setResetting(false);
        }
    };
    const send = async (value: string) => {
        const question = value.trim();
        if (!question || busy || question.length > 600) return;
        setError('');
        setDraft('');
        setPending({ question, answer: '', asked_ms: Date.now(), answered_ms: 0, cards: [], reason: null, link: null });
        try {
            const response = await request('POST', question);
            if (!response.ok || !response.body) {
                setDraft(question);
                if (response.status === 404) {
                    setProfile(undefined);
                    return;
                }
                setError(
                    response.status === 429
                        ? 'Tunggu sebentar sebelum mengirim lagi.'
                        : 'Pesan belum terkirim. Periksa pesan atau muat ulang halaman.',
                );
                return;
            }
            const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
            let buffer = '';
            let complete = false;
            while (true) {
                const { done, value: chunk } = await reader.read();
                if (done) break;
                const lines = (buffer + chunk).split('\n');
                buffer = lines.pop() ?? '';
                for (const line of lines) {
                    if (!line.trim()) continue;
                    const { delta, turn }: { delta?: string; turn?: Turn } = JSON.parse(line);
                    if (delta) setPending((last) => (last ? { ...last, answer: last.answer + delta } : last));
                    if (turn) {
                        complete = true;
                        setProfile({ ...profile, history: [...profile.history, turn].slice(-50) });
                    }
                }
            }
            if (!complete) throw new Error();
        } catch {
            setDraft(question);
            setError('Koneksi terputus. Muat ulang untuk memeriksa riwayat atau hubungi admin.');
        } finally {
            setPending(undefined);
        }
    };
    const position = dashboard
        ? 'bottom-[calc(5rem+env(safe-area-inset-bottom))] lg:bottom-6'
        : 'bottom-[calc(1.25rem+env(safe-area-inset-bottom))] sm:bottom-6';
    return (
        <>
            <button
                ref={button}
                type="button"
                aria-label="Buka chat SewaBray"
                aria-expanded={open}
                aria-controls="chat-panel"
                inert={open}
                onClick={() => void expand()}
                className={
                    'fixed right-4 z-30 flex h-14 items-center gap-2 rounded-full bg-lime px-4 font-bold text-night shadow-lg shadow-black/40 transition hover:scale-105 motion-reduce:transition-none sm:right-6 ' +
                    position +
                    (open ? ' pointer-events-none scale-90 opacity-0' : '')
                }
            >
                <Icon name="chat" className="size-6" />
                <span className="hidden text-sm sm:inline">Tanya kami</span>
            </button>
            <section
                role="dialog"
                aria-label="Bantuan SewaBray"
                id="chat-panel"
                inert={!open}
                onKeyDown={(e) => {
                    if (e.key === 'Escape') close(false);
                }}
                className={
                    'fixed right-2 z-40 flex h-[min(650px,calc(100dvh-2rem))] w-[min(400px,calc(100vw-1rem))] origin-bottom-right flex-col overflow-hidden rounded-3xl border border-line bg-night text-sm shadow-2xl shadow-black/60 transition duration-200 motion-reduce:transition-none sm:right-6 ' +
                    position +
                    (dashboard ? ' max-lg:max-h-[calc(100dvh-6rem-env(safe-area-inset-bottom))]' : '') +
                    (open ? '' : ' pointer-events-none translate-y-3 scale-95 opacity-0')
                }
            >
                <header className="flex shrink-0 items-center gap-2 border-b border-line bg-panel p-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime text-night">
                        <Icon name={profile.avatar} />
                    </span>
                    <div className="min-w-0 flex-1">
                        <h2 className="truncate font-bold" title={profile.name}>
                            {profile.name}
                        </h2>
                        <p className="flex items-center gap-1.5 text-xs text-muted">
                            <span className="size-1.5 rounded-full bg-lime" />
                            SewaBray · {profile.ai ? 'Asisten AI' : 'Bantuan dasar'}
                        </p>
                    </div>
                    {(
                        [
                            ['plus', 'Percakapan baru', () => void reset()],
                            ['minus', 'Minimalkan', () => close(false)],
                            ['close', 'Tutup', () => close(true)],
                        ] as const
                    ).map(([icon, label, action]) => (
                        <button
                            key={icon}
                            type="button"
                            aria-label={label}
                            title={label}
                            disabled={icon === 'plus' && busy}
                            onClick={action}
                            className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-white/10 hover:text-white disabled:opacity-40"
                        >
                            <Icon name={icon} />
                        </button>
                    ))}
                </header>
                <div
                    role="log"
                    aria-label="Pesan"
                    ref={log}
                    className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto overscroll-contain p-4 [overflow-wrap:anywhere]"
                >
                    <Bubble text={profile.greeting} time={started} />
                    {loading && (
                        <p role="status" className="text-xs text-muted">
                            Memuat riwayat…
                        </p>
                    )}
                    {profile.history.length === 0 && !busy && (
                        <div className="flex flex-wrap gap-2">
                            {questions.map((q) => (
                                <button
                                    key={q}
                                    type="button"
                                    onClick={() => void send(q)}
                                    className="min-h-10 rounded-2xl border border-lime/25 px-3 py-2 text-left text-xs font-semibold text-lime hover:bg-lime/10"
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                    )}
                    {[...profile.history, ...(pending ? [pending] : [])].map((turn) => (
                        <div key={turn.asked_ms} className="grid gap-3">
                            <Bubble text={turn.question} time={turn.asked_ms} mine />
                            {turn.answer ? (
                                <Bubble text={turn.answer} time={turn.answered_ms} />
                            ) : (
                                <div
                                    role="status"
                                    aria-label="Mengetik"
                                    className="flex w-fit gap-1 rounded-2xl bg-panel p-4"
                                >
                                    {[0, 1, 2].map((i) => (
                                        <span
                                            key={i}
                                            className="size-1.5 rounded-full bg-lime motion-safe:animate-bounce"
                                            style={{ animationDelay: i * 140 + 'ms' }}
                                        />
                                    ))}
                                </div>
                            )}
                            {turn.cards.map((product) => {
                                const content = (
                                    <>
                                        <ProductImage
                                            product={product}
                                            className="size-16 shrink-0 rounded-lg object-cover"
                                        />
                                        <span className="grid min-w-0 flex-1 gap-0.5">
                                            <strong className="truncate">{product.name}</strong>
                                            <span className="text-xs text-muted">
                                                {product.city} · Sisa {product.available} unit
                                            </span>
                                            <span className="font-semibold">
                                                {money.format(product.price)}/{product.unit}
                                            </span>
                                            <span className="text-xs font-bold text-lime">Lihat detail →</span>
                                        </span>
                                    </>
                                );
                                const style =
                                    'flex items-center gap-3 rounded-2xl border border-line bg-panel p-3 text-left hover:border-lime/50';
                                return onProduct ? (
                                    <button
                                        key={product.slug}
                                        type="button"
                                        className={style}
                                        onClick={() => {
                                            close(false);
                                            onProduct(product.slug);
                                        }}
                                    >
                                        {content}
                                    </button>
                                ) : (
                                    <Link
                                        key={product.slug}
                                        href={'/?product=' + encodeURIComponent(product.slug)}
                                        className={style}
                                    >
                                        {content}
                                    </Link>
                                );
                            })}
                            {turn.link && links[turn.link] && (
                                <Link
                                    href={turn.link}
                                    onClick={() => close(false)}
                                    className="w-fit text-xs font-bold text-lime"
                                >
                                    {links[turn.link]} →
                                </Link>
                            )}
                        </div>
                    ))}
                    {error && (
                        <p role="alert" className="text-amber-300">
                            {error}
                        </p>
                    )}
                </div>
                <footer className="shrink-0 border-t border-line bg-panel p-3">
                    {profile.whatsapp && (
                        <a
                            target="_blank"
                            rel="noopener noreferrer"
                            className="mb-2 flex w-fit items-center gap-1 text-xs font-bold text-lime"
                            href={'https://wa.me/' + profile.whatsapp}
                        >
                            Hubungi admin WhatsApp <Icon name="upRight" className="size-4" />
                        </a>
                    )}
                    <div className="flex items-center gap-2 rounded-2xl border border-line bg-night p-1.5 focus-within:border-lime/70">
                        <input
                            ref={input}
                            aria-label="Pesan untuk asisten"
                            maxLength={600}
                            autoComplete="off"
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                                    event.preventDefault();
                                    void send(draft);
                                }
                            }}
                            placeholder="Tulis pertanyaan…"
                            className="min-w-0 flex-1 px-2 text-base outline-none placeholder:text-muted focus-visible:outline-none sm:text-sm"
                        />
                        <button
                            type="button"
                            className="grid size-10 shrink-0 place-items-center rounded-xl bg-lime text-night disabled:opacity-40"
                            aria-label="Kirim pesan"
                            disabled={busy || !draft.trim()}
                            onClick={() => void send(draft)}
                        >
                            <Icon name="send" />
                        </button>
                    </div>
                    <p className="mt-2 text-center text-[11px] text-muted">
                        Hindari data pribadi. Chat disimpan {profile.retention} hari.
                        {profile.ai ? ' AI bisa keliru.' : ''}
                    </p>
                </footer>
            </section>
        </>
    );
}

function Bubble({ text, time, mine = false }: { text: string; time: number; mine?: boolean }) {
    return (
        <div
            className={
                'w-fit max-w-[90%] rounded-2xl px-3.5 py-2.5 ' +
                (mine ? 'ml-auto rounded-br-sm bg-lime text-night' : 'rounded-bl-sm bg-panel')
            }
        >
            <p className="leading-relaxed whitespace-pre-line">{text}</p>
            {time > 0 && (
                <time
                    dateTime={new Date(time).toISOString()}
                    className={'mt-1 block text-right text-[10px] ' + (mine ? 'text-night/70' : 'text-muted')}
                >
                    {clock.format(time)}
                </time>
            )}
        </div>
    );
}
