# Website Bakesbangpol Kabupaten Ponorogo

Website publik dan panel pengelola berita berbasis HTML, Tailwind CSS, Express, dan MySQL/MariaDB. Fitur mencakup berita, komentar, serta FAQ dengan jawaban tetap. E-IDI bukan bagian dari layanan Bakesbangpol ini dan dikembangkan sebagai aplikasi terpisah di repository `bakesbangpol-ponorogo-idi`.

## Menjalankan secara lokal

Butuh Node.js 18 atau lebih baru.

```powershell
npm install
Copy-Item .env.example .env
```

Edit `.env` sebelum menjalankan server:

- Buat `ADMIN_TOTP_ENCRYPTION_KEY` satu kali dengan `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`; simpan di secret manager dan backup terpisah. Jangan menggantinya saat server berjalan karena secret MFA tersimpan terenkripsi dengan kunci ini.
- Atur `DATABASE_URL` ke database MySQL/MariaDB yang disediakan untuk aplikasi, misalnya `mysql://user:password@localhost:3306/bakesbangpol`. Untuk MariaDB lokal melalui XAMPP, sesuaikan host, port, dan kredensialnya. Jangan masukkan kredensial database ke Git.
- Untuk pengembangan lokal melalui HTTP, `COOKIE_SECURE=false` dapat dipakai. Produksi wajib menggunakan HTTPS dan `COOKIE_SECURE=true`.

```powershell
npm start
```

- Situs: <http://localhost:3000>
- Admin berita: <http://localhost:3000/admin/>

`public/css/output.css` sudah dikompilasi. Jalankan `npm run css` setelah mengubah kelas Tailwind atau `src/input.css`.

## Database dan data

Data runtime disimpan di MySQL/MariaDB pada tabel `app_state` sebagai dokumen JSON terpisah untuk berita, komentar/reaksi/laporan, pengaturan situs, dokumentasi kegiatan, dan struktur organisasi. JSON disimpan sebagai teks dan divalidasi oleh constraint skema. Tabel memakai InnoDB; penulisan dokumen menggunakan transaksi serta row lock, dan penghapusan berita beserta data komentar terkait dilakukan secara atomik. Skema berversi berada di `migrations/`.

JSON lama hanya menjadi sumber impor satu kali. Perintah impor default hanya melakukan dry-run dan tidak mengubah database. Foto berita dan dokumentasi disimpan di `public/uploads/`, terpisah dari database; gunakan disk persisten atau object storage yang disetujui. Cadangkan database dan unggahan, lalu uji pemulihannya. Jangan unggah `.env`, backup berisi data pengguna, atau log audit ke repositori.

Admin dashboard menyediakan pengelolaan **Struktur organisasi** untuk menambah, mengedit, memindahkan, dan menghapus anggota serta mengganti foto (JPG/PNG/WebP, maksimal 3 MB). Perubahan langsung tampil di beranda. Foto yang belum diunggah ditampilkan sebagai inisial, bukan foto rekaan. Dashboard juga menyediakan formulir **Dokumentasi** untuk menerbitkan postingan album foto kegiatan secara mandiri (maksimal 10 foto per postingan, JPG/PNG/WebP, 3 MB per foto), serta menu **Pengaturan situs** untuk identitas dan kontak serta banner pengumuman. Dokumentasi tidak dibuat dari berita. FAQ situs berisi jawaban tetap dan tidak mengirim pertanyaan ke layanan AI.

Panel admin berita, komentar, dan pengaturan situs menggunakan sesi login yang sama. Pengelolaan E-IDI tidak tersedia di aplikasi ini.

### Menyiapkan skema dan mengimpor JSON

1. Pastikan MySQL/MariaDB dapat diakses melalui `DATABASE_URL`.
2. Jalankan migrasi skema dan periksa bahwa perintah selesai tanpa error:

   ```powershell
   npm run db:migrate
   ```
3. Pratinjau sumber lokal. Perintah ini menampilkan jumlah data dan checksum, tanpa menampilkan isi komentar:

   ```powershell
   npm run db:import
   ```
