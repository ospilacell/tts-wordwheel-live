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

## Persistensi data

**Direkomendasikan untuk hosting:** hubungkan database PostgreSQL melalui panel hosting. Aplikasi menggunakan `DATABASE_URL` untuk transaksi dan query biasa, serta `DATABASE_URL_UNPOOLED` untuk koneksi khusus `LISTEN/NOTIFY`. Koneksi langsung/unpooled diperlukan karena listener PostgreSQL memakai status sesi dan tidak kompatibel dengan transaction pooler. Enzonic menyediakan kedua variabel saat database ditautkan. Saat variabel ini tersedia, PostgreSQL menjadi sumber data utama; server memuat snapshot dari tabel `game_state` saat startup dan menyimpan perubahan skor serta permainan sebelum menyiarkan state baru. Tabel dibuat otomatis saat aplikasi mulai.

Pada V3, PostgreSQL adalah satu-satunya sumber data utama. Jika tabel database belum memiliki singleton state, server membuat state awal yang bersih. Server tidak mengimpor `GAME_STATE_FILE` atau legacy JSON ke PostgreSQL, sehingga data Demo lama tidak dapat masuk kembali melalui proses startup.

Jika `DATABASE_URL` tidak tersedia, aplikasi kembali menggunakan penyimpanan JSON lokal melalui `GAME_STATE_FILE` (default `./data/game-state.json`). Penyimpanan lokal hanya aman bila path tersebut berada pada persistent storage yang dapat ditulis. Filesystem sementara atau direktori deployment yang diganti saat rilis tidak menjamin data bertahan.

Jangan pernah memasukkan nilai connection string atau kredensial database ke repository, source code, tangkapan layar publik, atau log.

## Deployment: Enzonic Node.js Hosting

Aplikasi ini adalah server Express yang membuka port HTTP dan koneksi Socket.IO. Jalankan sebagai server Node.js jangka panjang, bukan sebagai situs statis.

- Runtime: Node.js 22 atau lebih baru.
- Install command: `npm install`.
- Start command: `npm start`.
- Port: gunakan nilai `PORT` yang disediakan Enzonic.
- Health check: buka `/health`.
- Environment variable pengelola: `ADMIN_TOKEN`.
- Environment variable database: `DATABASE_URL` dan `DATABASE_URL_UNPOOLED` (keduanya disediakan saat PostgreSQL Enzonic ditautkan; variabel kedua dipakai untuk listener langsung `LISTEN/NOTIFY`).
- Fallback opsional: `GAME_STATE_FILE` untuk mode JSON lokal atau migrasi awal.

Setelah database ditautkan, pastikan `DATABASE_URL` tersedia di environment aplikasi dan lakukan uji startup, penyimpanan skor, restart, serta pemuatan kembali skor. Endpoint `/health` melaporkan mode persistensi yang sedang digunakan, status koneksi LIVE, username room yang tersambung, serta diagnostik komentar TikTok (`chatEventsReceived`, `recognizedCommands`, `acceptedAnswers`, `lastChatAt`). Nilai diagnostik dimulai dari nol setelah proses server baru dan bertambah hanya ketika event CHAT diterima di proses yang terhubung. Endpoint ini tidak menampilkan isi komentar atau identitas penonton. Data diagnostik adalah indikator observasi, bukan bukti bahwa komentar akan selalu diterima; validasi akhir tetap memakai komentar nyata dari akun penonton. Endpoint `/health` tidak menggantikan uji baca/tulis database.

## Koneksi dan pengujian

- Socket.IO menyiapkan connection-state recovery untuk gangguan sementara; pemulihan bersifat best-effort.
- Klien tetap menerima snapshot game terbaru saat tersambung.
- `npm test` menjalankan pengujian Node bawaan untuk game engine, adapter TikTok, autentikasi admin, penyimpanan PostgreSQL (mock pool), dan pemulihan state.
- GitHub Actions menjalankan tes pada push branch pengembangan dan pull request ke `main`.

