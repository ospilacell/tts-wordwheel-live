# TTS & Word Wheel LIVE

Dashboard permainan TTS dan Word Wheel dengan sinkronisasi real-time melalui Socket.IO.

## Menjalankan server

- Node.js 22 atau lebih baru
- `npm install`
- `npm start`
- Buka port yang disediakan hosting (default lokal 3000)

## Konfigurasi pengelola

Setel environment variable `ADMIN_TOKEN` pada hosting dengan nilai acak yang panjang dan rahasia. Masukkan nilai yang sama pada bagian **Akses Pengelola** di dashboard. Tanpa variabel ini, kontrol pengelola (pilih permainan, demo input, sambung/putus TikTok LIVE) ditolak oleh server.

Jangan pernah menaruh token di source code, repository, URL, atau membagikannya ke publik. Jika token bocor, ganti di environment hosting dan restart layanan.

## Persistensi skor

GameEngine menyimpan state ke `GAME_STATE_FILE` (default `./data/game-state.json`). Untuk mempertahankan skor setelah restart/redeploy, arahkan `GAME_STATE_FILE` ke direktori pada persistent storage yang dapat ditulis. Filesystem sementara atau direktori deployment yang diganti saat rilis tidak menjamin data bertahan. Uji restart dan redeploy pada hosting sebelum penggunaan nyata.

## Menjalankan di Enzonic

Aplikasi ini adalah server Express yang membuka port HTTP dan koneksi Socket.IO. Jalankan sebagai **Node.js server jangka panjang**, bukan sebagai situs statis atau function/serverless handler.

- Runtime: Node.js 22 atau lebih baru.
- Build/install command: `npm install`.
- Start command: `npm start`.
- Port: gunakan nilai `PORT` yang disediakan Enzonic.
- Health check: `/health`.
- Environment variable wajib: `ADMIN_TOKEN`.
- Environment variable persistensi: `GAME_STATE_FILE`, diarahkan ke path yang benar-benar writable dan persisten di server Enzonic.

Jangan menebak path persistent storage. Periksa path yang disediakan panel/file manager Enzonic, lalu masukkan path lengkap untuk `GAME_STATE_FILE`. Jika memakai Enzonic Deploy, pastikan project berjalan dalam server mode untuk mendukung Socket.IO. Jangan menganggap file lokal otomatis bertahan antar-deployment; verifikasi dengan uji restart dan redeploy atau gunakan database persisten.

Untuk LIVE yang harus selalu tersedia, periksa kebijakan tidur/Always On dari paket Enzonic yang digunakan. Jangan menaruh nilai `ADMIN_TOKEN` di GitHub Actions log, commit, atau file yang dipublikasikan.

## Koneksi dan pengujian

- Socket.IO menyiapkan connection-state recovery untuk gangguan sementara; pemulihan bersifat best-effort.
- Klien tetap menerima snapshot game terbaru saat tersambung.
- `npm test` menjalankan pengujian Node bawaan, termasuk tes integrasi dua klien, autentikasi admin, sinkronisasi state, dan pemulihan snapshot setelah server restart.
- GitHub Actions menjalankan tes pada push branch `main` dan `v3-hardening`, serta pull request ke `main`.

## Catatan operasional

- Pertahankan branch `main` sebagai versi produksi sampai branch pengembangan lolos review dan uji hosting.
- Integrasi TikTok menggunakan library pihak ketiga tidak resmi; kompatibilitas dapat berubah. Jangan memasukkan password, cookie, atau kode login TikTok.
- Sebelum penggunaan publik, lakukan uji dua perangkat, uji restart dengan persistent storage, dan tinjau keamanan serta pembatasan akses hosting.
