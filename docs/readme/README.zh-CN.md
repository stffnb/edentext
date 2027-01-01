<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>功能齐全的文字处理软件，在浏览器中即开即用</strong><br>
  免费 · 开源 · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="许可证：AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="版本"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="状态：测试版">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ 打开 EdenText</strong></a> · <a href="https://edentext.app/about/">关于 EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <b>简体中文</b> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="EdenText 正在编辑一份双栏简报，图中标注了各项功能">
</picture>

---

EdenText 是一款在浏览器中运行的免费开源文字处理软件。可以打开和保存 Word 与 OpenDocument 文件，还能通过端到端加密的链接与他人实时协作写作。无需账号，除非你主动分享，文档始终留在你的电脑上。打开网址即可使用，也可以安装成应用离线使用。大多数语言首次打开需下载约 3 MB，词典和字体按需加载[^1]。界面提供印度尼西亚语、德语、英语、西班牙语、法语、意大利语、荷兰语、波兰语、葡萄牙语、希腊语、俄语、乌克兰语、阿拉伯语、波斯语、日语、韩语和中文（简体与繁体）。

> [!NOTE]
> EdenText 目前还是 **beta** 版，仍在持续开发中。测试和往返转换检查
> 会验证各项功能，但现阶段仍不能排除 bug，重要文档请自行备份。另外，浏览器会
> 保留当前文档最近的三个版本，万一文档打不开，可以从中恢复。
>
> **发现了问题，或者文档显示不正确？** 欢迎
> [提 issue](https://github.com/stffnb/edentext/issues)，每条反馈都很有帮助。
> 尤其欢迎在 EdenText 里显示得和 Word、LibreOffice 或 WPS Office 不一样的文档：
> 附上文件（或删减后的副本），它就会变成一个测试用例。

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="EdenText 正在编辑一篇论文：带编号的章节、公式和页眉">
</picture></a>

## 功能

- **真正的页面排版**——A4/Letter 页面、页边距、页眉页脚、脚注、分栏、页码与行号、
  水印；排书时可用对称页边距，并让每章从右页开始
- **打开并保存 `.odt` 和 `.docx`**，可导出 PDF（含 PDF/A）、纯文本、Markdown、HTML、RTF 和 EPUB，也能打开 `.rtf`、`.txt`、`.md` 和 `.html`；支持模板（`.ott`/`.dotx`）和信函模板库
  （DIN 5008）；两种格式均支持密码保护
- **与 Word、LibreOffice 和 WPS Office 兼容**——文档保持原有版式；
  自动化的往返转换测试和排版测试会对照 LibreOffice 检验这一点
- **样式与排版**——支持继承的段落、字符、表格和列表样式，章节编号，首字下沉和 OpenType 字体功能
- **表格**——表格样式、排序以及类似电子表格的公式
- **图片与页面布局**——裁剪、旋转和调整图片，文字环绕；分节，每节可有自己的分栏、页边距和页码
- **论文所需的一切**——目录、题注、交叉引用、引文与书目、索引、域、公式（LaTeX）
- **表单、打印与辅助功能**——Word 和 LibreOffice 都能识别的复选框、下拉列表和日期选择器；可指定页面范围的
  打印预览，带书签和链接的 PDF 导出，辅助功能检查
- **贴合你的工作习惯**——自动图文集支持文件夹和搜索；快速访问工具栏和“收藏夹”选项卡可放入你常用的命令；
  还可以保存自己的模板；侧边窗格让词条和模板随手可用；一个备份文件即可把它们
  连同设置带到另一台电脑
- **审阅工具**——修订，显示在页边批注框中、可逐条回复的批注，与其他文件比较和合并，可打印的修订标记，拼写检查
  （印度尼西亚语、德语、英语、西班牙语、法语、意大利语、荷兰语、波兰语、葡萄牙语、希腊语、俄语、乌克兰语、阿拉伯语、波斯语和韩语），同义词
  （以上除荷兰语、希腊语、波斯语和韩语外的所有语言），语法检查（英语）
- **实时协作**——多人通过一个链接同时编辑同一文档：彼此能看到对方的光标，有会话聊天，只需
  旁观的人可以使用只读链接。采用端到端加密，中间的服务器无法读取文档。在 edentext.app 上可直接使用；自行部署时
  需要中继服务器，参见[协作](#协作)
- **可选的 AI 助手**——使用你自己的服务提供商或本地模型；回答关于文档的问题，并以修订
  的形式编辑文档。可以关闭；请求直接发送给服务提供商，不经过 EdenText 服务器
- **听写**——说出的内容会出现在光标处，可使用浏览器的语音识别，也可以连接你自己的
  语音识别服务器（例如 Whisper）
- **隐私优先（Private by Design）**——文档绝不会离开你的电脑，所有处理均在本地完成；可安装为应用
  离线使用。编辑器本身不发送任何内容，只有开启 AI 助手后，才会把请求发给你选择的服务提供商。共享会话会把文档加密后经由中继服务器发送给会话中的其他人。听写时，浏览器可能会把音频发送到它的语音服务。从网页粘贴时，其中的图片会从其所在的服务器获取一次，并保存到文档中。文档会自动
  保存在浏览器中；在“最近使用的文档”里可以设置已关闭的文档在下次启动时删除，或者干脆
  不保存。隐私窗口关闭后不会留下任何痕迹
- **支持所有现代浏览器**——在 Chrome 和 Edge 中，“保存”会写回打开的文件；在 Brave 中
  启用 `brave://flags/#file-system-access-api` 后同样如此；其他浏览器每次保存都是一次
  下载，想自己选保存位置的话，在浏览器设置里打开“下载前询问每个文件的保存位置”

因浏览器限制而无法与 Word 或 LibreOffice 完全一致的地方，见
[已知限制](../../CHANGELOG.md#known-limitations)（英文）。

## 展示

这些图片背后的文档以 `.odt` 和 `.docx` 格式存放在 [`docs/showcase/`](../showcase/) 中，
可直接在 EdenText、LibreOffice 或 Word 中打开。它们由 `scripts/showcase/run.mjs` 生成；
照片来自 NASA，书籍为刘易斯·卡罗尔的作品，均属公有领域。

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="修订和批注" width="100%"></a><br><b>审阅</b>——修订、页边可逐条回复的批注、草稿水印</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="对页显示的书籍" width="100%"></a><br><b>书籍</b>——A5，对称页边距。每章从右页开始，页眉在左页显示书名、在右页显示章节名，页码从第一章开始编号</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="双栏简报" width="100%"></a><br><b>简报</b>——分栏、带题注的图片、侧栏文本框</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="带公式的表格" width="100%"></a><br><b>表格</b>——表格样式和类似电子表格的公式</td>
</tr>
</table>

## 协作

选择“文件 → 协作…”即可为当前打开的文档开启会话，并得到两个链接：一个用于编辑，一个只读。
打开链接的人会在自己的浏览器中收到文档，并实时看到每一处修改。无需注册账户，也无需安装任何
东西。

- 可以看到其他人的位置（光标和选区，附带姓名），可以跳转到某人那里或跟随对方，在批注中提及
  他人，并在会话聊天中发言。
- “撤消”只撤回你自己的编辑；批注和修订都会标明各自的作者。
- 只要有人开着，会话就会一直存在，最多可容纳六人，除非部署方另行设置上限。只有发起会话的人
  会保存文档；其他人可以在离开时保留一份副本。
- 同一会话中的所有人应使用相同版本的 EdenText。

**加密**：密钥是链接中 `#` 之后的部分，浏览器从不会把它发送给服务器。每个浏览器都会加密自己
发送的内容（AES-GCM），因此中继服务器转发的是它无法读取的数据，而且不保存其中任何内容。不过，
它能看到网络地址、时间、消息大小以及一个会话中有多少人。任何拿到编辑链接的人都能修改文档，
所以请像对待文档本身一样谨慎地转发它。

**适用范围**：会话需要中继服务器，即 [`relay/`](../../relay) 中的一个小型服务器，每个发行版
都会以 `ghcr.io/stffnb/edentext-relay` 发布。只有在应用找到中继服务器时，才会出现“协作”命令：

- **Kubernetes**：[Helm chart](../../charts/edentext) 默认会一并运行中继服务器。
- **Docker**：与应用镜像一起运行中继服务器的镜像，并在应用容器上设置
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390`，应用容器便会自行把 `/relay` 转发给它。compose 示例见
  [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration)（英文）。
- **自己的服务器**：运行中继服务器的镜像（端口 4390），并让前面的 Web 服务器把应用所在主机上的
  `/relay` 以 WebSocket 方式转发给它。应用的容器镜像会在那里查找中继服务器；自行构建时，使用
  `VITE_COLLAB_RELAY=same-origin npm run build` 也会如此，而
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` 可指定其他主机上的中继服务器。中继服务器的
  限制通过环境变量设置，详见 [`relay/CLAUDE.md`](../../relay/CLAUDE.md)（英文）。
- **开发**：在 `npm run dev` 之外再运行 `npm run relay`。

未设置 `EDENTEXT_RELAY_UPSTREAM`、也没有自己的代理服务器的应用容器镜像以及发行版压缩包
都不提供会话功能。在 [edentext.app](https://edentext.app) 上，会话可直接使用，经由维护者在德国服务器（netcup）上运营的
`relay.edentext.app` 中继。它就是 [`relay/`](../../relay) 中未经改动的中继，只转发加密数据，不保存任何内容。

## 桌面应用

每个发行版还附带使用 Electron 构建的未签名桌面安装包：

- **macOS**——`EdenText-<version>-arm64.dmg`（Apple 芯片）或 `EdenText-<version>.dmg`（Intel）。
  将应用拖入“应用程序”文件夹。由于未签名，首次请通过右键 → 打开来启动，或运行
  `xattr -d com.apple.quarantine /Applications/EdenText.app`。
- **Windows**——`EdenText-Setup-<version>.exe`。SmartScreen 会提示发布者未知：
  点击“更多信息”→“仍要运行”。
- **Linux**——`EdenText-<version>.AppImage`（先 `chmod +x`，再运行）或 `.deb`
  （`sudo apt install ./edentext_*.deb`）。

桌面应用可以从文件管理器打开文档并直接保存回原文件，不经打印对话框直接生成 PDF，
有新版本时还会在启动时提示。

## 开发

```bash
npm install
npm run dev      # 带热重载的开发服务器
npm run relay    # 开发服务器上用于共享会话的中继服务器
npm test         # 测试套件
npm run build    # 生产构建 → dist/
cd desktop && npm install && npm start   # 基于同一构建的桌面应用
```

使用 Svelte 5、TypeScript、Vite 和 TipTap 3（ProseMirror）构建。

## 自行部署

EdenText 不需要后端，也不在服务器上保存任何内容；文档始终留在浏览器中。
每个发行版都会发布一个容器镜像（amd64 和 arm64）：

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

此外，每个发行版都附带包含已构建应用的 `edentext-<tag>.zip`；运行 `npm run build` 也会在 `dist/` 中生成相同的文件。
任何 Web 服务器都可以托管这个目录。
也可以用 `docker build -t edentext .` 在本地构建容器镜像。
适用于 Kubernetes 的社区维护 Helm chart 位于 [`charts/edentext`](../../charts/edentext)。
如何为所有用户预先配置 AI 助手、听写和文档模板，请参阅 [`docs/self-hosting.md`](../self-hosting.md)（英文）。

更新时，请将新文件覆盖到旧文件上，不要先清空目录。
更新前打开的标签页在重新加载之前，会继续加载其所属版本的文件。
服务器应对缺失的文件返回 404，而不是 `index.html`，这样这些标签页才能提示重新加载。

建议通过 HTTPS 部署 EdenText。使用普通 HTTP 时编辑器也能运行，但浏览器会停用部分功能：
离线使用、安装为应用、直接保存回已打开的文件（改为下载）以及复制按钮。
在 localhost 上，所有功能都与 HTTPS 下一样可用。

[edentext.app](https://edentext.app) 上有一个托管在 GitHub Pages 的版本，所有人都可以免费使用（它用 GoatCounter 匿名统计访问量，托管于欧盟，不使用 Cookie，不保存 IP 地址；桌面版、容器镜像、发布下载包和自行构建的版本都不包含计数器）。

## 嵌入

其他 Web 应用可以在 iframe 中显示 EdenText，并自行管理文档。使用 `?embed=1` 时，编辑器会隐藏自身的
文件管理。每个实例都提供辅助脚本 `embed.js`，用于加载文件，并以 ODT、DOCX 或 PDF 格式取回；详见
[docs/architecture/embed.md](../../docs/architecture/embed.md)。宿主应用还可以设置界面语言、主题和强调色，并关闭 AI 助手。在嵌入模式下，编辑器会显示
EdenText 徽标和“Powered by EdenText”标识，AGPL 条款要求保留二者（[NOTICE.md](../../NOTICE.md)），
只有[商业许可证](../../LICENSE.commercial.md)才允许省略。

要从自己的服务器提供编辑器，请安装这两个 npm 包。`@edentext/app` 是构建好的编辑器，
会把它复制到你的静态文件目录（也可以用 Vite 插件）；`@edentext/embed` 是辅助脚本，
另外还有 `<eden-text>` 元素和 React 组件。

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## 架构

```mermaid
flowchart TD
  Browser[浏览器：本地、可离线运行的应用] --> App[应用外壳和 Svelte 界面]
  App --> Editor[TipTap / ProseMirror 编辑器]
  Editor <--> Document[结构化文档和编辑器扩展]
  Document --> Layout[样式、页面排版、分页和框架]
  Document <--> Storage[localStorage：文档、设置和恢复副本]
  Document <--> Interchange[ODT 和 DOCX 导入/导出]
  Interchange --> Files[浏览器文件 API、下载和模板]
  Editor --> Tools[拼写检查、语法、公式和审阅工具]
  Editor <--> Session[共享会话：Yjs，在浏览器中加密]
  Session <-.-> Relay[中继服务器：relay/ 或 relay.edentext.app]
  Layout --> Render[可编辑的浏览器页面]
```

EdenText 完全在浏览器中运行：`App.svelte` 围绕 TipTap 文档模型及其编辑器扩展构建界面。
样式和排版将该模型转换为可编辑的页面；存储层保存本地状态和恢复副本。导入和导出
在同一模型与 ODT、DOCX 之间进行转换，浏览器文件 API 负责保存或下载生成的文件。
格式和排版的细节见[架构文档](../architecture/)（英文）。

共享会话把编辑内容加密后经由中继发送；中继是唯一的服务器部分，只负责转发，不保存任何内容。

## 参与贡献

欢迎贡献——请参阅 [CONTRIBUTING.md](../../CONTRIBUTING.md)（英文）。合并前需要签署
[CLA](../../CLA.md)，每个拉取请求都会自动检查。

### 贡献者

感谢所有通过想法、问题报告、测试和反馈提供帮助的人。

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

同时感谢 Patrick R.

## 许可证

Copyright © 2026 Steffen Becker · 德国制造

[AGPL-3.0](../../LICENSE)，另有依据其第 7 条、关于作者署名和修改版本的附加条款（[NOTICE.md](../../NOTICE.md)）。如果 AGPL 不适合你的用途，可以选择[商业许可证](../../LICENSE.commercial.md)；什么情况下需要它，请看[许可页面](https://edentext.app/license)。
随附的字体和语言数据保留各自的许可证——参见 [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md)。
辅助脚本和 npm 工具采用 MIT 许可证，因此宿主页面无论自身采用何种许可证都可以使用（[NOTICE.md](../../NOTICE.md)）。

*EdenText 是一个独立项目，与 Microsoft 或 The Document Foundation 无关。支持 `.docx`
和 `.odt` 是为了实现互操作性。*

*本文为英文 [README](../../README.md) 的翻译；如有出入，以英文版为准。*

[^1]: 指压缩后的网络传输量：约 1.8 MB 的应用代码，其余为拼写检查器（含浏览器语言对应的
    词典）以及页面显示所需的字体；希腊语和乌克兰语词典分别额外增加约 2.5 MB 和 1.5 MB。
    其他所有内容都在首次需要时获取，并缓存以供离线使用；全部字体、词典和同义词库合计
    约 24 MB，加上英语语法检查约 32 MB。