4. Verifikasi sumber, jumlah, dan checksum. Impor hanya ke database kosong yang sudah dimigrasikan:

   ```powershell
   npm run db:import -- --apply
   ```

   Impor ditransaksikan, menolak database yang sudah berisi salah satu dokumen, dan tidak menimpa data. Sumber defaultnya adalah `data/berita.json`, `data/komentar.json`, `data/site-settings.json`, dan `data/struktur.json`; gunakan `--news-file`, `--comments-file`, `--settings-file`, atau `--structure-file` untuk jalur berbeda.
5. Setelah impor berhasil, buat akun admin sesuai langkah berikut, lalu jalankan `npm start`. Server memerlukan seluruh dokumen tersedia di database dan akan gagal startup jika migrasi/impor belum dilakukan.

Setelah migrasi selesai, buat akun admin satu per satu melalui terminal interaktif:

```powershell
npm run admin:manage -- create nama.pengelola
```

Masukkan password minimal 16 karakter tanpa terlihat di terminal, lalu tambahkan secret TOTP yang ditampilkan ke aplikasi authenticator dan masukkan kode verifikasi. Secret hanya ditampilkan sekali. Nonaktifkan akun saat petugas tidak lagi bertugas dengan `npm run admin:manage -- disable nama.pengelola`; aktifkan kembali dengan `enable`, atau ganti password dan perangkat MFA dengan `reset`. Perintah reset juga mencabut sesi aktif. Login memerlukan username, password, dan kode authenticator.

JSON sumber tidak dihapus atau diubah. Data berita lokal yang ada ketika impor dijalankan akan ikut menjadi sumber awal. Tetapkan database staging/produksi, hak akses minimum, enkripsi koneksi, backup/restore, retensi, pemantauan, serta prosedur cutover bersama pengelola infrastruktur instansi.

## Persiapan sebelum serah-terima/publikasi

Konfirmasi dan isi bersama pihak Bakesbangpol:

1. Logo, foto, alamat, telepon, email, jam layanan, profil, struktur pejabat, serta tautan kanal resmi.
2. Berita contoh dan seluruh materi publik, termasuk hak penggunaan foto.
3. Pengelola yang bertanggung jawab atas moderasi komentar, laporan, akun admin, backup, retensi log, dan permintaan penghapusan data.
4. Persetujuan instansi atas penggunaan aset CDN eksternal yang dijelaskan pada halaman Kebijakan.
5. Kebutuhan PPID dan tautan resminya. Halaman Aspirasi hanya mengarahkan ke kanal eksternal dan bukan sistem pengaduan tersimpan di situs.

## Deploy dan batas operasional

Sebelum menjalankan `npm start` di produksi, atur `NODE_ENV=production`, `ADMIN_TOTP_ENCRYPTION_KEY` yang stabil, dan `COOKIE_SECURE=true`. Server akan menolak startup produksi jika kunci enkripsi MFA atau cookie HTTPS belum dikonfigurasi. Jalankan `npm run db:migrate`, buat akun admin individual, lalu uji login MFA sebelum membuka akses publik. CSP saat ini berjalan dalam mode laporan saja; temuan dikirim ke log aplikasi dan tidak memblokir konten.

Tempatkan aplikasi di belakang HTTPS yang dikelola instansi. Bila menggunakan reverse proxy, set `TRUST_PROXY_HOPS` ke jumlah hop proxy yang tepercaya dan dikendalikan sendiri (misalnya `1` untuk satu proxy); jangan percaya header proxy dari klien langsung.

Endpoint `GET /healthz` dapat digunakan oleh pemantauan atau reverse proxy untuk memeriksa kesiapan aplikasi dan koneksi database. Endpoint hanya mengembalikan status umum, tanpa detail koneksi.

Sesi admin, pembatasan laju, dan percobaan login masih berada di memori satu proses. Karena itu:

