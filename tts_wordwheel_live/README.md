# TTS & Word Wheel LIVE — Online Demo

Starter project untuk dashboard game dua perangkat.

**Penting:** paket ini hanya memproses komentar simulasi. Belum ada koneksi TikTok LIVE atau pembaca komentar. Jangan masukkan password, cookie, token, atau kode login TikTok ke aplikasi ini.

## Deploy contoh ke Render

1. Buat akun di Render dan akun GitHub jika belum punya.
2. Buat repository GitHub baru, lalu unggah semua isi folder project ini.
3. Di Render, pilih **New → Blueprint** dan hubungkan repository tersebut.
4. Render akan membaca `render.yaml`. Tinjau pengaturan lalu buat layanan.
5. Setelah deploy selesai, buka URL HTTPS yang diberikan Render pada kedua HP.
6. Gunakan tombol simulasi komentar untuk menguji jawaban, skor, dan sinkronisasi.

## Menjalankan sendiri

1. Gunakan Node.js LTS.
2. Jalankan `npm install`.
3. Jalankan `npm start`.
4. Buka `http://localhost:3000` pada perangkat yang menjalankan server.
   Untuk akses dari HP lain pada jaringan lokal, gunakan alamat LAN perangkat server.

## Batasan prototipe

- Skor tersimpan sementara di memori; restart server akan menghapus skor.
- Semua pengunjung URL demo dapat berinteraksi; jangan publikasikan URL untuk penggunaan produksi tanpa autentikasi.
- Server cloud dibutuhkan untuk akses dari jaringan berbeda.
- WebSocket/Socket.IO digunakan untuk sinkronisasi langsung.
- Integrasi komentar TikTok tidak disertakan. Integrasi di masa depan harus memakai jalur yang diizinkan platform dan mematuhi ketentuannya.
- Hosting gratis dapat memiliki batas pemakaian, jeda layanan, atau kebijakan yang berubah; periksa ketentuan penyedia sebelum digunakan.
