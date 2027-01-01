<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Processador de texto completo, diretamente no navegador</strong><br>
  Gratuito · Código aberto · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Licença: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Versão"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Estado: beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Abrir o EdenText</strong></a> · <a href="https://edentext.app/about/">Acerca do EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <b>Português</b> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="O EdenText a editar um boletim em duas colunas, com as funcionalidades assinaladas">
</picture>

---

O EdenText é um processador de texto gratuito e de código aberto que funciona no navegador. Abre e guarda ficheiros Word e OpenDocument e permite escrever em conjunto, em tempo real, através de uma ligação encriptada de ponta a ponta. Não é preciso ter conta, e os documentos ficam no seu computador, a menos que os partilhe. Basta abrir a ligação, ou instalar o EdenText como aplicação e trabalhar offline. Na maioria dos idiomas, a primeira transferência é de cerca de 3 MB; os dicionários e os tipos de letra são carregados quando são precisos[^1]. A interface está disponível em indonésio, alemão, inglês, espanhol, francês, italiano, neerlandês, polaco, português, grego, russo, ucraniano, árabe, persa, japonês, coreano e chinês (simplificado e tradicional).

> [!NOTE]
> O EdenText ainda está em **beta** e em desenvolvimento ativo. Testes e verificações de
> ida e volta confirmam o funcionamento, mas nesta fase não é possível excluir erros, por
> isso guarde cópias de segurança dos documentos importantes. O navegador guarda também as
> três últimas versões do documento aberto, para o caso de este não abrir.
>
> **Encontrou um erro, ou um documento não aparece como devia?**
> [Abra uma issue](https://github.com/stffnb/edentext/issues): cada relato ajuda.
> Interessam-nos sobretudo documentos que no EdenText aparecem de forma diferente do Word,
> do LibreOffice ou do WPS Office: anexe o ficheiro (ou uma cópia reduzida) e ele passa a
> ser um caso de teste.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="O EdenText a editar uma tese: capítulos numerados, fórmulas e um cabeçalho de página">
</picture></a>

## Funcionalidades

- **Paginação a sério** — páginas A4/Carta, margens, cabeçalhos e rodapés, notas de
  rodapé, colunas, numeração de páginas e de linhas, marcas d'água; para livros, margens
  espelhadas e capítulos que começam numa página da direita
- **Abre e guarda `.odt` e `.docx`**, exporta para PDF (também PDF/A), texto simples, Markdown, HTML, RTF e EPUB; também abre `.rtf`, `.txt`, `.md` e `.html`; modelos (`.ott`/`.dotx`) e uma galeria
  de cartas (DIN 5008); ficheiros protegidos por palavra-passe nos dois formatos
- **Compatível com o Word, o LibreOffice e o WPS Office** — os documentos mantêm a
  paginação; testes automáticos de ida e volta e de paginação verificam-no em comparação
  com o LibreOffice
- **Estilos e tipografia** — de parágrafo, de caráter, de tabela e de lista, com herança; numeração
  de capítulos, capitulares e funcionalidades tipográficas OpenType
- **Tabelas** com estilos, ordenação e fórmulas como numa folha de cálculo
- **Imagens e esquema de página** — recortar, girar e ajustar imagens, moldar o texto à sua volta;
  secções com colunas, margens e numeração de páginas próprias
- **Tudo o que uma tese precisa** — índice, legendas, referências cruzadas, citações e
  bibliografia, índice remissivo, campos, fórmulas (LaTeX)
- **Formulários, impressão e acessibilidade** — caixas de verificação, listas pendentes e seletores de
  data que o Word e o LibreOffice reconhecem; pré-visualização da impressão com intervalos de páginas,
  exportação para PDF com marcadores e ligações, verificação de acessibilidade
- **Adapta-se à sua forma de trabalhar** — texto automático com pastas e pesquisa, uma barra de
  acesso rápido e um separador Favoritos com os comandos que escolher, e os seus próprios modelos;
  um painel lateral mantém textos e modelos à mão; um só ficheiro de cópia de segurança
  leva-os, com as suas definições, para outro computador
- **Revisão** — registo de alterações e conversas de comentários em balões na margem,
  comparação e união com outro ficheiro,
  marcações imprimíveis, verificação ortográfica (indonésio, alemão, inglês, espanhol, francês,
  italiano, neerlandês, polaco, português, grego, russo, ucraniano, árabe, persa e coreano), sinónimos (os mesmos idiomas, exceto o neerlandês, o grego, o persa e o coreano),
  verificação gramatical (inglês)
- **Colaboração em tempo real** — várias pessoas editam o mesmo documento ao mesmo tempo
  através de uma ligação: cada uma vê o cursor das outras, há um chat da sessão e uma ligação
  só de leitura para quem deva apenas acompanhar. Com encriptação ponto a ponto, pelo que o
  servidor intermédio não consegue ler o documento. Pronta a usar em edentext.app; uma
  instalação própria requer um servidor de retransmissão (relay); ver [Colaboração](#colaboração)
- **Assistente de IA opcional** — com um fornecedor à escolha ou um modelo local; responde
  a perguntas sobre o documento e edita-o através de alterações registadas. Pode ser desligado;
  os pedidos vão diretamente para o fornecedor, sem passar por um servidor do EdenText
- **Ditado** — o que diz aparece no cursor, através do reconhecimento de voz do navegador
  ou do seu próprio servidor de voz, p. ex. Whisper
- **Private by Design** — os documentos nunca saem do computador e tudo é
  processado localmente; instalado como aplicação, funciona offline. O editor em si não envia nada, a não ser para o fornecedor escolhido quando o assistente de IA está ligado. Numa sessão partilhada, o documento segue encriptado, através do relay, para os outros participantes. Ao ditar, o navegador pode enviar o áudio para o seu serviço de voz. Ao colar a partir de uma página web, as imagens desta são transferidas uma vez dos respetivos servidores e guardadas no documento.
  Os documentos são guardados automaticamente no navegador; em «Documentos recentes» pode
  definir-se que os documentos fechados são apagados no arranque seguinte ou que nem
  chegam a ser guardados. Uma janela privada não deixa rasto depois de fechada
- **Qualquer navegador atual** — no Chrome e no Edge, «Guardar» escreve no ficheiro
  aberto, e no Brave também, depois de ativar `brave://flags/#file-system-access-api`;
  nos outros casos, cada gravação é uma transferência. Para escolher o local, ative nas
  definições do navegador a opção de perguntar onde guardar cada ficheiro

Os pontos em que o navegador impede o EdenText de ficar exatamente igual ao Word ou ao
LibreOffice estão descritos em [Known limitations](../../CHANGELOG.md#known-limitations) (em inglês).

## Galeria

Os documentos destas imagens estão em [`docs/showcase/`](../showcase/) em `.odt` e
`.docx`, prontos a abrir no EdenText, no LibreOffice ou no Word. São gerados por
`scripts/showcase/run.mjs`; as fotografias são da NASA e o livro é de Lewis Carroll,
ambos do domínio público.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Alterações registadas e comentários" width="100%"></a><br><b>Revisão</b> — alterações registadas, conversas de comentários na margem, marca d'água «Rascunho»</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Um livro em página dupla" width="100%"></a><br><b>Livro</b> — A5 com margens espelhadas. Cada capítulo começa numa página da direita, o cabeçalho mostra o título do livro nas páginas da esquerda e o do capítulo nas da direita, e a numeração das páginas começa no primeiro capítulo</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Um boletim em duas colunas" width="100%"></a><br><b>Boletim</b> — colunas, imagens com legenda, uma caixa lateral</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tabelas com fórmulas" width="100%"></a><br><b>Tabelas</b> — estilos de tabela e fórmulas como numa folha de cálculo</td>
</tr>
</table>

## Colaboração

**Ficheiro → Colaborar…** inicia uma sessão para o documento aberto e dá-lhe duas ligações,
uma para editar e outra só de leitura. Quem abrir uma ligação recebe o documento no seu
navegador e vê cada alteração no momento em que acontece. Ninguém precisa de conta nem de
instalar nada.

- Vê onde estão os outros (cursor e seleção, com os respetivos nomes), pode saltar para
  alguém ou segui-lo, mencionar pessoas em comentários e escrever no chat da sessão.
- «Anular» desfaz apenas as suas próprias edições; os comentários e as alterações registadas
  mostram o nome de quem os fez.
- Uma sessão dura enquanto alguém a tiver aberta e admite até seis pessoas, a menos que o
  administrador defina outro limite. Só quem a iniciou guarda o documento; os outros podem
  ficar com uma cópia ao sair.
- Todos os participantes de uma sessão devem usar a mesma versão do EdenText.

**Encriptação.** A chave é a parte da ligação depois de `#`, que um navegador nunca envia a
um servidor. Cada navegador encripta o que envia (AES-GCM), pelo que o relay encaminha dados
que não consegue ler e não guarda nenhum deles. Vê, no entanto, endereços de rede, horas,
tamanhos das mensagens e quantas pessoas partilham uma sessão. Quem tiver a ligação de edição
pode alterar o documento, por isso partilhe-a com o mesmo cuidado que o próprio documento.

**Onde funciona.** As sessões precisam de um servidor de retransmissão (relay), um pequeno
servidor em [`relay/`](../../relay) publicado com cada versão como
`ghcr.io/stffnb/edentext-relay`. O comando «Colaborar» só aparece onde a aplicação encontra um:

- **Kubernetes:** o [chart Helm](../../charts/edentext) executa o relay por predefinição.
- **Docker:** execute a imagem do relay ao lado da imagem da aplicação e defina
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` no contentor da aplicação, que passa então a encaminhar
  `/relay` por si. Há um exemplo de compose em [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (em inglês).
- **Servidor próprio:** execute a imagem do relay (porta 4390) e configure o servidor web que
  está à frente para lhe encaminhar `/relay` no host da aplicação, como WebSocket. A imagem de
  contentor da aplicação procura o relay aí; uma compilação própria faz o mesmo com
  `VITE_COLLAB_RELAY=same-origin npm run build`, e
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` indica um relay noutro host. Os limites do
  relay são variáveis de ambiente, listadas em [`relay/CLAUDE.md`](../../relay/CLAUDE.md)
  (em inglês).
- **Desenvolvimento:** `npm run relay` ao lado de `npm run dev`.

A imagem de contentor da aplicação sem `EDENTEXT_RELAY_UPSTREAM` nem um proxy próprio e o arquivo zip da
versão não oferecem sessões. Em [edentext.app](https://edentext.app) funcionam de imediato, através do relay em
`relay.edentext.app`, mantido pelo responsável do projeto num servidor na
Alemanha (netcup). É o relay de [`relay/`](../../relay)
sem alterações, por isso só reencaminha dados cifrados e não guarda nada deles.

## Aplicação para computador

Cada versão inclui também instaladores para computador, sem assinatura, feitos com Electron:

- **macOS** — `EdenText-<version>-arm64.dmg` (Apple Silicon) ou `EdenText-<version>.dmg` (Intel).
  Arraste a aplicação para a pasta Aplicações. Como não está assinada, abra-a da primeira
  vez com clique direito → Abrir, ou execute `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows** — `EdenText-Setup-<version>.exe`. O SmartScreen avisa que o fabricante é
  desconhecido: Mais informações → Executar mesmo assim.
- **Linux** — `EdenText-<version>.AppImage` (`chmod +x` e depois executar) ou o `.deb`
  (`sudo apt install ./edentext_*.deb`).

A aplicação para computador abre documentos a partir do gestor de ficheiros e guarda as
alterações no mesmo ficheiro, grava PDF diretamente, sem a caixa de diálogo de impressão, e avisa ao
iniciar quando há uma versão mais recente.

## Desenvolvimento

```bash
npm install
npm run dev      # servidor de desenvolvimento com recarregamento automático
npm run relay    # relay de colaboração para sessões partilhadas no servidor de desenvolvimento
npm test         # conjunto de testes
npm run build    # build de produção → dist/
cd desktop && npm install && npm start   # aplicação para computador sobre o mesmo build
```

Feito com Svelte 5, TypeScript, Vite e TipTap 3 (ProseMirror).

## Alojamento próprio

O EdenText não precisa de backend nem guarda nada no servidor; os documentos ficam no
navegador. Para cada versão é publicada uma imagem de contentor (amd64 e arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Em alternativa, cada versão inclui o ficheiro `edentext-<tag>.zip` com a aplicação
compilada; `npm run build` gera os mesmos ficheiros em `dist/`. Qualquer servidor web pode
alojar essa pasta. A imagem de contentor também pode ser criada localmente com
`docker build -t edentext .`.
Para Kubernetes, existe um chart Helm mantido pela comunidade em [`charts/edentext`](../../charts/edentext).
Como configurar o assistente de IA, o ditado e os modelos de documento para todos os utilizadores está em [`docs/self-hosting.md`](../self-hosting.md) (em inglês).

Para atualizar, copie os ficheiros novos por cima dos antigos em vez de esvaziar primeiro
a pasta. Os separadores abertos antes da atualização continuam a carregar os ficheiros da
sua versão até serem recarregados. O servidor deve responder aos ficheiros em falta com
404 e não com `index.html`, para que esses separadores possam pedir para ser recarregados.

Recomendamos disponibilizar o EdenText por HTTPS. Por HTTP simples o editor também
funciona, mas os navegadores desativam então algumas funções: o uso offline, a instalação
como aplicação, guardar diretamente no ficheiro aberto (em vez disso, é transferido) e os
botões de copiar. Em localhost tudo funciona como com HTTPS.

Em [edentext.app](https://edentext.app) há uma versão alojada no GitHub Pages, disponível
livremente para todos (conta as visitas de forma anónima com o GoatCounter, alojado na UE,
sem cookies nem endereços IP guardados; a aplicação para computador, a imagem de
contentor, a transferência da versão e as compilações próprias não contêm qualquer
contador).

## Incorporação

Outra aplicação web pode mostrar o EdenText num iframe e gerir ela própria o documento.
Com `?embed=1`, o editor dispensa a sua própria gestão de ficheiros. O auxiliar `embed.js`,
disponibilizado por cada instância, carrega ficheiros e devolve-os em ODT, DOCX ou PDF; veja
[docs/architecture/embed.md](../../docs/architecture/embed.md).
A aplicação anfitriã pode ainda definir o idioma, o tema e a cor de destaque, e desligar o assistente de IA.
No modo incorporado, o editor
mostra o logótipo do EdenText e o aviso «Powered by EdenText», que os termos da AGPL exigem
manter ([NOTICE.md](../../NOTICE.md)); só a
[licença comercial](../../LICENSE.commercial.md) permite omiti-los.

Para servir o editor a partir do seu próprio servidor, instale os dois pacotes npm.
`@edentext/app` contém o editor já compilado e copia-o para os seus ficheiros estáticos (em
alternativa, há um plugin para o Vite); `@edentext/embed` é o script auxiliar, com um elemento
`<eden-text>` e um componente React.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Arquitetura

```mermaid
flowchart TD
  Browser[Navegador: aplicação local que funciona offline] --> App[Estrutura da aplicação e interface Svelte]
  App --> Editor[Editor TipTap / ProseMirror]
  Editor <--> Document[Documento estruturado e extensões do editor]
  Document --> Layout[Estilos, esquema de página, paginação e molduras]
  Document <--> Storage[localStorage: documentos, definições e cópias de recuperação]
  Document <--> Interchange[Importação/exportação ODT e DOCX]
  Interchange --> Files[APIs de ficheiros do navegador, transferências e modelos]
  Editor --> Tools[Ortografia, gramática, fórmulas e revisão]
  Editor <--> Session[Sessão partilhada: Yjs, cifrada no navegador]
  Session <-.-> Relay[Servidor relay: relay/ ou relay.edentext.app]
  Layout --> Render[Páginas editáveis no navegador]
```

O EdenText funciona inteiramente no navegador: `App.svelte` monta a interface à volta do
modelo de documento do TipTap e das suas extensões. Os estilos e a paginação transformam
esse modelo em páginas editáveis; o armazenamento guarda o estado local e as cópias de
recuperação. A importação e a exportação convertem o mesmo modelo para ODT e DOCX, e as
APIs de ficheiros do navegador guardam ou transferem o resultado. Os detalhes sobre
formatos e paginação estão na [documentação de arquitetura](../architecture/) (em inglês).

Uma sessão partilhada envia as suas alterações cifradas através do relay, a única parte num servidor, que apenas as reencaminha e não guarda nada.

## Contribuir

As contribuições são bem-vindas: veja [CONTRIBUTING.md](../../CONTRIBUTING.md) (em inglês).
Para integrar uma contribuição, é preciso ter assinado o [CLA](../../CLA.md); isso é verificado automaticamente
em cada pull request.

### Colaboradores

Obrigado a todos os que ajudaram com ideias, relatos de erros, testes e comentários.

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

Obrigado também a Patrick R.

## Licença

Copyright © 2026 Steffen Becker · Feito na Alemanha

[AGPL-3.0](../../LICENSE), com termos adicionais ao abrigo da sua secção 7 sobre a atribuição de autoria e as versões modificadas ([NOTICE.md](../../NOTICE.md)). Se a AGPL não servir, há uma [licença comercial](../../LICENSE.commercial.md); a [página de licenças](https://edentext.app/license) explica quando precisa dela.
Os tipos de letra e os dados linguísticos incluídos mantêm as suas próprias licenças: veja
[THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
O script auxiliar e as ferramentas npm estão sob a licença MIT, pelo que uma página anfitriã
pode usá-los seja qual for a sua própria licença ([NOTICE.md](../../NOTICE.md)).

*O EdenText é um projeto independente, sem ligação à Microsoft nem à The Document
Foundation. `.docx` e `.odt` são suportados por razões de interoperabilidade.*

*Esta é uma tradução do [README](../../README.md) em inglês; em caso de divergência, prevalece a versão inglesa.*

[^1]: Transferência comprimida: ~1,8 MB de código da aplicação; o resto é o verificador
    ortográfico com o dicionário do idioma do navegador e os tipos de letra da página
    apresentada. O dicionário grego acrescenta ~2,5 MB e o ucraniano ~1,5 MB. Tudo o resto
    só é transferido quando é preciso e fica guardado para uso offline; todos os tipos de
    letra, dicionários e dicionários de sinónimos juntos ocupam ~24 MB, ou ~32 MB com a verificação
    gramatical de inglês.