- Login admin membuat sesi dengan cookie `HttpOnly` dan `SameSite=Strict`, maksimal 8 jam dan berakhir setelah 30 menit tidak aktif; 3 percobaan login gagal mengunci alamat IP selama 15 menit.
- Gunakan satu instance aplikasi. Restart mengakhiri sesi dan menghapus penghitung laju di memori; unggahan berita memerlukan disk persisten.
- Jangan menjalankan beberapa instance sebelum sesi dan rate limiter dipindahkan ke penyimpanan bersama yang sesuai.
- Akun admin individual memakai password scrypt dan TOTP; secret TOTP dienkripsi dengan `ADMIN_TOTP_ENCRYPTION_KEY`. Simpan kunci itu di secret manager dan cadangan yang aksesnya terbatas.
- Tetapkan backup, retensi, akses log, pemantauan, dan prosedur pemulihan dengan pengelola sistem.

## Fitur publik

Komentar tidak memerlukan akun dan menunggu persetujuan admin. Pengunjung dapat membalas komentar, memberi reaksi suka/tidak suka, melaporkan komentar, dan membagikan tautan berita. FAQ situs menyediakan jawaban tetap atas pertanyaan umum; pertanyaan tidak dikirim ke layanan AI. Rincian pemrosesan data ada di halaman Kebijakan.

Galeri **Dokumentasi kegiatan** di beranda menampilkan postingan album yang diunggah admin secara mandiri. Foto dapat difilter berdasarkan bidang, dibuka dalam tampilan foto besar, dinavigasi sebagai album, dan dimuat bertahap. Admin dapat memberi judul, bidang, tanggal, dan keterangan singkat; unggahan menerima maksimal 10 foto JPG, PNG, atau WebP dengan batas 3 MB per foto. Data foto disimpan di MySQL/MariaDB dan file gambarnya di `public/uploads/`. Migrasi `004_dokumentasi_mandiri.sql` menghapus entri galeri hasil salinan berita sebelumnya tanpa menghapus foto berita atau file yang masih dipakai berita.

Struktur organisasi di beranda dimuat dari MySQL/MariaDB dan dikelola melalui bagian **Struktur organisasi** di panel admin. Admin dapat mengubah nama, jabatan, bagian, dan foto tiap anggota, serta menambah atau menghapus anggota. Migrasi `005_struktur_organisasi.sql` menambahkan data awal 30 anggota; foto anggota dapat diisi atau diperbarui melalui dashboard.

Panel admin juga menampilkan **Log aktivitas** untuk percobaan login, akses admin yang ditolak, dan perubahan berita, struktur, dokumentasi, pengaturan, komentar, serta laporan. Migrasi `006_admin_activity.sql` membuat tabel log; aktivitas admin disimpan maksimal 180 hari atau 10.000 catatan. Aktivitas mencatat username admin; password, kode MFA, secret MFA, isi komentar, dan alamat IP tidak disimpan dalam log tersebut.

Dashboard **Analitik trafik** menghitung tampilan halaman dan perkiraan pengunjung unik, dengan grafik rentang 7, 30, 90, atau 180 hari. ID pengunjung acak dibuat dan disimpan di localStorage browser; situs tidak merekam IP atau informasi perangkat untuk analitik. Pengunjung dapat menonaktifkan pengukuran pada halaman Kebijakan & Privasi. Migrasi `007_traffic_analytics.sql` membuat penyimpanan kunjungan dengan retensi 180 hari. Admin dapat mengunduh CSV ringkasan harian dan log aktivitas melalui dashboard. Terapkan migrasi dengan `npm run db:migrate` sebelum memakai fitur ini.

## Perintah

- `npm start` — menjalankan server.
- `npm run db:migrate` — menerapkan migrasi skema MySQL/MariaDB.
- `npm run admin:manage -- create <username>` — membuat akun admin individual dan menyiapkan MFA.
- `npm run admin:manage -- disable <username>` — menonaktifkan akun admin dan memutus aksesnya.
- `npm run admin:manage -- enable <username>` — mengaktifkan akun admin kembali.
- `npm run admin:manage -- reset <username>` — mengganti password dan MFA serta mencabut sesi akun.
- `npm run db:import` — validasi dan dry-run JSON tanpa mengubah database.
- `npm run db:import -- --apply` — impor sumber JSON ke database kosong.
- `npm run css` — membangun CSS minified.
- `npm run dev:css` — memantau perubahan CSS Tailwind.
