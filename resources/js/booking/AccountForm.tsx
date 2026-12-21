import type { Page } from '@inertiajs/core';
import { useForm } from '@inertiajs/react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { field, Icon, primary } from './ui';

const passwordRequirements = [
    { label: 'Minimal 8 karakter', check: (value: string) => Array.from(value).length >= 8 },
    { label: 'Huruf besar dan huruf kecil', check: (value: string) => /\p{Lu}/u.test(value) && /\p{Ll}/u.test(value) },
    { label: 'Minimal satu angka', check: (value: string) => /\p{N}/u.test(value) },
    { label: 'Minimal satu simbol, seperti !, @, atau #', check: (value: string) => /[\p{P}\p{S}]/u.test(value) },
];

const inputClass = field + ' min-h-12';
const errorClass = ' border-amber-400/80';

export function AccountForm({
    register,
    booking,
}: {
    register: boolean;
    booking?: { date: string | null; onAuthenticated: (page: Page) => void };
}) {
    const form = useForm({ name: '', email: '', password: '', password_confirmation: '' });
    const mounted = useRef(false);
    const password = form.data.password;
    const checks = passwordRequirements.map(({ label, check }) => ({ label, met: check(password) }));
    const metCount = checks.filter(({ met }) => met).length;
    const tooLong = new TextEncoder().encode(password).length > 72;
    const confirmation = form.data.password_confirmation;

    const passwordError =
        form.errors.password ?? (tooLong ? 'Kata sandi terlalu panjang. Persingkat kata sandimu.' : undefined);
    const confirmationError =
        form.errors.password_confirmation ??
        (confirmation && confirmation.length >= password.length && confirmation !== password
            ? 'Konfirmasi kata sandi belum cocok.'
            : undefined);
    const emailError =
        form.errors.email === 'These credentials do not match our records.'
            ? 'Email atau kata sandi tidak cocok.'
            : form.errors.email;

    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    function setField(name: keyof typeof form.data, value: string) {
        form.setData(name, value);
        form.clearErrors(name);
        if (name === 'password' && register) form.clearErrors('password_confirmation');
    }

    function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        const element = event.currentTarget;
        const emailInput = element.elements.namedItem('email');
        const errors: Partial<Record<keyof typeof form.data, string>> = {};

        if (register && !form.data.name.trim()) errors.name = 'Masukkan nama lengkap.';
        if (!form.data.email.trim()) errors.email = 'Masukkan alamat email.';
        else if (emailInput instanceof HTMLInputElement && emailInput.validity.typeMismatch) {
            errors.email = 'Masukkan alamat email yang valid.';
        }

        if (!password) errors.password = register ? 'Buat kata sandi.' : 'Masukkan kata sandi.';
        else if (tooLong) errors.password = 'Kata sandi terlalu panjang. Persingkat kata sandimu.';
        else if (register && metCount !== checks.length) errors.password = 'Lengkapi syarat kata sandi di bawah.';
        if (register && !confirmation) errors.password_confirmation = 'Ketik ulang kata sandimu.';
        else if (register && confirmation !== password)
            errors.password_confirmation = 'Konfirmasi kata sandi belum cocok.';

        const firstError = Object.keys(errors)[0];
        if (firstError) {
            form.clearErrors();
            form.setError(errors);
            const input = element.elements.namedItem(firstError);
            if (input instanceof HTMLElement) input.focus();
            return;
        }

        form.clearErrors();
        if (booking) {
            form.transform((data) => ({ ...data, return_to_catalog: true, catalog_date: booking.date }));
        }
        form.post(register ? '/register' : '/login', {
            preserveScroll: Boolean(booking),
            onSuccess: (page) => {
                if (!mounted.current) return;
                form.reset('password', 'password_confirmation');
                booking?.onAuthenticated(page);
            },
            onError: (serverErrors) => {
                const firstField = Object.keys(serverErrors)[0];
                const input = firstField && element.elements.namedItem(firstField);
                if (input instanceof HTMLElement) input.focus();
            },
        });
    }

    return (
        <form className="mt-6 grid gap-4" onSubmit={submit} noValidate>
            {register && (
                <div className="grid gap-1.5">
                    <label htmlFor="account-name" className="text-sm font-semibold">
                        Nama lengkap
                    </label>
                    <input
                        id="account-name"
                        name="name"
                        className={inputClass + (form.errors.name ? errorClass : '')}
                        placeholder="Contoh: Dinda Pratama"
                        required
                        autoComplete="name"
                        maxLength={80}
                        aria-invalid={Boolean(form.errors.name)}
                        aria-describedby={form.errors.name ? 'account-name-error' : undefined}
                        value={form.data.name}
                        onChange={(event) => setField('name', event.target.value)}
                    />
                    <InputError id="account-name-error" message={form.errors.name} />
                </div>
            )}

            <div className="grid gap-1.5">
                <label htmlFor="account-email" className="text-sm font-semibold">
                    Alamat email
                </label>
                <input
                    id="account-email"
                    name="email"
                    type="email"
                    className={inputClass + (emailError ? errorClass : '')}
                    placeholder="nama@contoh.com"
                    required
                    autoComplete={register ? 'email' : 'username'}
                    maxLength={255}
                    aria-invalid={Boolean(emailError)}
                    aria-describedby={emailError ? 'account-email-error' : undefined}
                    value={form.data.email}
                    onChange={(event) => setField('email', event.target.value)}
                />
                <InputError id="account-email-error" message={emailError} />
            </div>

            <div className="grid gap-2.5">
                <PasswordInput
                    name="password"
                    label="Kata sandi"
                    actionLabel="kata sandi"
                    value={password}
                    onChange={(value) => setField('password', value)}
                    autoComplete={register ? 'new-password' : 'current-password'}
                    error={passwordError}
                    help={register ? 'password-requirements' : undefined}
                />
                {register && (
                    <div id="password-requirements" className="rounded-xl border border-line bg-night/65 px-3.5 py-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                            <p className="text-xs font-bold text-white">Syarat kata sandi</p>
                            <span role="status" className="text-xs font-semibold text-muted">
                                {metCount}/{checks.length} terpenuhi
                            </span>
                        </div>
                        <ul className="mt-2 grid gap-1.5">
                            {checks.map(({ label, met }) => (
                                <li
                                    key={label}
                                    className={'flex items-center gap-2 text-xs ' + (met ? 'text-lime' : 'text-muted')}
                                >
                                    <span
                                        aria-hidden="true"
                                        className={
                                            'grid size-3.5 shrink-0 place-items-center rounded-full ' +
                                            (met ? 'bg-lime/15' : 'border border-muted/70')
                                        }
                                    >
                                        {met && <Icon name="check" className="size-3" />}
                                    </span>
                                    <span>{label}</span>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </div>

            {register && (
                <PasswordInput
                    name="password_confirmation"
                    label="Ulangi kata sandi"
                    actionLabel="konfirmasi kata sandi"
                    value={confirmation}
                    onChange={(value) => setField('password_confirmation', value)}
                    autoComplete="new-password"
                    error={confirmationError}
                />
            )}

            <button type="submit" className={primary + ' min-h-12'} disabled={form.processing}>
                {form.processing ? 'Memproses…' : register ? 'Buat akun' : booking ? 'Masuk dan booking' : 'Masuk'}
                <Icon name="arrow" className="size-4" />
            </button>
        </form>
    );
}

function InputError({ id, message }: { id: string; message?: string | undefined }) {
    return message ? (
        <p id={id} role="alert" className="text-sm text-amber-300">
            {message}
        </p>
    ) : null;
}

function PasswordInput({
    name,
    label,
    actionLabel,
    value,
    onChange,
    autoComplete,
    error,
    help,
}: {
    name: 'password' | 'password_confirmation';
    label: string;
    actionLabel: string;
    value: string;
    onChange: (value: string) => void;
    autoComplete: 'current-password' | 'new-password';
    error?: string | undefined;
    help?: string | undefined;
}) {
    const [visible, setVisible] = useState(false);
    const id = 'account-' + name;
    const errorId = id + '-error';
    const description = [help, error && errorId].filter(Boolean).join(' ');

    return (
        <div className="grid gap-1.5">
            <label htmlFor={id} className="text-sm font-semibold">
                {label}
            </label>
            <div className="relative">
                <input
                    id={id}
                    name={name}
                    type={visible ? 'text' : 'password'}
                    className={inputClass + ' pr-12' + (error ? errorClass : '')}
                    autoComplete={autoComplete}
                    autoCapitalize="none"
                    spellCheck={false}
                    required
                    aria-invalid={Boolean(error)}
                    aria-describedby={description || undefined}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                />
                <button
                    type="button"
                    aria-label={(visible ? 'Sembunyikan ' : 'Tampilkan ') + actionLabel}
                    aria-controls={id}
                    onClick={() => setVisible(!visible)}
                    className="absolute inset-y-1 right-1 grid w-10 place-items-center rounded-lg text-muted hover:bg-panel hover:text-lime"
                >
                    <Icon name={visible ? 'eyeOff' : 'eye'} className="size-5" />
                </button>
            </div>
            <InputError id={errorId} message={error} />
        </div>
    );
}
