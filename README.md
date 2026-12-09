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

## Deployment: Enzonic Node.js Hosting

Aplikasi ini adalah server Express yang membuka port HTTP dan koneksi Socket.IO. Jalankan sebagai server Node.js jangka panjang, bukan sebagai situs statis.

- Runtime: Node.js 22 atau lebih baru.
- Install command: `npm install`.
- Start command: `npm start`.
- Port: gunakan nilai `PORT` yang disediakan Enzonic.
- Health check: buka `/health`.
- Environment variable wajib: `ADMIN_TOKEN`.
- Environment variable persistensi: `GAME_STATE_FILE`, diarahkan ke path yang benar-benar writable dan persisten di server Enzonic.

Jika GitHub Sync tidak digunakan, unggah arsip branch `v3-hardening` melalui File Manager atau SFTP Enzonic. Pastikan `package.json` dan `server.js` berada langsung di root aplikasi, bukan di dalam folder proyek bersarang. Jalankan `npm install`, atur environment variable di panel, lalu jalankan `npm start`.

Jangan menebak path persistent storage. Periksa path yang disediakan panel/file manager Enzonic, lalu masukkan path lengkap untuk `GAME_STATE_FILE`. Jangan memasukkan nilai `ADMIN_TOKEN` ke ZIP, GitHub, atau log. Setelah konfigurasi, lakukan uji restart dan redeploy sambil memastikan skor tetap ada. Jika direktori aplikasi tidak persisten, konfigurasi tersebut belum layak untuk menyimpan skor produksi.

Periksa kebijakan uptime paket hosting yang digunakan. Paket gratis dapat memerlukan check-in berkala; untuk LIVE yang harus selalu aktif, pastikan layanan tidak berhenti ketika check-in terlewat.

## Koneksi dan pengujian

- Socket.IO menyiapkan connection-state recovery untuk gangguan sementara; pemulihan bersifat best-effort.
- Klien tetap menerima snapshot game terbaru saat tersambung.
- `npm test` menjalankan pengujian Node bawaan, termasuk tes integrasi dua klien, autentikasi admin, sinkronisasi state, dan pemulihan snapshot setelah server restart.
- GitHub Actions menjalankan tes pada push branch `main` dan `v3-hardening`, serta pull request ke `main`.

## Catatan operasional

- Pertahankan branch `main` sebagai versi produksi sampai branch pengembangan lolos review dan uji hosting.
- Integrasi TikTok menggunakan library pihak ketiga tidak resmi; kompatibilitas dapat berubah. Jangan memasukkan password, cookie, atau kode login TikTok.
- Sebelum penggunaan publik, lakukan uji dua perangkat, uji restart dengan persistent storage, dan tinjau keamanan serta pembatasan akses hosting.
