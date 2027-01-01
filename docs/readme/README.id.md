<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Pengolah kata lengkap, langsung di browser</strong><br>
  Gratis · Sumber Terbuka · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Lisensi: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Versi"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Status: beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Buka EdenText</strong></a> · <a href="https://edentext.app/about/">Tentang EdenText</a>
</p>

<p align="center">
  <b>Bahasa Indonesia</b> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="Buletin dua kolom yang sedang diedit di EdenText, dengan fitur-fiturnya ditandai">
</picture>

---

EdenText adalah pengolah kata gratis dan sumber terbuka yang berjalan di browser. Buka dan simpan file Word dan OpenDocument, lalu menulislah bersama secara real time melalui tautan terenkripsi ujung ke ujung. Tidak perlu akun, dan dokumen Anda tetap di komputer Anda kecuali Anda membagikannya. Cukup buka tautannya, atau instal EdenText sebagai aplikasi dan bekerja secara offline. Untuk sebagian besar bahasa, unduhan pertamanya sekitar 3 MB; kamus dan font dimuat saat dibutuhkan[^1]. Antarmukanya tersedia dalam bahasa Indonesia, Jerman, Inggris, Spanyol, Prancis, Italia, Belanda, Polandia, Portugis, Yunani, Rusia, Ukraina, Arab, Persia, Jepang, Korea, dan Tionghoa (sederhana dan tradisional).

