import { Form, router, usePage } from '@inertiajs/react';
import { useRef, useState, type ReactNode } from 'react';
import { field, primary, secondary, Errors, Icon, type IconName } from './ui';
import { names, type RentalProps } from './rental';

export const panel = 'min-w-0 rounded-2xl border border-line bg-panel text-sm';
export const row = 'flex min-w-0 items-center gap-3 px-4 py-4 sm:px-5';
export const link =
    'inline-flex min-h-10 shrink-0 items-center justify-center gap-1 rounded-lg text-sm font-semibold text-lime hover:underline';
export const bookingUrl = '/dashboard?section=Booking';
export const approvalOptions = { pending: 'Menunggu', approved: 'Disetujui', rejected: 'Ditolak' };

export function Badge({
    children,
    tone = 'neutral',
}: {
    children: ReactNode;
    tone?: 'good' | 'wait' | 'bad' | 'neutral';
}) {
    const color = {
        good: 'bg-lime/10 text-lime',
        wait: 'bg-amber-300/10 text-amber-200',
        bad: 'bg-rose-300/10 text-rose-200',
        neutral: 'bg-white/5 text-muted',
    }[tone];
    return (
        <span
            className={'inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ' + color}
        >
            <span className="size-1.5 shrink-0 rounded-full bg-current" />
            {children}
        </span>
    );
}

export function Approval({ status }: { status: keyof typeof approvalOptions }) {
    return <Badge tone={status === 'pending' ? 'wait' : status === 'approved' ? 'good' : 'bad'}>{names[status]}</Badge>;
}

export function Empty({
    icon,
    title,
    children,
    action,
}: {
    icon: IconName;
    title: string;
    children: ReactNode;
    action?: ReactNode;
}) {
    return (
        <div className="grid justify-items-center gap-2 px-5 py-10 text-center sm:py-12">
            <span className="mb-2 grid size-12 place-items-center rounded-2xl bg-lime/8 text-lime">
                <Icon name={icon} className="size-6" />
            </span>
            <h3 className="text-base font-bold">{title}</h3>
            <p className="max-w-sm text-sm leading-relaxed text-muted">{children}</p>
            {action}
        </div>
    );
}

export function Action({
    url,
    method = 'post',
    label,
    children,
    params = {},
    onDone,
    confirm,
}: {
    url: string;
    onDone?: () => void;
    confirm?: string;
    method?: 'post' | 'patch' | 'delete';
    label: string;
    children?: ReactNode;
    params?: Record<string, string | number | boolean>;
}) {
    return (
        <Form
            action={url}
            method={method}
            options={{ preserveScroll: true }}
            onSuccess={onDone}
            onBefore={() => !confirm || window.confirm(confirm)}
            className="grid min-w-0 gap-3 text-sm [&_label:not(:has(input[type=checkbox]))]:grid [&_label]:gap-1.5"
            transform={(values) => {
                const fields = { ...values };
                for (const key of [
                    'target',
                    'extra',
                    'branch',
                    'km',
                    'value',
                    'cost',
                    'compensation',
                    'price',
                    'stock',
                ]) {
                    if (key in fields) fields[key] = fields[key] ? Number(fields[key]) : null;
                }
                if (fields.phone === '') fields.phone = null;
                if ('weekend' in fields) fields.weekend = true;
                return { ...fields, ...params };
            }}
        >
            {({ processing, errors, recentlySuccessful }) => (
                <>
                    <div className={children ? 'grid min-w-0 gap-3' : 'hidden'}>{children}</div>
                    <Errors errors={errors} />
                    <button
                        type="submit"
                        className={method === 'delete' || params.approve === false ? secondary : primary}
                        disabled={processing}
                    >
                        {processing ? 'Menyimpan…' : recentlySuccessful ? 'Tersimpan' : label}
                    </button>
                </>
            )}
        </Form>
    );
}

