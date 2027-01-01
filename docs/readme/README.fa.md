<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center" dir="rtl">
  <strong>واژه‌پردازی کامل، درست در مرورگر</strong><br>
  رایگان · متن‌باز · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="مجوز: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="نسخه"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="وضعیت: بتا">
</p>

<p align="center" dir="rtl">
  <a href="https://edentext.app"><strong>◀ باز کردن EdenText</strong></a> · <a href="https://edentext.app/about/">دربارهٔ EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <b>فارسی</b> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="EdenText در حال ویرایش یک خبرنامهٔ دوستونی، با نشانه‌هایی روی ویژگی‌هایش">
</picture>

---

<div dir="rtl">

EdenText واژه‌پردازی رایگان و متن‌باز است که در مرورگر اجرا می‌شود. فایل‌های Word و OpenDocument را باز و ذخیره کنید و از راه پیوندی با رمزنگاری سرتاسری، هم‌زمان با دیگران بنویسید. به حساب کاربری نیازی نیست و سندهایتان روی رایانهٔ خودتان می‌مانند، مگر اینکه آن‌ها را به اشتراک بگذارید. کافی است پیوند را باز کنید، یا آن را به‌صورت برنامه نصب کنید و بدون اینترنت کار کنید. برای بیشتر زبان‌ها، بارگیری اول حدود 3 مگابایت است و واژه‌نامه‌ها و قلم‌ها هر وقت لازم شوند بار می‌شوند[^1]. رابط کاربری به زبان‌های اندونزیایی، آلمانی، انگلیسی، اسپانیایی، فرانسوی، ایتالیایی، هلندی، لهستانی، پرتغالی، یونانی، روسی، اوکراینی، عربی، فارسی، ژاپنی، کره‌ای و چینی (ساده و سنتی) در دسترس است.