## Lab evaluasi game eksternal (branch pengembangan)

Branch `v3-game-embed-evaluation` menambahkan halaman terpisah `/game-lab.html`. Express sudah melayani direktori `public` melalui `express.static('public')`, sehingga halaman ini tersedia sebagai file statis saat branch tersebut dijalankan. Halaman ini bukan bagian dari dashboard produksi.

Kandidat yang ditampilkan:
- Crossword Labs: kandidat TTS berbahasa Indonesia; alamat embed perlu diuji langsung.
- Puzzel.org: contoh embed penyedia; contoh puzzle belum merupakan konten Indonesia milik proyek.
- Yuzool Word Wheel: kandidat roda kata; bahasa Indonesia belum dikonfirmasi.

Batasan yang diketahui:
- Iframe lintas-domain hanya menampilkan game; V3 tidak dapat membaca isi halaman atau skor secara langsung karena batas keamanan browser.
- Jangan menganggap skor tersinkron ke PostgreSQL. Integrasi memerlukan API atau pesan lintas-frame resmi yang didokumentasikan penyedia.
- Rasio area host dibuat portrait, tetapi game di dalam iframe dapat mempertahankan layout sendiri dan belum terbukti memenuhi 9:16.
- Halaman evaluasi tidak mengubah database, konektor TikTok, otorisasi admin, atau leaderboard produksi.

Jalankan branch pengembangan dan buka `/game-lab.html` untuk memeriksa setiap kandidat. Jangan gabungkan ke branch produksi sebelum URL embed, dukungan Bahasa Indonesia, tampilan HP, kebijakan penyedia, dan jalur integrasi skor diverifikasi.



### Bukti integrasi Puzzel.org (12 Desember 2026)

Dokumentasi resmi Puzzel.org menyatakan aktivitas dapat mengirim hasil melalui webhook HTTPS atau `postMessage` ke halaman yang menyematkannya. Kedua opsi ini memerlukan paket berbayar dan harus diaktifkan per aktivitas di menu Developer. Halaman `/game-lab.html` kini memiliki listener pengujian yang memeriksa `event.origin === https://puzzel.org` dan `event.source` harus iframe aktif; listener hanya menampilkan daftar field dan beberapa nilai skor/progres yang aman secara lokal, tanpa menyimpan atau meneruskan data. Rujukan: https://puzzel.org/en/developers/integrations

Puzzel.org menyediakan Puzzle API untuk membuat aktivitas melalui kode (10 aktivitas/hari pada dokumentasi saat ini), tetapi memerlukan API key dan email akun. Bahasa URL tidak menerjemahkan konten: clue dan jawaban tetap harus disediakan dalam Bahasa Indonesia. Rujukan: https://puzzel.org/en/developers/puzzle-api

**Keputusan kandidat:** Puzzel.org adalah jalur TTS paling layak untuk integrasi hasil V3 karena dokumentasi resmi webhook/postMessage sudah tersedia. Tetap belum siap produksi: butuh akun/paket dan API key pemilik, aktivitas TTS Indonesia yang dibuat, pengaturan Developer aktif, serta validasi skor di PostgreSQL. Yuzool Word Wheel tetap kandidat cadangan saja karena produknya daily nine-letter wheel dan tidak ada bukti Bahasa Indonesia atau callback skor pada dokumentasi yang diperiksa. Crossword Labs menyediakan iframe resmi, tetapi belum ditemukan dokumentasi hasil/skor terintegrasi.

## Catatan operasional

- Pertahankan branch produksi dan V2 terpisah sampai branch pengembangan lolos review dan uji hosting.
- Integrasi TikTok menggunakan library pihak ketiga tidak resmi; kompatibilitas dapat berubah. Jangan memasukkan password, cookie, atau kode login TikTok.
- Sebelum penggunaan publik, lakukan uji dua perangkat, uji restart dengan database nyata, dan tinjau keamanan serta pembatasan akses hosting.


