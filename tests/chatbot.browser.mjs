import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';

const baseURL = process.env.CHAT_TEST_URL;
if (!baseURL || !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(baseURL)) {
    throw new Error('Set CHAT_TEST_URL to a local test server with an isolated database.');
}

for (const viewport of [
    { width: 390, height: 844 },
    { width: 1366, height: 768 },
]) {
    test('Customer chat at ' + viewport.width, async (t) => {
        const browser = await chromium.launch();
        t.after(() => browser.close());
        const page = await browser.newPage({ baseURL, viewport });
        page.setDefaultTimeout(10000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        await page.goto('/', { waitUntil: 'domcontentloaded' });
        const open = page.getByRole('button', { name: 'Buka chat SewaBray' });
        const panel = page.getByRole('dialog', { name: 'Bantuan SewaBray' });
        await open.click();
        await panel.getByRole('button', { name: 'Harga kamera?' }).waitFor();
        const question = panel.getByRole('textbox');
        await question.fill('Harga kamera?');
        await question.press('Enter');
        await panel.getByText('Lihat detail', { exact: false }).first().waitFor();
        const bounds = await panel.boundingBox();
        assert.ok(
            bounds.x >= 0 &&
                bounds.y >= 0 &&
                bounds.x + bounds.width <= viewport.width &&
                bounds.y + bounds.height <= viewport.height,
        );
        assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth));
        await page.screenshot({ path: 'target/chat-' + viewport.width + '.png' });
        await page.reload({ waitUntil: 'domcontentloaded' });
        await open.click();
        await panel.getByText('Lihat detail', { exact: false }).first().click();
        await page.locator('dialog[open]').first().waitFor();
        await page.keyboard.press('Escape');
        await open.click();
        await panel.getByRole('button', { name: 'Percakapan baru' }).click();
        await panel.getByRole('button', { name: 'Bagaimana cara sewa?' }).click();
        await panel.getByText('Pilih produk di katalog', { exact: false }).waitFor();
        await panel.getByRole('button', { name: 'Minimalkan' }).click();
        await open.click();
        await panel.getByRole('button', { name: 'Tutup' }).click();
        assert.deepEqual(errors, []);
    });
}

test('Admin settings and document preview', { skip: !process.env.CHAT_TEST_ADMIN }, async (t) => {
    const browser = await chromium.launch();
    t.after(() => browser.close());
    const page = await browser.newPage({ baseURL, viewport: { width: 1366, height: 850 } });
    page.setDefaultTimeout(10000);
    await page.goto('/login', { waitUntil: 'domcontentloaded' });
    await page.locator('[name="email"]').fill(process.env.CHAT_TEST_ADMIN);
    await page.locator('[name="password"]').fill(process.env.CHAT_TEST_PASSWORD);
    await page.locator('form button[type=submit]').click();
    await page.getByRole('link', { name: 'AI Chatbot' }).click();
    await page.getByText('Simpan pengaturan').click();
    await page.getByText('Pengaturan chatbot disimpan.').waitFor();
    await page.screenshot({ path: 'target/chat-admin.png' });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole('button', { name: 'Pengetahuan' }).click();
    await page.getByLabel('Jenis sumber').selectOption('file');
    await page.getByLabel('Judul').fill('Petunjuk uji');
    await page.locator('input[type=file]').setInputFiles({
        name: 'petunjuk.txt',
        mimeType: 'text/plain',
        buffer: Buffer.from('Teks privat untuk pratinjau'),
    });
    await page.getByText('Unggah sebagai draf').click();
    await page.getByText('TXT · Privat · Draf').first().waitFor();
    await page.getByRole('link', { name: 'Edit', exact: true }).first().click();
    assert.equal(await page.getByLabel('Isi sumber').inputValue(), 'Teks privat untuk pratinjau');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    await page.screenshot({ path: 'target/chat-admin-mobile.png' });
});
