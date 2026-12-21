<p align="center"><a href="https://laravel.com" target="_blank"><img src="https://raw.githubusercontent.com/laravel/art/master/logo-lockup/5%20SVG/2%20CMYK/1%20Full%20Color/laravel-logolockup-cmyk-red.svg" width="400" alt="Laravel Logo"></a></p>

## Menjalankan SewaBray

Siapkan database PostgreSQL dan atur `DATABASE_URL` di `.env` untuk database proyek. Bila belum ada `APP_KEY`, buat dengan `cargo run -- key:generate`.

```powershell
npm.cmd install
npm.cmd run build
cargo run -- migrate
cargo run -- serve
```

Buka aplikasi dan daftar akun lewat **Masuk**. Akun baru terdaftar sebagai pelanggan. Untuk memberi peran operasional pada akun yang sudah dibuat, jalankan dari terminal server:

```powershell
cargo run -- rentals:role email@example.com admin
```

Peran lain yang tersedia adalah `staff`, `super_admin`, dan `customer`. Dashboard dibuka dari `/dashboard`. Migrasi menambahkan dua cabang, enam kategori, 12 contoh barang, dan voucher `SEWA10`. Buka menu **Cabang** untuk melihat barang per kategori. Admin dapat menambah barang dan mengubah harga, stok, serta kondisi lewat menu **Inventaris**.

## Pengoperasian rental

Setelah memperbarui kode, jalankan `cargo run -- migrate` pada PostgreSQL proyek dan `npm.cmd run build` sebelum menyalakan ulang server. Migrasi membuat satu kode unit per stok lama. Periksa inventaris dan serah terima yang masih berjalan saat peralihan karena peminjaman lama tidak punya pasangan nomor unit fisik.

- Buka produk di katalog atau dashboard untuk melihat kalender WIB. Angka di bawah tanggal menunjukkan sisa stok sepanjang durasi yang dipilih. Klik tanggal atau jam untuk mengubah jadwal. Konfirmasi booking memeriksa stok lagi.
- Keranjang mendukung satu produk utama dan sampai delapan jenis tambahan masing-masing satu unit. Cabang, mitra, jadwal dan satuan sewa harus sama. Paket diskon berlaku untuk sepasang produk dan tidak digabung dengan voucher.
- Di **Pusat rental → Harga & paket**, admin mengatur tarif tanggal khusus atau akhir pekan, paket dan zona antar jemput. Tarif terbaru yang cocok dengan waktu mulai berlaku untuk seluruh durasi. Ongkir memakai jarak zona dikali tarif per km. Staf perlu mencocokkan alamat dan zona.
- Di **Booking**, pelanggan dapat mengajukan pemindahan jadwal dengan tarif awal atau refund penuh sebelum waktu mulai. Perpanjangan hanya selama sewa aktif sebelum jatuh tempo. Biayanya mengikuti harga awal per periode tanpa mengulang diskon. Total durasi maksimal 24 jam atau 30 hari.
- Admin meninjau **Pusat rental → Pengajuan**. Untuk refund, kembalikan pembayaran melalui kanal asal dan masukkan referensi bukti. Untuk perpanjangan, catat penerimaan tunai. Persetujuan memperbarui laporan Finance. Integrasi QRIS yang ada memakai Midtrans Sandbox. Pengembalian dana diproses di luar aplikasi.
- Di **Unit & servis**, unduh label QR tiap unit, pindai kode booking atau unit, dan simpan riwayat kerusakan beserta biaya dan ganti rugi. Nilai servis digunakan untuk estimasi laba langsung. Pencatatan kas servis di Finance tetap dilakukan terpisah. Unit yang diservis tidak tersedia untuk booking baru.
- Saat pengambilan atau pengembalian, staf dapat memindai QR dari foto dan menyertakan satu foto JPEG kondisi barang. Bila QR tidak dipilih saat pengambilan, sistem menetapkan unit yang siap. Foto disimpan di database dan dapat dibuka lewat detail booking oleh pemilik serta petugas yang berwenang.
- Di **Akun**, admin mengatur penempatan staf dari akun terdaftar dan memblokir booking baru pelanggan dengan alasan. Hanya super admin yang dapat mengubah akses admin. Staf lama tanpa penempatan memiliki akses lintas cabang sampai ditetapkan ke satu cabang. **Aktivitas** menampilkan jejak perubahan.
- Pelanggan dapat mendaftar lewat **Mitra**. Setelah disetujui, pemilik usaha mengelola produknya di cabang yang disetujui dan melihat hasil sewa. Operasional serah terima dan pembayaran tetap melalui cabang. Pembagian dana ke mitra dilakukan terpisah.
- Poin dihitung dari sewa selesai setelah diskon dan di luar ongkir. Setiap Rp10.000 menghasilkan satu poin senilai Rp100. Pembatalan dan kedaluwarsa melepaskan poin yang digunakan.

