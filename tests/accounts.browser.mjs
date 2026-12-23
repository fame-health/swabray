import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

const { LOGIN_TEST_URL: baseURL, LOGIN_TEST_ADMIN: email, LOGIN_TEST_PASSWORD: password } = process.env;

test('Admin login, reload and staff account creation', { skip: !baseURL }, async (t) => {
    assert.match(baseURL, /^http:\/\/(127\.0\.0\.1|localhost):\d+$/);
    assert.ok(email && password, 'Set LOGIN_TEST_ADMIN and LOGIN_TEST_PASSWORD for the isolated test server.');

    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ baseURL });
    page.setDefaultTimeout(20000);
    await page.goto('/login');
    await page.getByLabel('Alamat email').fill(email);
    await page.getByLabel('Kata sandi', { exact: true }).fill(password);

    const login = page.waitForResponse(
        (response) => response.url() === baseURL + '/login' && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Masuk', exact: true }).click();
    assert.equal((await login).headers().location, '/dashboard');
    await page.waitForURL('/dashboard');
    const adminMenu = page.getByRole('link', { name: 'Manajemen User' });
    await adminMenu.waitFor();
    await page.reload();
    await adminMenu.waitFor();
    assert.equal(page.url(), baseURL + '/dashboard');

    await adminMenu.click();
    await page.getByRole('heading', { name: 'Manajemen User' }).waitFor();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Tambah akun' }).click();
    const dialog = page.getByRole('dialog', { name: 'Tambah akun' });
    const staffEmail = 'pegawai-' + Date.now() + '@example.test';
    await dialog.getByLabel('Nama lengkap').fill('Dina Staf');
    const emailField = dialog.getByLabel('Alamat email');
    await emailField.fill(email);
    await dialog.getByLabel('Cabang staf').selectOption({ index: 1 });
    await dialog.getByLabel('Kata sandi', { exact: true }).fill('SewaBray1!');
    await dialog.getByLabel('Ulangi kata sandi').fill('SewaBray1!');
    assert.ok(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth));
    const create = dialog.getByRole('button', { name: 'Buat akun' });
    await create.click();
    await dialog.getByText('Email ini sudah terdaftar. Gunakan email lain.').waitFor();
    await emailField.fill(staffEmail);
    await create.click();
    await page.getByText('Akun Dina Staf berhasil dibuat.').waitFor();
    await page.getByText(staffEmail).waitFor();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
});