### Kamus awal Word Wheel Bahasa Indonesia

File `docs/indonesian-wordwheel-dictionary-seed.json` menambahkan 183 kata unik untuk prototipe Word Wheel. Setiap entri memiliki ID stabil dan panjang kata; aturan awal membatasi kata 3–9 huruf. Ini adalah seed pengembangan, bukan kamus KBBI tervalidasi, bukan bank soal tak terbatas, dan belum tersambung ke game runtime atau PostgreSQL. Sebelum LIVE, lakukan validasi kosakata, moderasi kata, deduplikasi lintas level, serta uji pembentukan roda huruf dan jawaban.


### Prototipe permainan Indonesia lokal

File `public/local-game-prototype.html` menambahkan prototipe yang dapat dimainkan menggunakan bank konten proyek:
- TTS petunjuk: menampilkan petunjuk dan memeriksa jawaban dari 30 entri seed.
- Word Wheel: mengacak huruf dari kata dalam kamus seed, memeriksa kata yang tersedia dan kecocokan huruf, serta memberi skor lokal.

Buka `/local-game-prototype.html` pada deployment branch pengembangan. Ini prototipe front-end: skor hanya berada di memori browser, tidak tersimpan setelah reload, tidak dikirim ke server, dan tidak masuk leaderboard. TTS ini berupa permainan tebak jawaban berdasarkan petunjuk, belum berupa papan silang/grid TTS. Jangan promosikan sebagai integrasi LIVE atau sebagai bank soal tak terbatas. Tahap berikutnya: validasi kata/petunjuk, tes browser, desain grid TTS, API skor terautentikasi, dan persistensi PostgreSQL.


### Tes otomatis konten game

File `test/game-content.test.js` menambahkan pemeriksaan Node.js untuk validitas JSON bank TTS, ID soal unik, format jawaban, keunikan dan panjang kata Word Wheel, serta keberadaan mekanisme skor lokal prototipe. Jalankan dengan `npm test`. Hasil tes harus tetap diperiksa di CI sebelum PR siap digabung.


### Eksperimen TTS berbentuk kotak silang

Halaman `public/crossword-grid-prototype.html` menambahkan generator grid mendatar/menurun berbasis persilangan huruf dari bank petunjuk Indonesia. Halaman ini eksperimental: algoritme greedy dapat menghasilkan jumlah kata yang berbeda pada setiap puzzle dan tidak menjamin seluruh bank terpasang. Uji manual di browser tetap diperlukan. Jawaban dan skor diproses di browser; belum ada penyimpanan PostgreSQL, leaderboard, timer, identitas pemain, atau sinkronisasi LIVE. Jangan jadikan halaman ini produksi sebelum pengujian layout ponsel, validasi seluruh persilangan, aksesibilitas, dan API skor server selesai.


### Runtime game engine memakai bank konten Indonesia

Perubahan pada `src/game-engine.js` menghapus daftar hard-coded tiga soal TTS dan empat jawaban Word Wheel. Engine kini memuat soal TTS dari `docs/indonesian-crossword-bank-seed.json` dan kosakata Word Wheel dari `docs/indonesian-wordwheel-dictionary-seed.json`. Roda huruf awal tetap stabil agar perilaku game lama tidak berubah, sedangkan daftar jawaban yang diterima dihitung dari kamus dan huruf yang tersedia. Tes runtime ada di `test/game-engine.test.js`.

Catatan: ini menghubungkan konten seed ke jalur skor engine yang sudah digunakan server, tetapi bukan bank tak terbatas, belum berupa generator puzzle TTS penuh di dashboard utama, dan belum membuktikan perilaku pada Production. Perubahan konten juga mengubah daftar soal yang dianggap sudah terjawab; skor historis dipertahankan, tetapi ID soal lama yang tidak ada dalam bank baru tidak lagi ditandai selesai.