## Pengingat dan daftar tunggu

Jadwalkan `cargo run -- schedule:run` setiap menit dari direktori proyek atau jalankan `SEWABRAY.exe schedule:run` dari hasil build. Tugas membuat notifikasi di **Pusat rental → Keanggotaan** untuk akun pelanggan. Daftar tunggu memberi kabar ketika unit kembali tersedia tanpa mencadangkan stok.

Untuk WhatsApp, isi `WHATSAPP_WEBHOOK_URL` dengan alamat HTTPS gateway dan `WHATSAPP_WEBHOOK_TOKEN` dengan token gateway di lingkungan server. Pelanggan mengaktifkan pesan dengan mengisi nomor berawalan 62. Kosongkan nomor untuk berhenti. Gateway menerima POST JSON berisi `to`, `message` dan `id` dengan autentikasi Bearer serta header `Idempotency-Key`. Gateway harus meneruskan pesan ke WhatsApp, mencegah duplikasi berdasarkan ID dan merespons 2xx setelah menerima pesan. Tanpa konfigurasi, notifikasi hanya muncul di aplikasi.

Tes Rust memakai database terisolasi melalui Laravel. Arahkan `DATABASE_URL` ke PostgreSQL pengujian, lalu jalankan `cargo test`.

## AI Chatbot SewaBray