> [!NOTE]
> EdenText هنوز در مرحلهٔ **بتا** است و فعالانه توسعه می‌یابد. آزمون‌ها و بررسی‌های
> رفت‌وبرگشت (round-trip) درستی کار آن را می‌سنجند؛ با این حال در این مرحله نمی‌توان خطا را
> کاملاً منتفی دانست، پس از سندهای مهم‌تان نسخهٔ پشتیبان نگه دارید. مرورگر هم سه نسخهٔ آخر
> سندِ باز را نگه می‌دارد تا اگر روزی بار نشد، دستتان خالی نماند.
>
> **به خطایی برخوردید، یا سندی درست نمایش داده نمی‌شود؟** لطفاً
> [یک issue باز کنید](https://github.com/stffnb/edentext/issues)؛ هر گزارشی کمک می‌کند.
> به‌ویژه از سندهایی استقبال می‌کنیم که EdenText آن‌ها را متفاوت از Word، LibreOffice یا WPS Office نشان می‌دهد:
> پرونده (یا نسخهٔ کوچک‌شده‌ای از آن) را پیوست کنید تا به یک نمونهٔ آزمون تبدیل شود.

</div>

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="EdenText در حال ویرایش یک پایان‌نامه: فصل‌های شماره‌دار، فرمول‌ها و سرصفحه">
</picture></a>

<div dir="rtl">

## ویژگی‌ها

- **صفحه‌آرایی واقعی** — صفحه‌های A4 و Letter، حاشیه‌ها، سرصفحه و پاصفحه، پاورقی، ستون‌ها،
  شماره‌گذاری صفحه و سطر، ته‌نقش؛ و برای کتاب، حاشیه‌های آینه‌ای و فصل‌هایی که از صفحهٔ
  سمت راست شروع می‌شوند
- **باز کردن و ذخیرهٔ <span dir="ltr">`.odt`</span> و <span dir="ltr">`.docx`</span>**، برون‌بری PDF (و PDF/A)، متن ساده، Markdown، HTML، RTF و EPUB؛ باز کردن <span dir="ltr">`.rtf`</span>، <span dir="ltr">`.txt`</span>، <span dir="ltr">`.md`</span> و <span dir="ltr">`.html`</span>؛ الگوها (<span dir="ltr">`.ott`/`.dotx`</span>)
  و مجموعه‌ای از الگوهای نامه (DIN 5008)؛ پرونده‌های دارای گذرواژه در هر دو قالب
- **سازگار با Word، LibreOffice و WPS Office** — صفحه‌آرایی سندها حفظ می‌شود؛ آزمون‌های
  خودکار رفت‌وبرگشت و صفحه‌آرایی این را در مقایسه با LibreOffice می‌سنجند
- **سبک‌ها و حروف‌نگاری** — سبک‌های پاراگراف، نویسه، جدول و فهرست با وراثت، شماره‌گذاری فصل‌ها،
  حرف آغازین بزرگ و ویژگی‌های قلم OpenType
- **جدول‌ها** با سبک، مرتب‌سازی و فرمول‌هایی مثل صفحه‌گسترده
- **تصویرها و صفحه‌آرایی** — برش، چرخش و تنظیم تصویرها، پیچش متن دور آن‌ها؛ بخش‌هایی با ستون‌ها،
  حاشیه‌ها و شماره‌گذاری صفحهٔ خودشان
- **هر آنچه یک پایان‌نامه لازم دارد** — فهرست مطالب، شرح، ارجاع متقابل، استناد و کتاب‌نامه،
  نمایهٔ الفبایی، فیلد، فرمول (LaTeX)
- **فرم، چاپ و دسترس‌پذیری** — کادر انتخاب، فهرست بازشو و انتخابگر تاریخ که Word و LibreOffice هم آن‌ها را
  می‌شناسند؛ پیش‌نمایش چاپ با انتخاب بازهٔ صفحه‌ها، برون‌بری PDF با نشانک و پیوند، بررسی دسترس‌پذیری
- **هماهنگ با شیوهٔ کار شما** — متن خودکار با پوشه‌بندی و جستجو، نوار دسترسی سریع و زبانهٔ «موارد دلخواه»
  با فرمان‌هایی که خودتان برمی‌گزینید، و الگوهای خودتان؛
  یک پنل کناری متن‌ها و الگوها را در دسترس نگه می‌دارد؛ یک پروندهٔ پشتیبان آن‌ها را
  همراه با تنظیماتتان به رایانه‌ای دیگر می‌برد
- **ابزارهای بازبینی** — ردیابی تغییرات و نظرهای رشته‌ای در بادکنک‌های کنار صفحه،
  مقایسه و ادغام با پرونده‌ای دیگر، چاپ نشانه‌گذاری‌ها، غلط‌یابی املایی (اندونزیایی، آلمانی،
  انگلیسی، اسپانیایی، فرانسوی، ایتالیایی، هلندی، لهستانی، پرتغالی، یونانی، روسی، اوکراینی،
  عربی، فارسی و کره‌ای)، مترادف‌ها (برای همهٔ این زبان‌ها جز هلندی، یونانی، فارسی و کره‌ای) و
  بررسی دستور زبان (انگلیسی)
- **همکاری هم‌زمان** — چند نفر از راه یک پیوند هم‌زمان روی یک سند کار می‌کنند: مکان‌نمای
  یکدیگر را می‌بینند، گفتگوی جلسه دارند و برای کسانی که فقط باید دنبال کنند، پیوند فقط‌خواندنی هم
  هست. ارتباط رمزگذاری سرتاسری دارد، پس سرور میانی نمی‌تواند سند را بخواند. روی edentext.app
  آمادهٔ استفاده است؛ نسخه‌ای که خودتان میزبانی می‌کنید به یک رله نیاز دارد، بخش [همکاری](#همکاری) را ببینید
- **دستیار هوش مصنوعی اختیاری** — با ارائه‌دهندهٔ خودتان یا یک مدل محلی؛ به پرسش‌ها
  دربارهٔ سند پاسخ می‌دهد و آن را به‌صورت تغییرات ثبت‌شده ویرایش می‌کند. می‌توان آن را خاموش
  کرد؛ درخواست‌ها مستقیم به ارائه‌دهنده می‌روند، بی‌آنکه از سروری از EdenText بگذرند
- **دیکته** — حرف بزنید تا متن در محل مکان‌نما ظاهر شود، با تشخیص گفتار مرورگر یا سرور
  تشخیص گفتار خودتان، مثلاً Whisper
- **حریم خصوصی از پایه (Private by Design)** — سندهایتان هرگز از رایانه‌تان بیرون نمی‌روند و
  همهٔ پردازش‌ها محلی انجام می‌شود؛ به‌صورت برنامهٔ نصب‌شده، بدون اینترنت هم کار می‌کند. ویرایشگر چیزی نمی‌فرستد،
  مگر اینکه دستیار هوش مصنوعی را روشن کنید که به ارائه‌دهندهٔ انتخابی شما می‌فرستد. در جلسهٔ مشترک، سند به‌صورت رمزگذاری‌شده از راه رله به دیگر حاضران جلسه می‌رسد. دیکته از تشخیص گفتار مرورگر استفاده می‌کند که ممکن است صدا را به سرویس گفتار خودش بفرستد. هنگام چسباندن از یک صفحهٔ وب، تصویرهای آن یک بار از سایت‌هایشان گرفته می‌شوند تا در سند ذخیره شوند.
  سندها خودکار در مرورگر ذخیره می‌شوند؛ «سندهای اخیر» را می‌توان طوری تنظیم کرد که سندهای
  بسته‌شده را در اجرای بعدی حذف کند یا اصلاً نگه ندارد، و پنجرهٔ خصوصی پس از بسته شدن
  هیچ ردی به جا نمی‌گذارد
- **هر مرورگر به‌روزی** — در Chrome و Edge، «ذخیره» در همان پرونده‌ای می‌نویسد که باز کرده‌اید،
  و Brave هم پس از فعال کردن `brave://flags/#file-system-access-api` همین کار را می‌کند؛
  در غیر این صورت هر ذخیره یک بارگیری است، پس در تنظیمات مرورگر گزینهٔ «پرسیدن محل ذخیرهٔ
  هر فایل پیش از بارگیری» را روشن کنید تا خودتان جای ذخیره را انتخاب کنید

مواردی که مرورگر نمی‌گذارد EdenText دقیقاً مثل Word یا LibreOffice رفتار کند، در
[Known limitations](../../CHANGELOG.md#known-limitations) (به انگلیسی) شرح داده شده‌اند.

## گالری

سندهای پشت این تصویرها به‌صورت <span dir="ltr">`.odt`</span> و <span dir="ltr">`.docx`</span> در [<span dir="ltr">`docs/showcase/`</span>](../showcase/) هستند
و می‌توانید آن‌ها را در EdenText، LibreOffice یا Word باز کنید. آن‌ها را
`scripts/showcase/run.mjs` می‌سازد؛ عکس‌ها از NASA و کتاب از لوئیس کارول است
و هر دو در مالکیت عمومی‌اند.

</div>

<table dir="rtl">
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="تغییرات ثبت‌شده و نظرها" width="100%"></a><br><b>بازبینی</b> — تغییرات ثبت‌شده، نظرهای رشته‌ای در حاشیه، ته‌نقش «پیش‌نویس»</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="کتابی در دو صفحهٔ روبه‌رو" width="100%"></a><br><b>کتاب</b> — قطع A5 با حاشیه‌های آینه‌ای. هر فصل از صفحهٔ سمت راست شروع می‌شود، سرصفحه در صفحه‌های چپ عنوان کتاب و در صفحه‌های راست عنوان فصل را نشان می‌دهد، و شماره‌گذاری صفحه از فصل اول آغاز می‌شود</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="خبرنامه‌ای در دو ستون" width="100%"></a><br><b>خبرنامه</b> — ستون‌ها، تصویرهای دارای شرح، کادر کناری</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="جدول‌های دارای فرمول" width="100%"></a><br><b>جدول‌ها</b> — سبک‌های جدول و فرمول‌هایی مثل صفحه‌گسترده</td>
</tr>
</table>

<div dir="rtl">

## همکاری

فرمان **پرونده ← همکاری…** برای سند باز یک جلسه شروع می‌کند و دو پیوند به شما می‌دهد: یکی
برای ویرایش و یکی فقط برای خواندن. هر کس پیوندی را باز کند، سند را در مرورگر خودش می‌بیند و
هر تغییر را همان لحظه دنبال می‌کند. کسی به حساب کاربری یا نصب چیزی نیاز ندارد.

- می‌بینید دیگران کجا هستند (مکان‌نما و انتخابشان، همراه با نام)، می‌توانید به محل کسی بروید یا
  دنبالش کنید، در نظرها از دیگران نام ببرید و در گفتگوی جلسه بنویسید.
- واگرد فقط ویرایش‌های خودتان را برمی‌گرداند؛ نظرها و تغییرات ثبت‌شده نام نویسندهٔ خود را دارند.
- جلسه تا وقتی کسی آن را باز نگه داشته باشد برقرار است و حداکثر شش نفر را می‌پذیرد، مگر اینکه
  گردانندهٔ سرور حد دیگری تعیین کند. فقط کسی که جلسه را شروع کرده سند را ذخیره می‌کند؛ بقیه
  می‌توانند هنگام خروج نسخه‌ای از آن نگه دارند.
- همهٔ حاضران یک جلسه باید از نسخهٔ یکسانی از EdenText استفاده کنند.

**رمزگذاری.** کلید، بخشی از پیوند پس از <span dir="ltr">`#`</span> است که مرورگر هرگز آن را به
سرور نمی‌فرستد. هر مرورگر آنچه را می‌فرستد رمزگذاری می‌کند (AES-GCM)، پس رله داده‌هایی را
جابه‌جا می‌کند که نمی‌تواند بخواند و چیزی از آن‌ها را ذخیره نمی‌کند. البته نشانی‌های شبکه،
زمان‌ها، اندازهٔ پیام‌ها و تعداد افراد هر جلسه را می‌بیند. هر کس پیوند ویرایش را داشته باشد
می‌تواند سند را تغییر دهد، پس آن را با همان احتیاطی به دیگران بدهید که خود سند را.

**کجا کار می‌کند.** جلسه‌ها به یک رله نیاز دارند: سرور کوچکی در
<span dir="ltr">[`relay/`](../../relay)</span> که با هر انتشار به نام `ghcr.io/stffnb/edentext-relay`
منتشر می‌شود. فرمان «همکاری» فقط جایی دیده می‌شود که برنامه رله‌ای پیدا کند:

- **Kubernetes:** [چارت Helm](../../charts/edentext) به‌طور پیش‌فرض رله را اجرا می‌کند.
- **Docker:** ایمیج رله را کنار ایمیج برنامه اجرا کنید و در کانتینر برنامه
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` را تنظیم کنید؛ آن‌گاه کانتینر برنامه مسیر
  <span dir="ltr">`/relay`</span> را به رله می‌سپارد. نمونهٔ compose در [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (به انگلیسی) آمده است.
- **سرور خودتان:** ایمیج رله را (درگاه 4390) اجرا کنید و وب‌سروری را که جلوی آن است طوری
  تنظیم کنید که مسیر <span dir="ltr">`/relay`</span> روی میزبان برنامه را به‌صورت WebSocket به رله
  بدهد. ایمیج برنامه رله را همان‌جا جستجو می‌کند؛ نسخه‌ای که خودتان بسازید هم با
  `VITE_COLLAB_RELAY=same-origin npm run build` همین کار را می‌کند، و
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` رله‌ای روی میزبانی دیگر را مشخص
  می‌کند. محدودیت‌های رله متغیرهای محیطی‌اند که در
  [`relay/CLAUDE.md`](../../relay/CLAUDE.md) (به انگلیسی) فهرست شده‌اند.
- **توسعه:** `npm run relay` را کنار `npm run dev` اجرا کنید.

ایمیج برنامه بدون `EDENTEXT_RELAY_UPSTREAM` یا پراکسی خودتان، و همچنین بستهٔ انتشار، امکان
جلسه ندارند. در [edentext.app](https://edentext.app) جلسه‌ها بی‌درنگ کار می‌کنند، از راه رلهٔ
`relay.edentext.app` که نگه‌دارندهٔ پروژه آن را روی سروری در آلمان (netcup) اجرا می‌کند. این
همان رلهٔ [`relay/`](../../relay) بدون هیچ تغییری است، پس فقط دادهٔ رمزگذاری‌شده را جابه‌جا
می‌کند و چیزی از آن نگه نمی‌دارد.

## برنامهٔ رومیزی

هر انتشار، نصب‌کننده‌های رومیزیِ امضانشده‌ای هم دارد که با Electron ساخته شده‌اند:

- **macOS** — `EdenText-<version>-arm64.dmg` (برای Apple silicon) یا `EdenText-<version>.dmg` (برای Intel).
  برنامه را به پوشهٔ Applications بکشید. چون امضا نشده است، بار اول آن را با راست‌کلیک ←
  Open باز کنید، یا `xattr -d com.apple.quarantine /Applications/EdenText.app` را اجرا کنید.
- **Windows** — `EdenText-Setup-<version>.exe`. SmartScreen دربارهٔ ناشر ناشناخته هشدار
  می‌دهد: More info ← Run anyway.
- **Linux** — `EdenText-<version>.AppImage` (با `chmod +x` اجرایی‌اش کنید، بعد اجرا کنید) یا بستهٔ <span dir="ltr">`.deb`</span>
  (`sudo apt install ./edentext_*.deb`).

برنامهٔ رومیزی سندها را از مدیر پرونده باز می‌کند و تغییرات را مستقیم در همان پرونده ذخیره
می‌کند، PDF را بدون پنجرهٔ چاپ مستقیم می‌نویسد و هنگام اجرا، اگر نسخهٔ تازه‌تری آمده باشد،
خبرتان می‌کند.

## توسعه

</div>

```bash
npm install
npm run dev      # dev server with hot-reload
npm run relay    # collaboration relay for shared sessions on the dev server
npm test         # test suite
npm run build    # production build → dist/
cd desktop && npm install && npm start   # desktop app on the same build
```

<div dir="rtl">

ساخته‌شده با Svelte 5، TypeScript، Vite و TipTap 3 (ProseMirror).

## میزبانی شخصی

EdenText به سرور پشتیبان (backend) نیازی ندارد و چیزی روی سرور ذخیره نمی‌کند؛ سندها در
مرورگر می‌مانند. برای هر انتشار یک ایمیج کانتینر (amd64 و arm64) منتشر می‌شود:

</div>

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

<div dir="rtl">

راه دیگر این است که از پروندهٔ `edentext-<tag>.zip` استفاده کنید که برنامهٔ ساخته‌شده را دارد و
همراه هر انتشار است؛ `npm run build` هم همین پرونده‌ها را در <span dir="ltr">`dist/`</span> می‌سازد. هر
وب‌سروری می‌تواند این پوشه را میزبانی کند. ایمیج کانتینر را می‌توان با
<span dir="ltr">`docker build -t edentext .`</span> به‌صورت محلی هم ساخت. یک چارت Helm برای Kubernetes که
جامعهٔ کاربران نگهداری‌اش می‌کند، در [`charts/edentext`](../../charts/edentext) است. راه‌اندازی دستیار
هوش مصنوعی، دیکته و الگوهای سند برای همهٔ کاربران در [`docs/self-hosting.md`](../self-hosting.md) (به انگلیسی) توضیح داده شده است.

برای به‌روزرسانی، پرونده‌های تازه را روی پرونده‌های قدیمی کپی کنید، نه اینکه اول پوشه را خالی
کنید. زبانه‌هایی که پیش از به‌روزرسانی باز شده‌اند، تا دوباره بارگذاری نشوند، پرونده‌های نسخهٔ
خودشان را بار می‌کنند. سرور باید به درخواست پرونده‌های ناموجود با 404 پاسخ دهد، نه با
`index.html`، تا این زبانه‌ها بتوانند بارگذاری دوباره را درخواست کنند.

توصیه می‌کنیم EdenText را از راه HTTPS ارائه کنید. ویرایشگر روی HTTP ساده هم کار می‌کند، اما
مرورگرها در این حالت چند قابلیت را خاموش می‌کنند: کار بدون اینترنت، نصب به‌صورت برنامه،
ذخیرهٔ مستقیم در پروندهٔ بازشده (به‌جایش بارگیری می‌شود) و دکمه‌های کپی. روی localhost
همه‌چیز همان‌طور کار می‌کند که روی HTTPS.

نسخه‌ای که روی GitHub Pages میزبانی می‌شود، به‌رایگان در
[edentext.app](https://edentext.app) در دسترس همه است (بازدیدها را به‌صورت ناشناس با GoatCounter
می‌شمارد که در اتحادیهٔ اروپا میزبانی می‌شود، بدون کوکی و بدون ذخیرهٔ نشانی IP؛ برنامهٔ رومیزی،
ایمیج کانتینر، بستهٔ انتشار و نسخه‌هایی که خودتان می‌سازید هیچ شمارنده‌ای ندارند).

## جاسازی

یک برنامهٔ وب دیگر می‌تواند EdenText را در یک iframe نشان دهد و سند را نزد خودش نگه دارد.
با <span dir="ltr">`?embed=1`</span> ویرایشگر مدیریت پروندهٔ خودش را کنار می‌گذارد. ابزار کمکی `embed.js`
که هر نمونهٔ EdenText آن را ارائه می‌کند، پرونده‌ها را در ویرایشگر بار می‌کند و آن‌ها را به‌صورت
ODT، DOCX یا PDF پس می‌گیرد؛ [docs/architecture/embed.md](../../docs/architecture/embed.md) (به انگلیسی) را ببینید.
میزبان می‌تواند زبان، پوسته و رنگ تأکیدی را هم تعیین کند و دستیار هوش مصنوعی را خاموش کند.
در حالت جاسازی، ویرایشگر
لوگوی EdenText و عبارت «Powered by EdenText» را نشان می‌دهد که طبق شرایط AGPL باید بمانند
([NOTICE.md](../../NOTICE.md)) و فقط
[مجوز تجاری](../../LICENSE.commercial.md) اجازهٔ حذف آن‌ها را می‌دهد.

برای اجرای ویرایشگر از سرور خودتان، دو بستهٔ npm را نصب کنید. <span dir="ltr">`@edentext/app`</span>
ویرایشگر ساخته‌شده را در خود دارد و آن را در پرونده‌های ایستای شما کپی می‌کند، یا به‌جای آن
می‌توانید از افزونهٔ Vite آن استفاده کنید؛ <span dir="ltr">`@edentext/embed`</span> همان ابزار کمکی است، همراه
با عنصر <span dir="ltr">`<eden-text>`</span> و یک کامپوننت React.

</div>

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

<div dir="rtl">

## معماری

</div>

```mermaid
flowchart TD
  Browser[مرورگر: برنامهٔ محلی با امکان کار بدون اینترنت] --> App[Svelte: اسکلت برنامه و رابط کاربری]
  App --> Editor[TipTap / ProseMirror: ویرایشگر]
  Editor <--> Document[سند ساختاریافته و افزونه‌های ویرایشگر]
  Document --> Layout[سبک‌ها، صفحه‌آرایی، صفحه‌بندی و قاب‌ها]
  Document <--> Storage[localStorage: سندها، تنظیمات و نسخه‌های بازیابی]
  Document <--> Interchange[ODT / DOCX: درون‌ریزی و برون‌بری]
  Interchange --> Files[APIهای پرونده در مرورگر، بارگیری‌ها و الگوها]
  Editor --> Tools[غلط‌یابی املایی، دستور زبان، فرمول‌ها و ابزارهای بازبینی]
  Editor <--> Session[جلسهٔ مشترک: Yjs، رمزگذاری‌شده در مرورگر]
  Session <-.-> Relay[سرور رله: relay/ یا relay.edentext.app]
  Layout --> Render[صفحه‌های ویرایش‌پذیر در مرورگر]
```

<div dir="rtl">

EdenText تماماً در مرورگر اجرا می‌شود: `App.svelte` رابط کاربری را گرد مدل سند TipTap و
افزونه‌های ویرایشگرش می‌چیند. سبک‌ها و صفحه‌آرایی این مدل را به صفحه‌های ویرایش‌پذیر تبدیل
می‌کنند و لایهٔ ذخیره‌سازی وضعیت محلی و نسخه‌های بازیابی را نگه می‌دارد. درون‌ریزی و برون‌بری
همین مدل را به ODT و DOCX برمی‌گردانند و APIهای پرونده در مرورگر، پرونده‌های حاصل را ذخیره
یا بارگیری می‌کنند. برای قواعد ثابت قالب‌ها و صفحه‌آرایی، [راهنماهای معماری](../architecture/) (به انگلیسی) را ببینید.

جلسهٔ مشترک ویرایش‌هایش را رمزگذاری‌شده از راه رله می‌فرستد؛ رله تنها بخش سمت سرور است که آن‌ها را فقط جابه‌جا می‌کند و چیزی نگه نمی‌دارد.

## مشارکت

از مشارکت شما استقبال می‌کنیم — [CONTRIBUTING.md](../../CONTRIBUTING.md) (به انگلیسی) را ببینید. برای
ادغام، امضای [توافق‌نامهٔ مجوز مشارکت‌کننده (CLA)](../../CLA.md) لازم است که در هر pull request خودکار بررسی می‌شود.

### مشارکت‌کنندگان

از همهٔ کسانی که با ایده، گزارش خطا، آزمودن و بازخورد کمک کردند سپاسگزاریم.

</div>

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

<div dir="rtl">

از Patrick R. هم سپاسگزاریم.

## مجوز

حق نشر © 2026 Steffen Becker · ساخت آلمان

[AGPL-3.0](../../LICENSE)، با شرایط افزوده طبق بند 7 آن دربارهٔ ذکر نام پدیدآورنده و نسخه‌های تغییریافته
([NOTICE.md](../../NOTICE.md)). برای کاربردهایی که AGPL با آن‌ها جور درنمی‌آید، [مجوز تجاری](../../LICENSE.commercial.md)
هم در دسترس است؛ [صفحهٔ مجوز](https://edentext.app/license) توضیح می‌دهد چه وقت به آن نیاز دارید. قلم‌ها و داده‌های زبانیِ همراه برنامه مجوزهای خودشان را دارند —
[THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md) را ببینید.
ابزار کمکی جاسازی و ابزارهای npm تحت مجوز MIT هستند، پس صفحهٔ میزبان، با هر مجوزی که
داشته باشد، می‌تواند از آن‌ها استفاده کند ([NOTICE.md](../../NOTICE.md)).

*EdenText پروژه‌ای مستقل است و وابستگی‌ای به Microsoft یا The Document Foundation ندارد.
پشتیبانی از <span dir="ltr">`.docx`</span> و <span dir="ltr">`.odt`</span> برای سازگاری میان نرم‌افزارهاست.*

*این متن ترجمهٔ [README](../../README.md) انگلیسی است و نسخهٔ انگلیسی مرجع است.*

</div>

[^1]: حجم انتقال‌یافته، به‌صورت فشرده: حدود 1.8 مگابایت کد برنامه، و باقی آن غلط‌یاب با واژه‌نامهٔ
    زبان مرورگر و قلم‌هایی که صفحه نشان می‌دهد؛ واژه‌نامه‌های یونانی و اوکراینی به‌ترتیب حدود 2.5 و 1.5 مگابایت
    اضافه می‌کنند. باقی چیزها هر وقت لازم شوند گرفته و برای کار بدون اینترنت نگه داشته می‌شوند؛ همهٔ
    قلم‌ها، واژه‌نامه‌ها و فرهنگ‌های مترادف روی هم حدود 24 مگابایت‌اند، یا با بررسی دستور زبان انگلیسی
    حدود 32 مگابایت.