export function RentalList<T extends object>({
    rows,
    title,
    hint,
    placeholder,
    options,
    filterLabel = 'Semua status',
    action,
    empty,
    header,
    children,
    local,
    toolbar,
}: {
    rows: T[] | null;
    title: string;
    hint?: string;
    placeholder: string;
    options?: Record<string, string>;
    filterLabel?: string;
    action?: ReactNode;
    toolbar?: ReactNode;
    empty: ReactNode;
    header?: ReactNode;
    children: (item: T, index: number) => ReactNode;
    local?: { text: (item: T) => string; filter?: (item: T) => string };
}) {
    const { tab, query } = usePage<RentalProps>().props;
    const region = useRef<HTMLElement>(null);
    const [term, setTerm] = useState(local ? '' : query.q);
    const [selected, setSelected] = useState('');
    const [current, setCurrent] = useState(1);
    const [busy, setBusy] = useState(false);
    const filter = local ? selected : query.filter;
    const search = local ? term.trim() : query.q;
    const active = !!(search || filter);
    const list = rows ?? [];
    const matches = local
        ? list.filter(
              (item) =>
                  (!filter || local.filter?.(item) === filter) &&
                  local.text(item).toLocaleLowerCase('id-ID').includes(search.toLocaleLowerCase('id-ID')),
          )
        : list;
    const first = list[0];
    const total = local ? matches.length : first && 'total_rows' in first ? Number(first.total_rows) : 0;
    const size = local ? 8 : query.size;
    const pages = Math.max(1, Math.ceil(total / size));
    const page = local ? Math.min(current, pages) : query.page;
    const offset = (page - 1) * size;
    const items = local ? matches.slice(offset, offset + size) : matches;
    const outOfRange = !total && page > 1;
    const controls = total > 0 || active || outOfRange || busy;
    function update(q: string, nextFilter: string, nextPage = 1) {
        setTerm(q);
        if (local) {
            setSelected(nextFilter);
            setCurrent(nextPage);
        } else {
            router.get(
                '/rental',
                {
                    tab,
                    ...(q.trim() && { q: q.trim() }),
                    ...(nextFilter && { filter: nextFilter }),
                    ...(nextPage > 1 && { page: nextPage }),
                },
                {
                    preserveState: true,
                    preserveScroll: true,
                    replace: true,
                    onStart: () => setBusy(true),
                    onFinish: () => setBusy(false),
                },
            );
        }
    }
    function jump(to: number) {
        update(search, filter, to);
        region.current?.scrollIntoView({ block: 'start' });
        region.current?.focus({ preventScroll: true });
    }
    return (
        <section
            ref={region}
            tabIndex={-1}
            aria-label={title}
            aria-busy={busy}
            className={panel + ' scroll-mt-20 outline-none'}
        >
            <div className="grid min-w-0 gap-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 flex-auto basis-44">
                        <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight">
                            {title}
                            {total > 0 && (
                                <span
                                    aria-live="polite"
                                    className="rounded-md bg-white/6 px-2 py-0.5 text-xs font-semibold text-muted tabular-nums"
                                >
                                    {total}
                                </span>
                            )}
                        </h2>
                        {hint && <p className="mt-1 text-sm leading-relaxed text-muted">{hint}</p>}
                    </div>
                    {action}
                </div>
                {controls && (
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <form
                            className="flex min-w-0 flex-1 basis-60 items-center gap-2"
                            role="search"
                            onSubmit={(e) => {
                                e.preventDefault();
                                update(term, filter);
                            }}
                        >
                            <div className="relative min-w-0 flex-1">
                                <Icon
                                    name="search"
                                    className="pointer-events-none absolute top-1/2 left-3 size-[18px] -translate-y-1/2 text-muted"
                                />
                                <input
                                    type="text"
                                    inputMode="search"
                                    maxLength={100}
                                    className={field + ' pr-10 pl-10'}
                                    value={term}
                                    aria-label={placeholder}
                                    placeholder={placeholder}
                                    onChange={(e) => {
                                        setTerm(e.target.value);
                                        if (local) setCurrent(1);
                                    }}
                                />
                                {(term || search) && (
                                    <button
                                        type="button"
                                        aria-label="Bersihkan pencarian"
                                        className="absolute inset-y-0 right-0 grid w-10 place-items-center rounded-xl text-muted hover:text-white"
                                        onClick={() => update('', filter)}
                                    >
                                        <Icon name="close" className="size-4" />
                                    </button>
                                )}
                            </div>
                            {!local && (
                                <button className={secondary} disabled={busy} type="submit">
                                    {busy ? 'Mencari…' : 'Cari'}
                                </button>
                            )}
                        </form>
                        {options && (
                            <select
                                aria-label={filterLabel}
                                className={field + ' w-auto min-w-0 flex-auto basis-36 sm:max-w-48'}
                                value={filter}
                                onChange={(e) => update(term, e.target.value)}
                            >
                                <option value="">{filterLabel}</option>
                                {Object.entries(options).map(([key, label]) => (
                                    <option value={key} key={key}>
                                        {label}
                                    </option>
                                ))}
                            </select>
                        )}
                        {toolbar}
                    </div>
                )}
            </div>
            <div className="min-w-0 border-t border-line">
                {items.length > 0 ? (
                    <>
                        {header}
                        <div className="divide-y divide-line">{items.map((item, i) => children(item, i + offset))}</div>
                    </>
                ) : outOfRange || active ? (
                    <Empty
                        icon="search"
                        title={outOfRange ? 'Halaman ini sudah kosong' : 'Tidak ada hasil yang cocok'}
                        action={
                            <button type="button" className={link} onClick={() => update('', '')}>
                                Tampilkan semua
                            </button>
                        }
                    >
                        Coba kata kunci lain atau buka kembali daftar lengkap.
                    </Empty>
                ) : (
                    empty
                )}
            </div>
            {pages > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-4 py-3 text-xs tabular-nums sm:px-5 sm:text-sm">
                    <p className="text-muted" aria-live="polite">
                        {offset + 1}–{offset + items.length} dari {total}
                    </p>
                    <div className="flex items-center gap-2 sm:gap-3">
                        <button
                            className={secondary + ' size-11 px-0 disabled:cursor-default disabled:opacity-35'}
                            disabled={page <= 1 || busy}
                            type="button"
                            aria-label="Halaman sebelumnya"
                            onClick={() => jump(page - 1)}
                        >
                            <Icon name="down" className="size-4 rotate-90" />
                        </button>
                        <span>
                            <span className="hidden sm:inline">Halaman </span>
                            {page} / {pages}
                        </span>
                        <button
                            className={secondary + ' size-11 px-0 disabled:cursor-default disabled:opacity-35'}
                            disabled={page >= pages || busy}
                            type="button"
                            aria-label="Halaman berikutnya"
                            onClick={() => jump(page + 1)}
                        >
                            <Icon name="down" className="size-4 -rotate-90" />
                        </button>
                    </div>
                </div>
            )}
        </section>
    );
}