Proyek menggunakan Laravel for Rust 0.3 dan PostgreSQL. Paket Composer [laravel/ai](https://packagist.org/packages/laravel/ai) memerlukan PHP dan Illuminate. Integrasi di `src/services/chatbot/` memakai klien HTTP Laravel for Rust untuk memanggil fungsi pencarian dan mengirim jawaban secara bertahap.

### Instalasi dan aktivasi

Siapkan Rust 1.99 atau lebih baru dan Node sesuai `package.json`. Gunakan PostgreSQL proyek dan pertahankan `APP_KEY` yang ada. Cadangkan database sebelum deploy. Dari direktori proyek jalankan perintah berikut.

```powershell
cargo fetch --locked
npm.cmd ci
npm.cmd run build
cargo run -- migrate:status
cargo run -- migrate
cargo run -- serve
```

Jalankan dua proses berikut di terminal terpisah. `npm.cmd run dev` sudah mencakup server, worker, dan Vite. Scheduler tetap perlu dijalankan. Scheduler juga menjalankan pengingat rental yang sudah ada.

```powershell
cargo run -- queue:work
cargo run -- schedule:work
```

### Pilih penyedia AI

Pilih satu `AI_PROVIDER` di `.env` backend. Untuk memakai Gemini, ubah dua baris berikut dan isi kunci dari akun Google Anda.

```dotenv
AI_PROVIDER=gemini
GEMINI_API_KEY=
```

Untuk Claude, pilih `AI_PROVIDER=claude` dan isi `ANTHROPIC_API_KEY`. Cukup isi kunci penyedia yang dipilih. Periksa model bawaan di `.env.example` dan sesuaikan dengan akses akun. Model harus mendukung pemanggilan fungsi dan streaming. Mulai ulang server, worker, dan scheduler setelah mengubah konfigurasi. Periksa penyedia dan model di **AI Chatbot** pada panel admin.

| `AI_PROVIDER` | Kunci | Model |
| --- | --- | --- |
| [`openai`](https://developers.openai.com/api/docs/guides/function-calling?api-mode=chat) (bawaan) | `OPENAI_API_KEY` | `OPENAI_CHAT_MODEL` |
| [`claude`](https://platform.claude.com/docs/en/agents-and-tools/tool-use/implement-tool-use) atau `anthropic` | `ANTHROPIC_API_KEY` | `ANTHROPIC_CHAT_MODEL` |
| [`gemini`](https://ai.google.dev/gemini-api/docs/openai) atau `google` | `GEMINI_API_KEY` | `GEMINI_CHAT_MODEL` |
| [`groq`](https://console.groq.com/docs/openai) | `GROQ_API_KEY` | `GROQ_CHAT_MODEL` |
| [`deepseek`](https://api-docs.deepseek.com/) | `DEEPSEEK_API_KEY` | `DEEPSEEK_CHAT_MODEL` |
| [`mistral`](https://docs.mistral.ai/capabilities/function_calling/) | `MISTRAL_API_KEY` | `MISTRAL_CHAT_MODEL` |
| [`openrouter`](https://openrouter.ai/docs/api/reference/overview) | `OPENROUTER_API_KEY` | Isi `OPENROUTER_CHAT_MODEL` dengan ID lengkap `penyedia/model` |
| [`ollama`](https://docs.ollama.com/openai) | Tanpa kunci, layanan lokal di `127.0.0.1:11434` | `OLLAMA_CHAT_MODEL` harus sudah terpasang |
| `compatible` | `AI_API_KEY` | Isi `AI_CHAT_MODEL` dan `AI_BASE_URL` |

Untuk `compatible`, gunakan URL dasar HTTPS tepercaya seperti `https://api.example.com/v1`. Aplikasi menambahkan `/chat/completions` dan mengirim kunci dengan autentikasi Bearer. Layanan harus kompatibel dengan format OpenAI untuk pesan, fungsi, dan streaming SSE. Dalam Docker, alamat lokal Ollama merujuk ke kontainer web itu sendiri.

Jika konfigurasi belum lengkap, bantuan dasar tetap melayani FAQ yang cocok persis, panduan, beberapa pencarian katalog dan cek booking. Chatbot tidak otomatis mengalihkan percakapan ke penyedia lain. Jangan menaruh kunci di variabel `VITE_*`, instruksi admin, atau dokumen publik.

### Pencarian dokumen dan notifikasi

| Variabel | Kegunaan |
| --- | --- |
| `AI_EMBEDDING_PROVIDER` | `auto` menggunakan [embedding OpenAI](https://developers.openai.com/api/docs/guides/embeddings) hanya bila chat memakai OpenAI dan kuncinya tersedia. `local` selalu mencari kata di PostgreSQL. `openai` mengizinkan pengiriman dokumen terbit dan kueri pencarian ke OpenAI meskipun chat memakai penyedia lain. Opsi ini membutuhkan `OPENAI_API_KEY`. |
| `CHAT_INPUT_CENTS_PER_MILLION`, `CHAT_OUTPUT_CENTS_PER_MILLION`, `CHAT_EMBEDDING_CENTS_PER_MILLION` | Tarif dalam **sen USD per sejuta token**. Nilai bawaan input dan output hanya untuk `gpt-4.1-mini` di OpenAI (40 dan 160). Tarif embedding bawaan 2. Untuk model lain, isi kedua tarif chat agar estimasi tampil. Estimasi memakai tarif saat ini untuk seluruh bulan, termasuk jika model berganti. Jumlah token bisa kurang jika penyedia tidak melaporkan pemakaian saat streaming atau koneksi terputus. |
| `CHAT_TELEGRAM_BOT_TOKEN`, `CHAT_TELEGRAM_CHAT_ID` | Token bot dan tujuan yang diizinkan menerima [sendMessage](https://core.telegram.org/bots/api#sendmessage). Aktifkan notifikasi di dashboard. Jaga log HTTP pada tingkat info atau lebih tinggi dan samarkan URL Telegram pada proxy serta pemantauan karena jalurnya memuat token. |
| `QUEUE_CONNECTION`, `CACHE_STORE`, `SESSION_DRIVER` | Gunakan `database` agar proses server dan worker berbagi penyimpanan. |

1. Masuk sebagai admin atau super admin, buka **AI Chatbot** di `/admin/chatbot`. Atur nama, avatar, sapaan, gaya bahasa, dan nomor WhatsApp berawalan 62. Tombol WhatsApp muncul setelah nomor diisi. Status layanan mengacu pada mode chatbot, tanpa menjanjikan kehadiran admin.
2. Di **Pengetahuan**, tambahkan FAQ dan informasi bisnis resmi seperti jam buka, cara menghubungi cabang, ketentuan serta kebijakan. Perubahan otomatis memicu pengindeksan ulang. Data tarif, kalender, stok, alamat cabang, DP dan denda dibaca dari database saat dibutuhkan. Periksa foto dan harga di katalog saat mengonfirmasi booking.
3. Unggah PDF berteks, DOCX, atau TXT UTF-8 hingga 2 MB dan 32.000 karakter. Worker mengekstrak teks sebagai draf lalu membuang file asli. PDF hasil pindai memerlukan OCR terpisah. Klik **Perbarui data**, lalu **Edit** untuk meninjau teks dan menghapus data pribadi. Hanya terbitkan informasi untuk publik. Dokumen draf tetap privat. Jika **Indeks gagal**, periksa kuota, koneksi dan worker lalu simpan kembali sumber.
4. Tanpa embedding, worker menyiapkan potongan dokumen untuk pencarian kata di PostgreSQL. Jika embedding diaktifkan kemudian, scheduler menjadwalkan pengindeksan ulang sumber lokal. Pencarian semantik memakai `text-embedding-3-small` dengan 512 dimensi dalam kolom PostgreSQL `real[]`. Pencarian memilih hingga empat potongan relevan dari revisi terbit.
5. **Percakapan** menampilkan riwayat, pertanyaan tak terjawab dan antrean tindak lanjut. Pesan pertama yang memerlukan tindak lanjut memicu notifikasi berisi nomor percakapan, kategori dan jumlah pertanyaan. Tandai selesai setelah ditangani. Penghapusan oleh admin menghapus pesan terkait. Memulai percakapan baru mengarsipkan riwayat lama.

### Privasi dan batas

Pengunjung diidentifikasi lewat sesi server. Pelanggan yang masuk melihat chat akunnya dan hingga tiga booking terbaru miliknya. Widget memuat 50 pasang pesan terakhir saat dibuka. AI dapat menggunakan enam pertanyaan terakhir yang lolos penyaringan dan nama produk terkait. Hasil cek booking tetap lokal. Server mengirim pertanyaan tersaring, instruksi layanan, data katalog publik dan kutipan terbitan yang relevan ke penyedia chat yang dipilih. Permintaan chat langsung ke OpenAI menggunakan `store: false`. Periksa kebijakan penyimpanan penyedia sebelum mengaktifkannya. Penyaringan berbasis pola tidak bisa mengenali setiap bentuk informasi pribadi. Informasikan penggunaan layanan eksternal kepada pelanggan dan jangan meminta kredensial melalui chat.

Setelan awal mengaktifkan widget, membatasi 100 pertanyaan AI per hari WIB untuk semua pelanggan, dan menyimpan chat 30 hari sejak interaksi terakhir. Batas 0 mengaktifkan bantuan dasar. Satu pertanyaan dapat memakai dua panggilan model dan satu embedding. Pengindeksan dokumen dihitung terpisah. Tetapkan anggaran dan peringatan biaya di penyedia. Pesan dibatasi 600 karakter, 12 pengiriman per menit per klien dan pemeriksaan duplikasi selama 4 detik. Scheduler memeriksa retensi setiap 5 menit. Rekap token harian tidak memuat teks pelanggan. Angka percakapan pada dashboard menghitung riwayat yang masih tersimpan.

### Docker dan Dokploy

Gunakan PostgreSQL yang dapat dijangkau dari jaringan kontainer. Siapkan environment produksi khusus dengan `APP_KEY`, `APP_URL` HTTPS, `DATABASE_URL`, `DB_CONNECTION=postgres`, dan variabel di atas. Jangan memakai alamat loopback host untuk database di kontainer. File Compose menjalankan migrasi maju sekali sebelum web, worker, dan satu scheduler dinyalakan. Periksa migrasi tertunda lebih dulu karena perintah `migrate --force` menerapkan semuanya.

```sh
docker compose -f compose.chatbot.yaml config --quiet
docker compose -f compose.chatbot.yaml build web
docker compose -f compose.chatbot.yaml up -d --no-build
docker compose -f compose.chatbot.yaml ps -a
docker compose -f compose.chatbot.yaml logs --tail 50 worker scheduler
```

Di [Dokploy Docker Compose](https://docs.dokploy.com/docs/core/docker-compose), pilih repositori ini, gunakan `compose.chatbot.yaml` dari root, dan isi tab Environment. Compose memuatnya lewat `env_file: .env`. Arahkan domain HTTPS ke layanan `web` port internal 8000. Port ini hanya diekspos di jaringan Docker. Untuk penggunaan Docker mandiri, hubungkan reverse proxy ke jaringan tersebut. Uji `/up`, pastikan `migrate` selesai dengan kode 0, lalu uji chat dan unggah draf. Matikan buffering respons pada proxy untuk `/chat`, beri waktu baca di atas 60 detik, dan konfigurasikan proxy tepercaya sesuai jaringan deployment di `src/app.rs` agar limit per IP akurat. Batasi sumber daya worker untuk pemrosesan dokumen. Pantau antrean gagal, koneksi database, biaya dan ketersediaan server.

### Pengujian

Tes Rust menggunakan PostgreSQL pengujian terisolasi dan klien HTTP palsu. Tes Chromium menulis percakapan dan dokumen pada server tujuan. Gunakan server lokal dengan database uji terpisah, `AI_PROVIDER=openai`, tanpa kunci AI atau Telegram, worker aktif atau `QUEUE_CONNECTION=sync`. Untuk skenario admin, atur `CHAT_TEST_ADMIN` dan `CHAT_TEST_PASSWORD` ke kredensial akun admin khusus pengujian. Sesuaikan alamat server uji di bawah.

```powershell
cargo test --test chatbot --test chatbot_jobs
npm.cmd run types:check
npm.cmd run check
npx.cmd vp test run
npx.cmd playwright install chromium
$env:CHAT_TEST_URL='http://127.0.0.1:8187'
node --test tests/chatbot.browser.mjs
```

## About Laravel

Laravel for Rust is a full-stack web framework built for ambitious applications. We believe building software should be a productive, rewarding experience from day one. Laravel gives you everything you need out of the box by handling the foundational pieces of modern web development, such as:

- [Simple, fast routing engine](https://laravel.com/rust/docs/routing).
- Modern frontends in React or Vue with [Inertia](https://laravel.com/rust/docs/inertia).
- Expressive [request validation](https://laravel.com/rust/docs/validation).
- Multiple back-ends for [session](https://laravel.com/rust/docs/session) and [cache](https://laravel.com/rust/docs/cache) storage.
- Expressive, intuitive [database ORM](https://laravel.com/rust/docs/models).
- Database agnostic [schema migrations](https://laravel.com/rust/docs/migrations).
- [Robust background job processing](https://laravel.com/rust/docs/queues).
- [Concurrent task management](https://laravel.com/rust/docs/tasks).
- [Durable, fault-tolerant workflows](https://laravel.com/rust/docs/workflows).
- [Real-time event broadcasting](https://laravel.com/rust/docs/broadcasting).

Laravel is accessible, powerful, and provides tools required for large, robust applications.

## Learning Laravel

Laravel for Rust has extensive and thorough [documentation](https://laravel.com/rust/docs), making it a breeze to get started with the framework. If you're new to Laravel for Rust, start with the [installation guide](https://laravel.com/rust/docs/installation).

## Code of Conduct

In order to ensure that the Laravel community is welcoming to all, please review and abide by the [Code of Conduct](https://laravel.com/docs/contributions#code-of-conduct).

## Security Vulnerabilities

Please review [our security policy](https://github.com/laravel/rust/security/policy) on how to report security vulnerabilities.

## License

Laravel for Rust is open-sourced software licensed under the [MIT license](https://opensource.org/licenses/MIT).

