<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>本格的なワープロをブラウザーで</strong><br>
  無料 · オープンソース · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="ライセンス: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="バージョン"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="ステータス: ベータ">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ EdenText を開く</strong></a> · <a href="https://edentext.app/about/">EdenText について</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <b>日本語</b> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="2 段組みのニュースレターを編集中の EdenText。主な機能に印が付いている">
</picture>

---

EdenText はブラウザーで動く、無料でオープンソースのワープロです。Word ファイルと OpenDocument ファイルを開いて保存でき、エンドツーエンドで暗号化されたリンクを使って、複数人がリアルタイムで一緒に書けます。アカウントは不要で、共有しない限り文書はパソコンの中に留まります。リンクを開くだけで使えるほか、アプリとしてインストールすればオフラインでも使えます。ほとんどの言語で最初のダウンロードは約 3 MB で、辞書やフォントは必要になったときに読み込まれます[^1]。UI はインドネシア語、ドイツ語、英語、スペイン語、フランス語、イタリア語、オランダ語、ポーランド語、ポルトガル語、ギリシャ語、ロシア語、ウクライナ語、アラビア語、ペルシア語、日本語、韓国語、中国語（簡体字・繁体字）に対応しています。

> [!NOTE]
> EdenText はまだ**ベータ版**で、開発を続けています。テストとラウンドトリップ検証で
> 動作を確認していますが、現段階ではバグがないとは言い切れません。大事な文書は
> バックアップを取っておいてください。また、ブラウザーには開いている文書の直近 3 つの
> 版が保存されるので、万一文書が開けなくなっても復元できます。
>
> **バグを見つけたり、文書が正しく表示されなかったりしたら**、
> [issue を作成](https://github.com/stffnb/edentext/issues)してください。どんな報告でも
> 助かります。特に、EdenText での表示が Word、LibreOffice、WPS Office と異なる文書は
> 大歓迎です。ファイル（または内容を削ったコピー）を添付していただければ、テスト
> ケースとして使わせていただきます。

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="論文を編集中の EdenText。番号付きの章、数式、ヘッダーが見える">
</picture></a>

## 機能

- **本格的なページレイアウト** — A4/レターサイズ、余白、ヘッダー・フッター、脚注、
  段組み、ページ番号と行番号、透かし。書籍向けに見開きの余白や、章を右ページから
  始める設定も
- **`.odt` と `.docx` を開いて保存**、PDF（PDF/A も）・テキスト・Markdown・HTML・RTF・EPUB への書き出しに対応し、`.rtf`・`.txt`・`.md`・`.html` も開けます。テンプレート（`.ott`/`.dotx`）
  とレターテンプレート集（DIN 5008）、どちらの形式でもパスワード保護ファイルに対応
- **Word・LibreOffice・WPS Office と互換** — 文書のレイアウトはそのまま保たれます。
  自動のラウンドトリップテストとレイアウトテストで、LibreOffice と比較して確認しています
- **スタイルとタイポグラフィ** — 段落・文字・表・リストのスタイル（継承あり）、章番号、ドロップキャップ、
  OpenType のフォントの機能
- **表** — 表スタイル、並べ替え、表計算のような数式
- **画像とページレイアウト** — 画像のトリミング・回転・調整と文字列の折り返し、段組み・余白・ページ番号を
  それぞれ設定できるセクション
- **論文に必要なものがひと通り** — 目次、図表番号、相互参照、引用文献と文献目録、索引、
  フィールド、数式（LaTeX）
- **フォーム・印刷・アクセシビリティ** — Word や LibreOffice でもそのまま使えるチェックボックス・ドロップダウンリスト・
  日付選択、ページ範囲を指定できる印刷プレビュー、しおりとリンク付きの PDF 書き出し、アクセシビリティ チェック
- **自分の使い方に合わせられる** — フォルダー分けと検索ができる定型句、よく使うコマンドを並べられるクイック アクセス ツール バーと
  「お気に入り」タブ、自分で作成したテンプレート。
  定型句とテンプレートはサイドのウィンドウにいつでも表示できます。
  設定も含めて 1 つのバックアップファイルにまとめ、別のパソコンに移せます
- **校閲** — 変更履歴、余白の吹き出しでのスレッド形式コメント、別のファイルとの比較と統合、変更履歴とコメントの印刷、
  スペルチェック（インドネシア語、ドイツ語、英語、スペイン語、フランス語、イタリア語、オランダ語、ポーランド語、ポルトガル語、ギリシャ語、
  ロシア語、ウクライナ語、アラビア語、ペルシア語、韓国語）、類義語（このうちオランダ語、ギリシャ語、ペルシア語、韓国語以外）、文法チェック（英語）
- **リアルタイム共同編集** — リンクを共有すれば、複数の人が同じ文書を同時に編集できます。
  互いのカーソルが見え、セッションのチャットもあり、見るだけの人には閲覧専用のリンクを
  渡せます。エンドツーエンドで暗号化されるため、間にあるサーバーは文書を読めません。
  edentext.app ではそのまま使えます。自分で設置する場合はリレーサーバーが必要です。[共同編集](#共同編集)を参照してください
- **オプションの AI アシスタント** — 好きなプロバイダーやローカルモデルを使えます。
  文書についての質問に答え、変更履歴付きで文書を編集します。オフにもでき、リクエスト
  は EdenText のサーバーを経由せず、プロバイダーへ直接送られます
- **ディクテーション** — 話した内容がカーソル位置に入力されます。ブラウザーの音声認識のほか、
  独自の音声認識サーバー (Whisper など) も使えます
- **Private by Design（プライバシー重視の設計）** — 文書がパソコンの外に出ることはなく、処理はすべて
  ローカル。インストールすればオフラインでも動きます。エディター自体は何も送信
  しません。例外は AI アシスタントをオンにしたときで、そのときだけ選んだプロバイダー
  にリクエストを送ります。共有セッションでは、文書は暗号化されたうえでリレーサーバー経由でほかの参加者に送られます。ディクテーションでは、ブラウザーが音声をその音声サービスに送ることがあります。ウェブページから貼り付けると、そこに含まれる画像を配信元から一度だけ取得して文書に保存します。文書はブラウザーに自動保存されます。「最近使った文書」では、
  閉じた文書を次回起動時に削除するか、最初から保存しないように設定できます。
  プライベートウィンドウなら、閉じたあとに何も残りません
- **最新のブラウザーならどれでも** — Chrome と Edge では「保存」で開いたファイルに直接
  書き戻します。Brave でも `brave://flags/#file-system-access-api` を有効にすれば
  同じです。それ以外では保存のたびにダウンロードになるので、保存先を選びたい場合は
  ブラウザーの設定で「ダウンロード前に各ファイルの保存場所を確認する」をオンにして
  ください

ブラウザーの制約で EdenText が Word や LibreOffice と完全には同じにならない点は、
[Known limitations](../../CHANGELOG.md#known-limitations)（英語）にまとめています。

## ギャラリー

これらの画像の元になった文書は [`docs/showcase/`](../showcase/) に `.odt` と `.docx`
で置いてあり、EdenText、LibreOffice、Word でそのまま開けます。`scripts/showcase/run.mjs`
で生成しています。写真は NASA、書籍はルイス・キャロルのもので、どちらもパブリック
ドメインです。

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="変更履歴とコメント" width="100%"></a><br><b>校閲</b> — 変更履歴、余白のスレッド形式コメント、「下書き」の透かし</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="見開きの書籍" width="100%"></a><br><b>書籍</b> — A5、見開きで左右対称の余白。各章は右ページから始まり、ヘッダーには左ページに書名、右ページに章名が入ります。ページ番号は第 1 章から振られます</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="2 段組みのニュースレター" width="100%"></a><br><b>ニュースレター</b> — 段組み、キャプション付きの画像、囲み記事</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="数式入りの表" width="100%"></a><br><b>表</b> — 表スタイルと表計算のような数式</td>
</tr>
</table>

## 共同編集

「ファイル」→「共同編集…」で、開いている文書のセッションを開始すると、編集用と閲覧専用の
2 つのリンクが表示されます。リンクを開いた人のブラウザーに文書が読み込まれ、変更はその場で
反映されます。アカウントもインストールも必要ありません。

- ほかの人がどこにいるか（カーソルと選択範囲、名前付き）が見え、その人の位置へ移動したり
  フォローしたりできます。コメントで人をメンションしたり、セッションのチャットで発言したり
  もできます。
- 「元に戻す」で取り消されるのは自分の編集だけです。コメントと変更履歴には、それぞれ
  書いた人の名前が付きます。
- セッションは誰かが開いている間だけ続き、参加できるのは最大 6 人です（運営者が別の上限を
  設定している場合を除く）。文書を保存するのはセッションを開始した人だけで、ほかの人は
  退出するときにコピーを残せます。
- セッションの参加者は全員、同じバージョンの EdenText を使ってください。

**暗号化**：鍵はリンクの `#` 以降の部分で、ブラウザーはこの部分をサーバーに送りません。
各ブラウザーが送信内容を暗号化する（AES-GCM）ため、リレーサーバーは読めないデータを中継
するだけで、何も保存しません。ただし、ネットワークアドレス、時刻、メッセージのサイズ、
セッションの参加人数は見えます。編集用リンクを持っている人は誰でも文書を変更できるので、
文書そのものと同じくらい慎重に渡してください。

**使える環境**：セッションにはリレーサーバーが必要です。これは [`relay/`](../../relay)
にある小さなサーバーで、リリースごとに `ghcr.io/stffnb/edentext-relay` として公開されて
います。「共同編集」コマンドは、アプリがリレーサーバーを見つけた場合にのみ表示されます。

- **Kubernetes**：[Helm チャート](../../charts/edentext)は既定でリレーサーバーも起動します。
- **Docker**：アプリのイメージと並べてリレーサーバーのイメージを起動し、アプリのコンテナに
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` を設定します。するとアプリのコンテナが `/relay` を自らリレー
  サーバーへ転送します。compose の例は [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration)（英語）にあります。
- **独自のサーバー**：リレーサーバーのイメージ（ポート 4390）を起動し、手前の Web サーバー
  で、アプリのホスト上の `/relay` を WebSocket としてリレーサーバーに転送します。アプリの
  コンテナイメージはそこでリレーサーバーを探します。独自にビルドする場合は
  `VITE_COLLAB_RELAY=same-origin npm run build` でビルドすれば同じ動作になり、
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` とすれば別のホストのリレーサーバーを
  指定できます。リレーサーバーの制限値は環境変数で設定でき、一覧は
  [`relay/CLAUDE.md`](../../relay/CLAUDE.md)（英語）にあります。
- **開発**：`npm run dev` と並行して `npm run relay` を実行します。

`EDENTEXT_RELAY_UPSTREAM` も独自のプロキシもないアプリのコンテナイメージと、リリースの zip アーカイブでは
セッションを利用できません。[edentext.app](https://edentext.app) では、メンテナーがドイツのサーバー（netcup）で運営する `relay.edentext.app` の
リレーを通じて、すぐにセッションを使えます。これは [`relay/`](../../relay) のリレーそのままなので、
暗号化されたデータを中継するだけで、何も保存しません。

## デスクトップアプリ

各リリースには、Electron で作った署名なしのデスクトップ用インストーラーも付いています。

- **macOS** — `EdenText-<version>-arm64.dmg`（Apple シリコン）または `EdenText-<version>.dmg`（Intel）。
  アプリを「アプリケーション」フォルダーにドラッグします。署名がないため、初回は
  右クリック →「開く」で起動するか、`xattr -d com.apple.quarantine /Applications/EdenText.app` を実行してください。
- **Windows** — `EdenText-Setup-<version>.exe`。SmartScreen が「不明な発行元」と警告する
  ので、「詳細情報」→「実行」を選びます。
- **Linux** — `EdenText-<version>.AppImage`（`chmod +x` してから実行）または `.deb`
  （`sudo apt install ./edentext_*.deb`）。

デスクトップアプリはファイルマネージャーから文書を開いてそのまま上書き保存でき、印刷
ダイアログを経ずに PDF を書き出し、起動時に新しいバージョンがあれば知らせます。

## 開発

```bash
npm install
npm run dev      # ホットリロード付きの開発サーバー
npm run relay    # 開発サーバーで共有セッションを使うためのリレーサーバー
npm test         # テストスイート
npm run build    # 本番ビルド → dist/
cd desktop && npm install && npm start   # 同じビルドでデスクトップアプリを起動
```

Svelte 5、TypeScript、Vite、TipTap 3（ProseMirror）で作られています。

## セルフホスト

EdenText はバックエンドを必要とせず、サーバーには何も保存しません。
文書はブラウザーの中にとどまります。
リリースごとにコンテナイメージ（amd64・arm64）を公開しています。

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

このほか、各リリースにはビルド済みアプリを収めた `edentext-<tag>.zip` が含まれます。
`npm run build` を実行すると、同じファイルが `dist/` に作成されます。
このフォルダーは任意の Web サーバーで公開できます。
コンテナイメージは `docker build -t edentext .` で手元でもビルドできます。
Kubernetes 向けには、コミュニティが保守する Helm チャートが [`charts/edentext`](../../charts/edentext) にあります。
AI アシスタント、音声入力、文書テンプレートをすべてのユーザー向けにあらかじめ設定する方法は [`docs/self-hosting.md`](../self-hosting.md)（英語）にあります。

更新するときは、フォルダーを空にせず、新しいファイルを古いファイルの上にコピーしてください。
更新前に開いていたタブは、再読み込みされるまで自分のバージョンのファイルを読み込み続けます。
存在しないファイルへのリクエストには、`index.html` ではなく 404 を返すようにサーバーを設定してください。
そうすれば、こうしたタブは再読み込みを促すことができます。

EdenText は HTTPS で公開することをおすすめします。HTTP でもエディターは動作しますが、
その場合はブラウザーが一部の機能を無効にします。使えなくなるのは、オフラインでの利用、アプリとしてのインストール、
開いたファイルへの直接保存（代わりにダウンロードされます）、コピーボタンです。
localhost では HTTPS と同じようにすべて使えます。

GitHub Pages でホストしている版が [edentext.app](https://edentext.app) にあり、誰でも無料で使えます（GoatCounter で匿名にアクセス数を数えています。EU 内でホスト、Cookie なし、IP アドレスは保存しません。デスクトップ版、コンテナイメージ、リリースのダウンロード、自分でビルドした版にはカウンターは含まれません）。

## 埋め込み

他の Web アプリケーションは EdenText を iframe に表示し、文書を自ら管理できます。
`?embed=1` を付けるとエディター自身のファイル管理が非表示になります。各インスタンスが配信する
ヘルパー `embed.js` でファイルを読み込み、ODT・DOCX・PDF として受け取れます。詳しくは
[docs/architecture/embed.md](../../docs/architecture/embed.md) を参照してください。ホスト側から言語、テーマ、アクセントカラーを指定し、AI アシスタントをオフにすることもできます。埋め込みモードでは
EdenText のロゴと「Powered by EdenText」という表示が出ます。これらは AGPL の条件により残す必要があり
（[NOTICE.md](../../NOTICE.md)）、省略が認められるのは[商用ライセンス](../../LICENSE.commercial.md)
がある場合だけです。

自分のサーバーからエディターを配信するには、2 つの npm パッケージをインストールします。
`@edentext/app` はビルド済みのエディターで、静的ファイルの場所へコピーします（Vite プラグインでも可）。
`@edentext/embed` はヘルパーで、`<eden-text>` 要素と React コンポーネントも含みます。

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## アーキテクチャ

```mermaid
flowchart TD
  Browser[ブラウザー: ローカルで動き、オフラインでも使えるアプリ] --> App[アプリシェルと Svelte の UI]
  App --> Editor[TipTap / ProseMirror エディター]
  Editor <--> Document[構造化された文書とエディター拡張]
  Document --> Layout[スタイル、ページレイアウト、改ページ、フレーム]
  Document <--> Storage[localStorage: 文書、設定、復元用コピー]
  Document <--> Interchange[ODT・DOCX のインポート/エクスポート]
  Interchange --> Files[ブラウザーのファイル API、ダウンロード、テンプレート]
  Editor --> Tools[スペルチェック、文法、数式、校閲]
  Editor <--> Session[共有セッション: Yjs、ブラウザー内で暗号化]
  Session <-.-> Relay[リレーサーバー: relay/ または relay.edentext.app]
  Layout --> Render[編集できるブラウザー上のページ]
```

EdenText は完全にブラウザー内で動きます。`App.svelte` が TipTap の文書モデルとエディター
拡張を中心に UI を組み立てます。スタイルとレイアウトがそのモデルを編集できるページに
変え、ストレージ層がローカルの状態と復元用コピーを保持します。インポートとエクスポート
は同じモデルを ODT や DOCX と相互に変換し、ブラウザーのファイル API が結果を保存または
ダウンロードします。形式やレイアウトの詳細は[アーキテクチャ文書](../architecture/)
（英語）をご覧ください。

共有セッションでは、編集内容が暗号化されたうえで、唯一のサーバー部分であるリレーを通じて送られます。リレーは中継するだけで、何も保存しません。

## コントリビュート

コントリビューションを歓迎します。[CONTRIBUTING.md](../../CONTRIBUTING.md)（英語）をご覧
ください。マージには署名済みの [CLA](../../CLA.md) が必要で、プルリクエストごとに自動で
チェックされます。

### 協力者

アイデア、バグ報告、テスト、フィードバックで協力してくださった皆さんに感謝します。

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

Patrick R. さんにも感謝します。

## ライセンス

Copyright © 2026 Steffen Becker · ドイツ製

[AGPL-3.0](../../LICENSE)（著作者の表示と改変版の表示について、第 7 条に基づく追加条項があります。[NOTICE.md](../../NOTICE.md)）。AGPL が合わない用途には[商用ライセンス](../../LICENSE.commercial.md)
もあります。必要になる場合は[ライセンスのページ](https://edentext.app/license)で説明しています。同梱のフォントと言語データにはそれぞれのライセンスが適用されます。詳しくは
[THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md) をご覧ください。
ヘルパーと npm 用のツールは MIT ライセンスなので、ホスト側のページは自身のライセンスに
かかわらず利用できます（[NOTICE.md](../../NOTICE.md)）。

*EdenText は独立したプロジェクトで、Microsoft や The Document Foundation とは関係
ありません。`.docx` と `.odt` には相互運用性のために対応しています。*

*これは英語版 [README](../../README.md) の翻訳です。内容に食い違いがある場合は英語版が優先されます。*

[^1]: 圧縮後の転送量です。アプリ本体のコードが約 1.8 MB、残りはブラウザーの言語の辞書を
    含むスペルチェッカーと、表示中のページで使うフォントです。ギリシャ語の辞書では
    約 2.5 MB、ウクライナ語では約 1.5 MB が加わります。それ以外は必要になった時点で
    読み込まれ、オフライン用に保存されます。フォント、辞書、類義語辞典をすべて合わせる
    と約 24 MB、英語の文法チェックを含めると約 32 MB です。
