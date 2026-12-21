import { useEffect, useId, useRef, type ReactNode } from 'react';
import { statusLabels, type Status } from './catalog';

const icons = {
    chat: 'M20 11a8 8 0 0 1-8 8H4l1.8-3.1A8 8 0 1 1 20 11ZM8 11h.1m3.9 0h.1m3.9 0h.1',
    plus: 'M12 5v14M5 12h14',
    minus: 'M5 12h14',
    send: 'm3 3 18 9-18 9 3-9-3-9ZM6 12h15',
    logo: 'M12 3 3.5 7.5v9L12 21l8.5-4.5v-9L12 3Zm0 9L3.5 7.5M12 12l8.5-4.5M12 12v9M7.75 5.25l8.5 4.5v3',
    search: 'M20 20l-4-4m2-5a7 7 0 1 1-14 0 7 7 0 0 1 14 0Z',
    pin: 'M20 10c0 6-8 11-8 11s-8-5-8-11a8 8 0 1 1 16 0Zm-5 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    calendar: 'M8 3v4m8-4v4M4 10h16M6 5h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z',
    clock: 'M12 7v5l3 2m6-2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    user: 'M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2m12-14a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    logout: 'M10 17l5-5-5-5m5 5H3m9-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6',
    eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
    eyeOff: 'm3 3 18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M6.3 6.4C3.5 8.4 2 12 2 12s3.6 7 10 7c1.8 0 3.4-.6 4.8-1.5M10 5.2c.6-.1 1.3-.2 2-.2 6.4 0 10 7 10 7a17 17 0 0 1-2.3 3.3',
    heart: 'M20.8 8.5c0 4-8.8 9.8-8.8 9.8S3.2 12.5 3.2 8.5a4.5 4.5 0 0 1 8.8-1.2 4.5 4.5 0 0 1 8.8 1.2Z',
    arrow: 'M4 12h15m-6-6 6 6-6 6',
    upRight: 'M6 18 18 6M8 6h10v10',
    down: 'm6 9 6 6 6-6',
    download: 'M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4',
    grid: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z',
    camera: 'M4 6h4l2-3h4l2 3h4a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Zm12 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    car: 'm4 11 2-5h12l2 5m-16 0h16a2 2 0 0 1 2 2v4H2v-4a2 2 0 0 1 2-2Zm1 6v3m14-3v3M6 14h1m10 0h1',
    room: 'M3 21h18M5 21V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16M9 7h1m4 0h1m-6 4h1m4 0h1m-5 10v-5h4v5',
    tent: 'M2 20h20M4 20 12 4l8 16M8 20l4-8 4 8',
    trophy: 'M8 21h8m-4-4v4M7 4h10v5a5 5 0 0 1-10 0V4Zm0 2H3v2a4 4 0 0 0 4 4m10-6h4v2a4 4 0 0 1-4 4',
    monitor: 'M8 21h8m-4-4v4M4 4h16a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    star: 'm12 3 2.8 5.7 6.3.9-4.6 4.5 1.1 6.3-5.6-3-5.6 3 1.1-6.3L3 9.6l6.3-.9L12 3Z',
    close: 'm6 6 12 12M18 6 6 18',
    ticket: 'M4 5h16a2 2 0 0 1 2 2v2a3 3 0 0 0 0 6v2a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-2a3 3 0 0 0 0-6V7a2 2 0 0 1 2-2Zm9 0v2m0 4v2m0 4v2',
    shield: 'M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Zm-3-10 2 2 4-4',
    check: 'm5 12 4 4L19 6',
    menu: 'M4 6h16M4 12h16M4 18h16',
    card: 'M2 9h20M6 15h4M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z',
    sort: 'M4 7h16m-13 5h10m-7 5h4',
    settings: 'M4 7h5m4 0h7M4 17h11m4 0h1M9 4v6m6 4v6M13 7h-4m10 10h-4',
};

export type IconName = keyof typeof icons;

export function Icon({ name, className = 'size-5' }: { name: IconName; className?: string }) {
    return (
        <svg
            aria-hidden="true"
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
        >
            <path d={icons[name]} />
        </svg>
    );
}

export const primary =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-lime px-4 py-2.5 text-sm font-bold text-night transition hover:bg-[#e1ff91] disabled:cursor-not-allowed disabled:opacity-45';
export const secondary =
    'inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line bg-panel px-4 py-2.5 text-sm font-semibold transition hover:border-muted';
export const field =
    'min-h-11 w-full rounded-xl border border-line bg-night px-3 py-2.5 text-sm text-white placeholder:text-muted';

export function Errors({ errors }: { errors: object }) {
    const messages = Object.values(errors);
    return messages.length > 0 ? (
        <p role="alert" className="text-sm text-amber-300">
            {messages.join(' ')}
        </p>
    ) : null;
}

export function Dialog({
    title,
    wide,
    blurBackdrop,
    busy,
    onClose,
    children,
}: {
    title: string;
    wide?: boolean;
    blurBackdrop?: boolean;
    busy?: boolean;
    onClose: () => void;
    children: ReactNode;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const heading = useRef<HTMLHeadingElement>(null);
    const titleId = useId();

    useEffect(() => {
        const element = dialog.current;
        const previousOverflow = document.body.style.overflow;
        element?.showModal();
        document.body.style.overflow = 'hidden';
        return () => {
            element?.close();
            document.body.style.overflow = previousOverflow;
        };
    }, []);

    useEffect(() => {
        heading.current?.focus({ preventScroll: true });
        dialog.current?.scrollTo({ top: 0 });
    }, [title]);

    return (
        <dialog
            ref={dialog}
            aria-labelledby={titleId}
            onCancel={(event) => {
                event.preventDefault();
                if (!busy) onClose();
            }}
            className={`fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-line bg-panel p-0 text-white shadow-2xl ${blurBackdrop ? 'backdrop:bg-black/55 backdrop:backdrop-blur-sm' : 'backdrop:bg-black/75'} ${wide ? 'max-w-5xl' : 'max-w-xl'}`}
        >
            <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-line bg-panel px-5 py-4 sm:px-6">
                <h2 ref={heading} id={titleId} tabIndex={-1} className="text-xl font-bold tracking-tight outline-none">
                    {title}
                </h2>
                <button
                    type="button"
                    onClick={onClose}
                    disabled={busy}
                    aria-label="Tutup"
                    className="grid size-9 shrink-0 place-items-center rounded-full text-muted hover:bg-line hover:text-white disabled:opacity-40"
                >
                    <Icon name="close" />
                </button>
            </div>
            <div className="p-5 sm:p-6">{children}</div>
        </dialog>
    );
}

export function StatusPill({ status }: { status: Status }) {
    const tone = {
        pending: 'bg-amber-400/10 text-amber-300',
        confirmed: 'bg-lime/10 text-lime',
        checkedIn: 'bg-sky-400/10 text-sky-300',
        inUse: 'bg-sky-400/10 text-sky-300',
        checkedOut: 'bg-teal-400/10 text-teal-300',
        completed: 'bg-emerald-400/10 text-emerald-300',
        cancelled: 'bg-red-400/10 text-red-300',
        expired: 'bg-red-400/10 text-red-300',
    }[status];
    return (
        <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${tone}`}>
            {statusLabels[status]}
        </span>
    );
}