> [!NOTE]
> EdenText masih dalam tahap **beta** dan terus dikembangkan. Pengujian dan pemeriksaan
> round-trip memastikan semuanya berfungsi; meski begitu, bug belum bisa sepenuhnya
> dihindari pada tahap ini, jadi simpanlah cadangan dokumen yang penting bagi Anda. Browser
> juga menyimpan tiga versi terakhir dokumen yang sedang dibuka, untuk berjaga-jaga jika
> dokumen itu suatu saat gagal dimuat.
>
> **Menemukan bug, atau dokumen yang tampilannya tidak sesuai?** Silakan
> [buat issue](https://github.com/stffnb/edentext/issues) — setiap laporan sangat membantu.
> Kami terutama menantikan dokumen yang ditampilkan EdenText secara berbeda dari Word,
> LibreOffice, atau WPS Office: lampirkan file-nya (atau salinan yang sudah dipangkas),
> dan dokumen itu akan menjadi kasus uji.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="Skripsi yang sedang diedit di EdenText: bab bernomor, rumus, dan header halaman">
</picture></a>

## Fitur

- **Tata letak halaman sungguhan** — halaman A4/Letter, margin, header & footer, catatan kaki,
  kolom, penomoran halaman dan baris, tanda air; untuk buku tersedia margin cermin dan bab
  yang dimulai di halaman kanan
- **Membuka dan menyimpan `.odt` dan `.docx`**, mengekspor PDF (juga PDF/A), teks biasa, Markdown, HTML, RTF, dan EPUB; juga membuka `.rtf`, `.txt`, `.md`, dan `.html`; templat (`.ott`/`.dotx`)
  dan galeri surat (DIN 5008); file yang dilindungi kata sandi dalam kedua format
- **Kompatibel dengan Word, LibreOffice, dan WPS Office** — tata letak dokumen tetap terjaga;
  pengujian round-trip dan tata letak otomatis memeriksanya terhadap LibreOffice
- **Gaya dan tipografi** — gaya paragraf, karakter, tabel, dan daftar yang dapat mewarisi gaya induknya,
  penomoran bab, huruf awal besar, dan fitur font OpenType
- **Tabel** dengan gaya tabel, pengurutan, dan rumus seperti di lembar kerja
- **Gambar dan tata letak halaman** — pangkas, putar, dan sesuaikan gambar, alirkan teks di sekelilingnya;
  bagian dengan kolom, margin, dan penomoran halamannya sendiri
- **Semua yang dibutuhkan skripsi dan tesis** — daftar isi, keterangan, referensi silang,
  kutipan & bibliografi, indeks alfabetis, bidang, rumus (LaTeX)
- **Formulir, pencetakan, dan aksesibilitas** — kotak centang, daftar tarik-turun, dan pemilih tanggal
  yang dipahami Word dan LibreOffice; pratinjau cetak dengan rentang halaman, ekspor PDF dengan penanda
  dan tautan, serta pemeriksaan aksesibilitas
- **Mengikuti cara kerja Anda** — Teks Otomatis dengan folder dan pencarian, Bilah Akses Cepat
  dan tab Favorit berisi perintah pilihan Anda, serta templat Anda sendiri;
  panel samping membuat teks dan templat selalu terlihat; satu berkas cadangan membawanya
  beserta pengaturan Anda ke komputer lain
- **Alat peninjauan** — lacak perubahan dan utas komentar dalam balon di margin,
  membandingkan dan menggabungkan dengan file lain,
  markup yang dapat dicetak, pemeriksaan ejaan (bahasa Indonesia, Jerman, Inggris, Spanyol, Prancis,
  Italia, Belanda, Polandia, Portugis, Yunani, Rusia, Ukraina, Arab, Persia, dan Korea), sinonim (semua bahasa
  tersebut kecuali Belanda, Yunani, Persia, dan Korea), pemeriksaan tata bahasa (bahasa Inggris)
- **Kolaborasi waktu nyata** — beberapa orang mengedit satu dokumen secara bersamaan melalui
  sebuah tautan: masing-masing melihat kursor yang lain, ada obrolan sesi, dan tautan hanya baca
  bagi yang cukup mengikuti saja. Terenkripsi end-to-end, sehingga server perantara tidak dapat
  membaca dokumennya. Langsung bisa dipakai di edentext.app; instalasi sendiri memerlukan server relay, lihat [Kolaborasi](#kolaborasi)
- **Asisten AI opsional** — dengan penyedia pilihan Anda sendiri atau model lokal;
  menjawab pertanyaan tentang dokumen dan mengeditnya sebagai perubahan terlacak. Dapat
  dimatikan; permintaan langsung dikirim ke penyedia, tanpa melalui server EdenText
- **Dikte** — bicaralah dan teksnya muncul di posisi kursor, melalui pengenalan ucapan browser
  atau server pengenalan ucapan Anda sendiri, mis. Whisper
- **Private by Design** — dokumen Anda tidak pernah keluar dari komputer, semua
  pemrosesan berjalan secara lokal; dapat bekerja offline sebagai aplikasi yang diinstal. Editor
  tidak mengirim apa pun, kecuali jika Anda mengaktifkan asisten AI, yang mengirim ke penyedia
  pilihan Anda. Sesi bersama mengirim dokumen dalam bentuk terenkripsi melalui relay kepada peserta lain di sesi tersebut. Dikte memakai pengenalan ucapan browser, yang mungkin mengirim audio ke layanan ucapannya. Saat menempel dari halaman web, gambarnya diunduh satu kali dari servernya dan disimpan di dalam dokumen.
  Dokumen disimpan otomatis di browser; di “Dokumen terbaru”, Anda dapat mengatur agar dokumen
  yang ditutup dihapus saat aplikasi dibuka berikutnya atau tidak disimpan sama sekali, dan jendela
  pribadi tidak meninggalkan jejak apa pun setelah ditutup
- **Semua browser terkini** — di Chrome dan Edge, perintah “Simpan” menyimpan langsung ke file
  yang dibuka, begitu pula di Brave setelah `brave://flags/#file-system-access-api`
  diaktifkan; jika tidak, setiap penyimpanan menjadi unduhan, jadi aktifkan “Selalu tanyakan
  lokasi penyimpanan file” di pengaturan browser untuk memilih lokasinya

Hal-hal yang membuat EdenText tidak bisa sama persis dengan Word atau LibreOffice karena
keterbatasan browser dijelaskan di [Known limitations](../../CHANGELOG.md#known-limitations) (dalam bahasa Inggris).

## Galeri

Dokumen di balik gambar-gambar ini tersedia di [`docs/showcase/`](../showcase/) dalam format `.odt`
dan `.docx`, siap dibuka di EdenText, LibreOffice, atau Word. Dokumen-dokumen itu dibuat oleh
`scripts/showcase/run.mjs`; foto-fotonya milik NASA dan bukunya karya Lewis Carroll,
keduanya berstatus domain publik.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Perubahan terlacak dan komentar" width="100%"></a><br><b>Peninjauan</b> — perubahan terlacak, utas komentar di margin, tanda air draf</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Buku pada halaman berhadapan" width="100%"></a><br><b>Buku</b> — A5 dengan margin cermin. Setiap bab dimulai di halaman kanan, header menampilkan judul buku di halaman kiri dan judul bab di halaman kanan, dan penomoran halaman dimulai dari bab pertama</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Buletin dua kolom" width="100%"></a><br><b>Buletin</b> — kolom, gambar dengan keterangan, kotak samping</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tabel dengan rumus" width="100%"></a><br><b>Tabel</b> — gaya tabel dan rumus seperti di lembar kerja</td>
</tr>
</table>

## Kolaborasi

**File → Kolaborasi…** memulai sesi untuk dokumen yang sedang dibuka dan memberi Anda dua
tautan: satu untuk mengedit dan satu hanya baca. Siapa pun yang membuka tautan akan menerima
dokumen di browser-nya dan melihat setiap perubahan saat itu juga. Tidak perlu akun atau
instalasi apa pun.

- Anda melihat posisi peserta lain (kursor dan pilihan, beserta namanya), dapat melompat ke
  seseorang atau mengikutinya, menyebut orang di komentar, dan menulis di obrolan sesi.
- “Batalkan” hanya membatalkan suntingan Anda sendiri; komentar dan perubahan terlacak
  mencantumkan nama penulisnya.
- Sesi bertahan selama masih ada yang membukanya, dengan maksimal enam orang kecuali
  pengelola server menetapkan batas lain. Hanya orang yang memulai sesi yang menyimpan
  dokumen; peserta lain dapat menyimpan salinan saat keluar.
- Semua peserta sesi sebaiknya memakai versi EdenText yang sama.

**Enkripsi.** Kuncinya adalah bagian tautan setelah `#`, yang tidak pernah dikirim browser ke
server. Setiap browser mengenkripsi apa yang dikirimnya (AES-GCM), sehingga relay meneruskan
data yang tidak dapat dibacanya dan tidak menyimpan apa pun. Namun relay tetap melihat alamat
jaringan, waktu, ukuran pesan, dan jumlah orang dalam sebuah sesi. Siapa pun yang memegang
tautan edit dapat mengubah dokumen, jadi bagikan tautan itu sama hati-hatinya dengan
dokumennya sendiri.

**Tempat fitur ini tersedia.** Sesi memerlukan relay, server kecil di [`relay/`](../../relay)
yang diterbitkan bersama setiap rilis sebagai `ghcr.io/stffnb/edentext-relay`. Perintah
“Kolaborasi” hanya muncul jika aplikasi menemukan relay:

- **Kubernetes:** [Helm chart](../../charts/edentext) menjalankan relay secara default.
- **Docker:** jalankan image relay di samping image aplikasi dan setel
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` pada container aplikasi; container itu lalu meneruskan
  `/relay` sendiri. Contoh compose ada di [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (dalam bahasa Inggris).
- **Server sendiri:** jalankan image relay (port 4390) dan atur server web di depannya agar
  meneruskan `/relay` pada host aplikasi ke relay tersebut sebagai WebSocket. Image container
  aplikasi mencari relay di sana; build sendiri melakukan hal yang sama dengan
  `VITE_COLLAB_RELAY=same-origin npm run build`, sedangkan
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` menunjuk relay di host lain. Batasan relay
  diatur lewat variabel lingkungan yang tercantum di [`relay/CLAUDE.md`](../../relay/CLAUDE.md)
  (dalam bahasa Inggris).
- **Pengembangan:** `npm run relay` di samping `npm run dev`.

Image container aplikasi tanpa `EDENTEXT_RELAY_UPSTREAM` atau proxy sendiri dan arsip rilis tidak
menyediakan sesi. Di [edentext.app](https://edentext.app) sesi langsung berfungsi, melalui relay di
`relay.edentext.app` yang dijalankan oleh pengelola proyek di server di Jerman (netcup). Relay ini sama persis dengan yang ada di [`relay/`](../../relay),
jadi hanya meneruskan data terenkripsi dan tidak menyimpan apa pun darinya.

## Aplikasi desktop

Setiap rilis juga menyertakan penginstal desktop tanpa tanda tangan digital yang dibuat dengan Electron:

- **macOS** — `EdenText-<version>-arm64.dmg` (Apple silicon) atau `EdenText-<version>.dmg` (Intel).
  Seret aplikasinya ke folder “Aplikasi”. Karena tidak ditandatangani, buka pertama kali melalui
  klik kanan → “Buka”, atau jalankan `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows** — `EdenText-Setup-<version>.exe`. SmartScreen akan memperingatkan tentang penerbit
  yang tidak dikenal: “Info selengkapnya” → “Tetap jalankan”.
- **Linux** — `EdenText-<version>.AppImage` (`chmod +x`, lalu jalankan) atau paket `.deb`
  (`sudo apt install ./edentext_*.deb`).

Aplikasi desktop membuka dokumen dari pengelola file dan menyimpan perubahan langsung ke
file yang sama, menulis PDF langsung tanpa dialog cetak, dan memberi tahu Anda saat dimulai
jika versi yang lebih baru sudah tersedia.

## Pengembangan

```bash
npm install
npm run dev      # server pengembangan dengan hot reload
npm run relay    # relay kolaborasi untuk sesi bersama di server pengembangan
npm test         # rangkaian pengujian
npm run build    # build produksi → dist/
cd desktop && npm install && npm start   # aplikasi desktop di atas build yang sama
```

Dibuat dengan Svelte 5, TypeScript, Vite, dan TipTap 3 (ProseMirror).

## Hosting mandiri

EdenText tidak memerlukan backend dan tidak menyimpan apa pun di server; dokumen tetap berada
di browser. Image container diterbitkan untuk setiap rilis (amd64 dan arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Sebagai alternatif, setiap rilis menyertakan `edentext-<tag>.zip` berisi aplikasi yang sudah
di-build, dan `npm run build` menghasilkan file yang sama di `dist/`. Folder ini dapat
di-host oleh server web apa pun. Image container juga dapat di-build secara lokal dengan
`docker build -t edentext .`.
Helm chart untuk Kubernetes yang dikelola komunitas tersedia di [`charts/edentext`](../../charts/edentext).
Cara menyiapkan asisten AI, dikte, dan templat dokumen untuk semua pengguna dijelaskan di [`docs/self-hosting.md`](../self-hosting.md) (dalam bahasa Inggris).

Untuk memperbarui, salin file baru hingga menimpa file lama, alih-alih mengosongkan foldernya
terlebih dahulu. Tab yang dibuka sebelum pembaruan tetap memuat file dari versinya sendiri hingga
dimuat ulang. Server sebaiknya menjawab permintaan untuk file yang tidak ada dengan 404,
bukan dengan `index.html`, agar tab-tab tersebut dapat meminta untuk dimuat ulang.

Kami menyarankan agar EdenText disajikan melalui HTTPS. Editor ini juga berfungsi melalui HTTP
biasa, tetapi browser kemudian menonaktifkan beberapa fitur: penggunaan offline, instalasi
sebagai aplikasi, penyimpanan langsung ke file yang dibuka (file akan diunduh sebagai gantinya),
dan tombol salin. Di localhost semuanya berfungsi seperti melalui HTTPS.

Versi yang di-host di GitHub Pages tersedia gratis untuk semua orang di
[edentext.app](https://edentext.app) (versi ini menghitung kunjungan secara anonim dengan
GoatCounter, yang di-host di UE, tanpa cookie dan tanpa menyimpan alamat IP; aplikasi desktop,
image container, unduhan rilis, dan hasil build sendiri tidak berisi penghitung).

## Penyematan

Aplikasi web lain dapat menampilkan EdenText dalam iframe, sementara dokumennya tetap dikelola
oleh aplikasi tersebut.
Dengan `?embed=1`, editor tidak menampilkan pengelolaan file-nya sendiri. Skrip bantu `embed.js`,
yang disajikan oleh setiap instans, memuat file ke dalamnya dan mengambilnya kembali sebagai ODT,
DOCX, atau PDF; lihat [docs/architecture/embed.md](../../docs/architecture/embed.md).
Aplikasi host juga dapat mengatur bahasa, tema, dan warna aksen, serta mematikan asisten AI.
Dalam mode sematan, editor
menampilkan logo EdenText dan keterangan “Powered by EdenText”, yang wajib dipertahankan menurut
ketentuan AGPL ([NOTICE.md](../../NOTICE.md)); hanya
[lisensi komersial](../../LICENSE.commercial.md) yang mengizinkan keduanya dihilangkan.

Untuk menjalankan editor dari server Anda sendiri, instal kedua paket npm. `@edentext/app`
berisi editor yang sudah di-build dan menyalinnya ke file statis Anda, dengan plugin Vite sebagai
alternatif; `@edentext/embed` adalah skrip bantunya, beserta elemen `<eden-text>` dan
komponen React.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Arsitektur

```mermaid
flowchart TD
  Browser[Browser: aplikasi lokal yang bisa offline] --> App[Kerangka aplikasi dan UI Svelte]
  App --> Editor[Editor TipTap / ProseMirror]
  Editor <--> Document[Dokumen terstruktur dan ekstensi editor]
  Document --> Layout[Gaya, tata letak halaman, paginasi, dan bingkai]
  Document <--> Storage[localStorage: dokumen, pengaturan, dan salinan pemulihan]
  Document <--> Interchange[Impor/ekspor ODT dan DOCX]
  Interchange --> Files[API file browser, unduhan, dan templat]
  Editor --> Tools[Pemeriksaan ejaan, tata bahasa, rumus, dan alat peninjauan]
  Editor <--> Session[Sesi bersama: Yjs, dienkripsi di browser]
  Session <-.-> Relay[Server relay: relay/ atau relay.edentext.app]
  Layout --> Render[Halaman yang dapat diedit di browser]
```

EdenText berjalan sepenuhnya di browser: `App.svelte` menyusun antarmuka di sekitar
model dokumen TipTap beserta ekstensi editornya. Gaya dan tata letak mengubah model itu
menjadi halaman yang dapat diedit; lapisan penyimpanan menjaga status lokal dan salinan
pemulihan. Impor dan ekspor menerjemahkan model yang sama ke ODT dan DOCX, sementara API file
browser menyimpan atau mengunduh file hasilnya. Lihat [panduan arsitektur](../architecture/)
(dalam bahasa Inggris) untuk invarian format dan tata letak.

Sesi bersama mengirim perubahannya dalam bentuk terenkripsi melalui relay, satu-satunya bagian di server, yang hanya meneruskannya dan tidak menyimpan apa pun.

## Berkontribusi

Kontribusi sangat kami sambut — lihat [CONTRIBUTING.md](../../CONTRIBUTING.md) (dalam bahasa
Inggris). Untuk melakukan merge, diperlukan [CLA](../../CLA.md) yang sudah ditandatangani; hal ini
diperiksa secara otomatis pada setiap pull request.

### Kontributor

Terima kasih kepada semua yang telah membantu — dengan ide, laporan bug, pengujian, dan masukan.

<p>
<a href="https://github.com/stffnb"><img src="https://github.com/stffnb.png?size=96" width="48" alt="@stffnb"/></a>
<a href="https://github.com/Camthalion77"><img src="https://github.com/Camthalion77.png?size=96" width="48" alt="@Camthalion77"/></a>
<a href="https://github.com/ehrensperger-niklas"><img src="https://github.com/ehrensperger-niklas.png?size=96" width="48" alt="@ehrensperger-niklas"/></a>
<a href="https://github.com/farragoo"><img src="https://github.com/farragoo.png?size=96" width="48" alt="@farragoo"/></a>
<a href="https://github.com/blairhoddinott"><img src="https://github.com/blairhoddinott.png?size=96" width="48" alt="@blairhoddinott"/></a>
<a href="https://github.com/Deleh"><img src="https://github.com/Deleh.png?size=96" width="48" alt="@Deleh"/></a>
<a href="https://github.com/lukasmwerner"><img src="https://github.com/lukasmwerner.png?size=96" width="48" alt="@lukasmwerner"/></a>
<a href="https://github.com/JinJieBeWater"><img src="https://github.com/JinJieBeWater.png?size=96" width="48" alt="@JinJieBeWater"/></a>
<a href="https://github.com/sbvelinga"><img src="https://github.com/sbvelinga.png?size=96" width="48" alt="@sbvelinga"/></a>
<a href="https://github.com/heiwing"><img src="https://github.com/heiwing.png?size=96" width="48" alt="@heiwing"/></a>
<a href="https://github.com/theserialhobbyist"><img src="https://github.com/theserialhobbyist.png?size=96" width="48" alt="@theserialhobbyist"/></a>
<a href="https://github.com/x9t9"><img src="https://github.com/x9t9.png?size=96" width="48" alt="@x9t9"/></a>
<a href="https://github.com/rkeemink"><img src="https://github.com/rkeemink.png?size=96" width="48" alt="@rkeemink"/></a>
<a href="https://github.com/arthrod"><img src="https://github.com/arthrod.png?size=96" width="48" alt="@arthrod"/></a>
<a href="https://github.com/aparnakiranadvocates-ui"><img src="https://github.com/aparnakiranadvocates-ui.png?size=96" width="48" alt="@aparnakiranadvocates-ui"/></a>
</p>

Terima kasih juga kepada Patrick R.

## Lisensi

Copyright © 2026 Steffen Becker · Dibuat di Jerman

[AGPL-3.0](../../LICENSE), dengan ketentuan tambahan berdasarkan bagian 7 tentang atribusi pembuat dan versi yang diubah
([NOTICE.md](../../NOTICE.md)). [Lisensi komersial](../../LICENSE.commercial.md) tersedia
untuk kebutuhan yang tidak cocok dengan AGPL; [halaman lisensi](https://edentext.app/license) menjelaskan kapan Anda memerlukannya. Font dan data bahasa yang disertakan tetap
memakai lisensinya masing-masing — lihat [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
Skrip bantu sematan dan perkakas npm berada di bawah Lisensi MIT, sehingga halaman host dapat
memakainya apa pun lisensinya sendiri ([NOTICE.md](../../NOTICE.md)).

*EdenText adalah proyek independen dan tidak berafiliasi dengan Microsoft maupun The
Document Foundation. `.docx` dan `.odt` didukung demi interoperabilitas.*

*Ini adalah terjemahan dari [README](../../README.md) berbahasa Inggris; jika ada perbedaan, versi bahasa Inggris yang berlaku.*

[^1]: Ukuran transfer terkompresi: ~1,8 MB kode aplikasi, sisanya pemeriksa ejaan dengan
    kamus untuk bahasa browser serta font yang ditampilkan di halaman; kamus bahasa Yunani dan
    Ukraina menambah ~2,5 MB dan ~1,5 MB. Semua yang lain diunduh saat dibutuhkan, lalu disimpan
    untuk penggunaan offline; seluruh font, kamus, dan tesaurus totalnya ~24 MB, atau ~32 MB
    dengan pemeriksaan tata bahasa Inggris.
