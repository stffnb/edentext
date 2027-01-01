<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>功能完整的文書處理軟體，直接在瀏覽器中使用</strong><br>
  免費 · 開放原始碼 · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="授權：AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="版本"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="狀態：測試版">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ 開啟 EdenText</strong></a> · <a href="https://edentext.app/about/">關於 EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <b>繁體中文</b>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="EdenText 正在編輯一份雙欄電子報，圖中標出了各項功能">
</picture>

---

EdenText 是在瀏覽器中執行的免費開源文書處理軟體。可以開啟和儲存 Word 與 OpenDocument 檔案，還能透過端對端加密的連結與他人即時共同編寫。不需要帳號，除非您主動分享，文件會一直留在您的電腦上。開啟連結即可使用，也可以安裝成應用程式離線使用。大多數語言第一次開啟需下載約 3 MB，字典和字型會在需要時才載入[^1]。介面提供印尼文、德文、英文、西班牙文、法文、義大利文、荷蘭文、波蘭文、葡萄牙文、希臘文、俄文、烏克蘭文、阿拉伯文、波斯文、日文、韓文和中文（簡體與繁體）。

> [!NOTE]
> EdenText 目前仍是**測試版**（beta），持續開發中。各項功能都有測試和往返轉換檢查把關，
> 但現階段仍難免有錯誤，重要文件請務必備份。此外，瀏覽器會保留開啟中文件最近的
> 三個版本，以防文件無法載入。
>
> **發現錯誤，或是文件顯示不正確？** 歡迎
> [提出 issue](https://github.com/stffnb/edentext/issues)，每一則回報都有幫助。
> 尤其歡迎在 EdenText 裡顯示得和 Word、LibreOffice 或 WPS Office 不一樣的文件：
> 附上檔案（或精簡過的副本），它就會成為測試案例。

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="EdenText 正在編輯一篇論文：有編號的章節、公式和頁首">
</picture></a>

## 功能

- **真正的頁面排版**——A4/Letter 頁面、邊界、頁首及頁尾、註腳、分欄、頁碼與行號、
  浮水印；書籍可使用對稱邊界，並讓章節從右頁開始
- **開啟並儲存 `.odt` 和 `.docx`**，可匯出 PDF（含 PDF/A）、純文字、Markdown、HTML、RTF 和 EPUB，也能開啟 `.rtf`、`.txt`、`.md` 和 `.html`；支援範本（`.ott`/`.dotx`）和信函範本庫
  （DIN 5008）；兩種格式都支援密碼保護的檔案
- **與 Word、LibreOffice 和 WPS Office 相容**——文件維持原有版面；
  自動化往返轉換和排版測試以 LibreOffice 為基準進行驗證
- **樣式與排版**——段落、字元、表格和清單樣式，支援繼承，以及章節編號、首字放大和 OpenType 字型功能
- **表格**——表格樣式、排序，以及類似試算表的公式
- **圖片與版面配置**——裁剪、旋轉及調整圖片，文繞圖；分節，各節可設定自己的欄、邊界和頁碼
- **論文需要的一應俱全**——目錄、標號、交互參照、引文與參考書目、索引、欄位、公式（LaTeX）
- **表單、列印與協助工具**——Word 和 LibreOffice 都能辨識的核取方塊、下拉式清單和日期選擇器；可指定頁面範圍的
  預覽列印、含書籤和連結的 PDF 匯出、協助工具檢查
- **配合您的工作習慣**——自動圖文集支援資料夾和搜尋；快速存取工具列和「我的最愛」索引標籤可放入您常用的命令；
  還能儲存自己的範本；側邊窗格讓項目和範本隨手可用；一個備份檔案即可把它們
  連同設定帶到另一部電腦
- **校閱工具**——追蹤修訂、顯示在頁邊註解方塊中的討論串註解、與其他檔案比較及合併、可列印的標記、拼字檢查（印尼文、
  德文、英文、西班牙文、法文、義大利文、荷蘭文、波蘭文、葡萄牙文、希臘文、俄文、烏克蘭文、阿拉伯文、波斯文和韓文）、同義字（上述語言中除
  荷蘭文、希臘文、波斯文和韓文外皆支援）、文法檢查（英文）
- **即時共同編輯**——多人透過一個連結同時編輯同一份文件：彼此看得到對方的游標，有工作階段
  聊天，只需旁觀的人可以使用唯讀連結。採用端對端加密，中間的伺服器無法讀取文件。在 edentext.app 上可直接使用；自行架設時需要中繼
  伺服器，請參閱[共同編輯](#共同編輯)
- **可選用的 AI 助理**——使用您自己的服務提供者或本機模型；可以回答與文件有關的問題，
  並以追蹤修訂的方式編輯文件。可以關閉；要求會直接送到服務提供者，不經過任何
  EdenText 伺服器
- **聽寫**——說出的內容會出現在游標處，可使用瀏覽器的語音辨識，也可以連接您自己的
  語音辨識伺服器（例如 Whisper）
- **隱私優先（Private by Design）**——文件絕不會離開您的電腦，所有處理都在本機完成；安裝成應用程式後也能
  離線使用。編輯器本身不傳送任何內容，只有開啟 AI 助理後，才會把內容送給您選擇的服務提供者。共用工作階段會將文件加密後，經由中繼伺服器傳送給工作階段中的其他人。聽寫時，瀏覽器可能會把音訊傳送到它的語音服務。從網頁貼上時，其中的圖片會從其所在的伺服器擷取一次，並儲存到文件中。文件會
  自動儲存在瀏覽器中；在「最近使用的文件」裡可以設定已關閉的文件在下次啟動時刪除，
  或是完全不保留。無痕視窗關閉後不會留下任何資料
- **適用於任何新版瀏覽器**——在 Chrome 和 Edge 中，「儲存」會直接寫回開啟的檔案；Brave
  啟用 `brave://flags/#file-system-access-api` 後也一樣；其他瀏覽器每次儲存都是一次
  下載，想自己選擇儲存位置的話，請在瀏覽器設定中開啟「下載每個檔案前先詢問儲存位置」

受瀏覽器限制而無法與 Word 或 LibreOffice 完全一致之處，請見
[已知限制](../../CHANGELOG.md#known-limitations)（英文）。

## 展示

這些圖片背後的文件以 `.odt` 和 `.docx` 格式放在 [`docs/showcase/`](../showcase/) 中，
可以直接在 EdenText、LibreOffice 或 Word 中開啟。它們由 `scripts/showcase/run.mjs` 產生；
照片來自 NASA，書籍是路易斯·卡羅的作品，都屬於公有領域。

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="追蹤修訂與註解" width="100%"></a><br><b>校閱</b>——追蹤修訂、頁邊的討論串註解、「草稿」浮水印</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="跨頁顯示的書籍" width="100%"></a><br><b>書籍</b>——A5，對稱邊界。每章從右頁開始，頁首在左頁顯示書名、在右頁顯示章名，頁碼從第一章開始編號</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="雙欄電子報" width="100%"></a><br><b>電子報</b>——分欄、附標號的圖片、側欄文字方塊</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="含公式的表格" width="100%"></a><br><b>表格</b>——表格樣式和類似試算表的公式</td>
</tr>
</table>

## 共同編輯

選擇「檔案 → 共同編輯…」即可為開啟中的文件啟動工作階段，並取得兩個連結：一個用於編輯，
一個唯讀。開啟連結的人會在自己的瀏覽器中收到文件，並即時看到每一處變更。不需要帳號，也不
需要安裝任何東西。

- 可以看到其他人的位置（游標和選取範圍，並附上名字），可以跳到某人那裡或跟隨對方，在註解中
  提及他人，並在工作階段聊天中發言。
- 「復原」只會復原您自己的編輯；註解和修訂都會標示各自的作者。
- 只要有人開著，工作階段就會持續，最多可容納六人，除非架設者另外設定上限。只有發起工作階段
  的人會儲存文件；其他人可以在離開時保留一份副本。
- 同一工作階段中的所有人都應使用相同版本的 EdenText。

**加密**：金鑰是連結中 `#` 之後的部分，瀏覽器絕不會把它傳送給伺服器。每個瀏覽器都會加密
自己傳送的內容（AES-GCM），因此中繼伺服器轉送的是它無法讀取的資料，而且不會儲存其中任何
內容。不過，它看得到網路位址、時間、訊息大小，以及一個工作階段裡有多少人。任何拿到編輯連結
的人都能修改文件，因此請像對待文件本身一樣謹慎地轉交。

**適用範圍**：工作階段需要中繼伺服器，也就是 [`relay/`](../../relay) 中的一個小型伺服器，
每個版本都會以 `ghcr.io/stffnb/edentext-relay` 發布。只有在應用程式找到中繼伺服器時，才會
出現「共同編輯」命令：

- **Kubernetes**：[Helm chart](../../charts/edentext) 預設會一併執行中繼伺服器。
- **Docker**：與應用程式的映像檔一起執行中繼伺服器的映像檔，並在應用程式容器上設定
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390`，應用程式容器就會自行將 `/relay` 轉送給它。compose 範例
  請見 [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration)（英文）。
- **自己的伺服器**：執行中繼伺服器的映像檔（連接埠 4390），並讓前端的 Web 伺服器將應用程式
  主機上的 `/relay` 以 WebSocket 方式轉送給它。應用程式的容器映像檔會在那裡尋找中繼伺服器；
  自行建置時，使用 `VITE_COLLAB_RELAY=same-origin npm run build` 也會如此，而
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` 則可指定其他主機上的中繼伺服器。中繼
  伺服器的限制以環境變數設定，詳見 [`relay/CLAUDE.md`](../../relay/CLAUDE.md)（英文）。
- **開發**：在 `npm run dev` 之外再執行 `npm run relay`。

未設定 `EDENTEXT_RELAY_UPSTREAM`、也沒有自己的代理伺服器的應用程式容器映像檔以及版本壓縮檔
都不提供工作階段。在 [edentext.app](https://edentext.app) 上，工作階段可直接使用，經由維護者在德國伺服器（netcup）上營運的
`relay.edentext.app` 中繼。它就是 [`relay/`](../../relay) 中未經修改的中繼，只轉送加密資料，不保存任何內容。

## 桌面應用程式

每個版本也附有以 Electron 建置、未經簽署的桌面安裝檔：

- **macOS**——`EdenText-<version>-arm64.dmg`（Apple 晶片）或 `EdenText-<version>.dmg`（Intel）。
  將應用程式拖到「應用程式」資料夾。由於沒有簽署，第一次請用右鍵 →「打開」啟動，或執行
  `xattr -d com.apple.quarantine /Applications/EdenText.app`。
- **Windows**——`EdenText-Setup-<version>.exe`。SmartScreen 會提示發行者不明：
  點「其他資訊」→「仍要執行」。
- **Linux**——`EdenText-<version>.AppImage`（先 `chmod +x` 再執行）或 `.deb`
  （`sudo apt install ./edentext_*.deb`）。

桌面應用程式可以從檔案管理員開啟文件並直接存回原檔，不經列印對話方塊即可直接輸出 PDF，
並在啟動時提示是否有新版本。

## 開發

```bash
npm install
npm run dev      # 有熱重載的開發伺服器
npm run relay    # 開發伺服器上供共用工作階段使用的中繼伺服器
npm test         # 測試套件
npm run build    # 正式版建置 → dist/
cd desktop && npm install && npm start   # 以同一份建置執行桌面應用程式
```

使用 Svelte 5、TypeScript、Vite 和 TipTap 3（ProseMirror）建置。

## 自行架設

EdenText 不需要後端，也不在伺服器上保存任何內容；文件始終留在瀏覽器中。
每個版本都會發布容器映像檔（amd64 和 arm64）：

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

此外，每個版本都附有包含已建置應用程式的 `edentext-<tag>.zip`；執行 `npm run build` 也會在 `dist/` 中產生相同的檔案。
任何網頁伺服器都可以代管這個資料夾。
也可以用 `docker build -t edentext .` 在本機建置容器映像檔。
適用於 Kubernetes 的社群維護 Helm chart 位於 [`charts/edentext`](../../charts/edentext)。
如何為所有使用者預先設定 AI 助理、聽寫和文件範本，請參閱 [`docs/self-hosting.md`](../self-hosting.md)（英文）。

更新時，請將新檔案覆蓋到舊檔案上，不要先清空資料夾。
更新前開啟的分頁在重新載入之前，會繼續載入其所屬版本的檔案。
伺服器應對缺少的檔案回傳 404，而不是 `index.html`，這樣這些分頁才能提示重新載入。

建議透過 HTTPS 部署 EdenText。使用一般 HTTP 時編輯器也能執行，但瀏覽器會停用部分功能：
離線使用、安裝為應用程式、直接存回已開啟的檔案（改為下載）以及複製按鈕。
在 localhost 上，所有功能都與 HTTPS 一樣可用。

[edentext.app](https://edentext.app) 上有一個架設在 GitHub Pages 的版本，所有人都可以免費使用（它用 GoatCounter 匿名統計造訪次數，代管於歐盟，不使用 Cookie，不儲存 IP 位址；桌面版、容器映像檔、發行下載檔和自行建置的版本都不包含計數器）。

## 嵌入

其他網頁應用程式可以在 iframe 中顯示 EdenText，並自行管理文件。使用 `?embed=1` 時，編輯器會隱藏
自身的檔案管理。每個執行個體都提供輔助指令碼 `embed.js`，用來載入檔案，並以 ODT、DOCX 或 PDF 格式取回；
詳見 [docs/architecture/embed.md](../../docs/architecture/embed.md)。宿主應用程式還可以設定介面語言、主題和強調色，並關閉 AI 助理。在嵌入模式下，編輯器會顯示
EdenText 標誌和「Powered by EdenText」標示，AGPL 條款要求保留兩者（[NOTICE.md](../../NOTICE.md)），
只有[商業授權](../../LICENSE.commercial.md)才允許省略。

要從自己的伺服器提供編輯器，請安裝這兩個 npm 套件。`@edentext/app` 是建置好的編輯器，
會把它複製到你的靜態檔案目錄（也可以用 Vite 外掛）；`@edentext/embed` 是輔助腳本，
另外還有 `<eden-text>` 元素和 React 元件。

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## 架構

```mermaid
flowchart TD
  Browser[瀏覽器：本機執行、可離線使用的應用程式] --> App[應用程式外殼和 Svelte 介面]
  App --> Editor[TipTap / ProseMirror 編輯器]
  Editor <--> Document[結構化文件和編輯器擴充功能]
  Document --> Layout[樣式、頁面排版、分頁和圖文框]
  Document <--> Storage[localStorage：文件、設定和備援副本]
  Document <--> Interchange[ODT 和 DOCX 匯入/匯出]
  Interchange --> Files[瀏覽器檔案 API、下載和範本]
  Editor --> Tools[拼字檢查、文法、公式和校閱工具]
  Editor <--> Session[共用工作階段：Yjs，在瀏覽器中加密]
  Session <-.-> Relay[中繼伺服器：relay/ 或 relay.edentext.app]
  Layout --> Render[可編輯的瀏覽器頁面]
```

EdenText 完全在瀏覽器中執行：`App.svelte` 圍繞 TipTap 文件模型及其編輯器擴充功能組成介面。
樣式和排版把這個模型轉成可編輯的頁面；儲存層保存本機狀態和備援副本。匯入和匯出在同一個
模型與 ODT、DOCX 之間轉換，瀏覽器檔案 API 負責儲存或下載產生的檔案。
格式與排版的不變條件請見[架構文件](../architecture/)（英文）。

共用工作階段會把編輯內容加密後經由中繼傳送；中繼是唯一的伺服器部分，只負責轉送，不保存任何內容。

## 參與貢獻

歡迎貢獻——請參閱 [CONTRIBUTING.md](../../CONTRIBUTING.md)（英文）。合併前需要簽署
[CLA](../../CLA.md)，每個 pull request 都會自動檢查。

### 貢獻者

感謝所有提供想法、問題回報、測試和意見回饋的人。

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

同時感謝 Patrick R.

## 授權

Copyright © 2026 Steffen Becker · 德國製造

[AGPL-3.0](../../LICENSE)，另有依據其第 7 條、關於作者署名與修改版本的附加條款（[NOTICE.md](../../NOTICE.md)）。如果 AGPL 不適合您的用途，可以選擇[商業授權](../../LICENSE.commercial.md)；什麼情況下需要它，請看[授權頁面](https://edentext.app/license)。
隨附的字型和語言資料保留各自的授權——見 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)。
輔助腳本和 npm 工具採用 MIT 授權，因此宿主頁面無論本身採用何種授權都可以使用（[NOTICE.md](../../NOTICE.md)）。

*EdenText 是獨立專案，與 Microsoft 或 The Document Foundation 無關。支援 `.docx`
和 `.odt` 是為了互通性。*

*本文為英文 [README](../../README.md) 的翻譯；如有出入，以英文版為準。*

[^1]: 指壓縮後的網路傳輸量：約 1.8 MB 的應用程式程式碼，其餘是拼字檢查器（含瀏覽器語言
    對應的字典）以及頁面顯示所需的字型；希臘文和烏克蘭文字典分別再多約 2.5 MB 和 1.5 MB。
    其他所有內容都在第一次需要時才下載，並保留供離線使用；全部字型、字典和同義字庫合計
    約 24 MB，加上英文文法檢查約 32 MB。
