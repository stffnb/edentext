<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Procesador de textos completo, directamente en el navegador</strong><br>
  Gratuito · Código abierto · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Licencia: AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Versión"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Estado: beta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Abrir EdenText</strong></a> · <a href="https://edentext.app/about/">Acerca de EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <b>Español</b> · <a href="README.fr.md">Français</a> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="EdenText editando un boletín a dos columnas, con sus funciones señaladas">
</picture>

---

EdenText es un procesador de textos gratuito y de código abierto que funciona en el navegador. Abre y guarda archivos de Word y OpenDocument, y permite escribir con otras personas en tiempo real mediante un enlace cifrado de extremo a extremo. No hace falta ninguna cuenta, y tus documentos se quedan en tu equipo a menos que los compartas. Basta con abrir el enlace, o instalar EdenText como app y usarlo sin conexión. En la mayoría de los idiomas, la primera descarga ocupa unos 3 MB; los diccionarios y los tipos de letra se cargan cuando hacen falta[^1]. La interfaz está disponible en indonesio, alemán, inglés, español, francés, italiano, neerlandés, polaco, portugués, griego, ruso, ucraniano, árabe, persa, japonés, coreano y chino (simplificado y tradicional).

> [!NOTE]
> EdenText todavía está en **beta** y en pleno desarrollo. Las pruebas y las
> comprobaciones de ida y vuelta verifican su funcionamiento. Aun así, en esta fase no se
> pueden descartar errores, así que guarda copias de los documentos importantes. Además, el navegador
> conserva las tres últimas versiones del documento abierto por si alguna vez no se
> puede cargar.
>
> **¿Has encontrado un error o un documento que no se ve como debería?**
> [Abre un issue](https://github.com/stffnb/edentext/issues): cada aviso ayuda. Nos
> interesan sobre todo los documentos que EdenText muestra de forma distinta a Word,
> LibreOffice o WPS Office: adjunta el archivo (o una copia reducida) y se convertirá en
> un caso de prueba.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="EdenText editando una tesis: capítulos numerados, fórmulas y un encabezado">
</picture></a>

## Funciones

- **Maquetación de página de verdad**: páginas A4/Carta, márgenes, encabezados y pies de
  página, notas al pie, columnas, numeración de páginas y de líneas, marcas de agua; para
  libros, márgenes simétricos y capítulos que empiezan en página derecha
- **Abre y guarda `.odt` y `.docx`**, exporta a PDF (también PDF/A), texto sin formato, Markdown, HTML, RTF y EPUB; también abre `.rtf`, `.txt`, `.md` y `.html`; plantillas (`.ott`/`.dotx`) y una
  galería de cartas (DIN 5008); archivos protegidos con contraseña en ambos formatos
- **Compatible con Word, LibreOffice y WPS Office**: los documentos conservan su
  maquetación; pruebas automáticas de ida y vuelta y de maquetación lo comprueban frente a
  LibreOffice
- **Estilos y tipografía**: de párrafo, de carácter, de tabla y de lista, con herencia; numeración de
  capítulos, letras capitales y características tipográficas OpenType
- **Tablas** con estilos, ordenación y fórmulas como en una hoja de cálculo
- **Imágenes y diseño de página**: recortar, girar y ajustar imágenes, y hacer que el texto las rodee;
  secciones con sus propias columnas, márgenes y numeración de páginas
- **Todo lo que necesita una tesis**: tabla de contenido, leyendas, referencias cruzadas,
  citas y bibliografía, índice alfabético, campos, fórmulas (LaTeX)
- **Formularios, impresión y accesibilidad**: casillas, listas desplegables y selectores de fecha que
  Word y LibreOffice entienden; vista previa de impresión con intervalos de páginas, exportación a PDF
  con marcadores y enlaces, y una comprobación de accesibilidad
- **Se adapta a tu forma de trabajar**: texto automático con carpetas y búsqueda, una barra de
  acceso rápido y una pestaña Favoritos con los comandos que elijas, y tus propias plantillas;
  un panel lateral mantiene los textos y las plantillas a la vista; una copia de seguridad en un
  solo archivo los lleva, junto con tu configuración, a otro equipo
- **Herramientas de revisión**: control de cambios e hilos de comentarios en globos al
  margen, comparación y combinación con otro archivo, marcas imprimibles, corrector ortográfico (indonesio, alemán, inglés, español, francés,
  italiano, neerlandés, polaco, portugués, griego, ruso, ucraniano, árabe, persa y coreano), sinónimos (los mismos idiomas salvo el neerlandés, el griego, el persa y el coreano), corrector
  gramatical (inglés)
- **Colaboración en tiempo real**: varias personas editan a la vez el mismo documento a
  través de un enlace: cada una ve el cursor de las demás, hay un chat de la sesión y un enlace
  de solo lectura para quien solo deba seguir los cambios. Cifrado de extremo a extremo, así
  que el servidor intermedio no puede leer el documento. Lista para usar en edentext.app; una
  instalación propia necesita un servidor relay (ver [Colaboración](#colaboración))
- **Asistente de IA opcional**: con tu propio proveedor o un modelo local; responde
  preguntas sobre el documento y lo edita con control de cambios. Se puede desactivar;
  las solicitudes van directamente al proveedor, sin pasar por ningún servidor de EdenText
- **Dictado**: lo que dices aparece en el cursor, mediante el reconocimiento de voz del
  navegador o tu propio servidor de voz, p. ej. Whisper
- **Privacidad desde el diseño**: tus documentos nunca salen de tu equipo y todo se
  procesa en local; funciona sin conexión como app instalable. El editor no envía nada, salvo al proveedor elegido si activas el asistente de IA. En una sesión compartida, el documento viaja cifrado a través del relay hasta los demás participantes. Al dictar, el navegador puede enviar el audio a su servicio de voz. Al pegar desde una página web, sus imágenes se descargan una vez de sus servidores y se guardan en el documento. Los documentos se
  guardan automáticamente en el navegador; en «Documentos recientes» se puede elegir que
  los documentos cerrados se borren en el siguiente inicio o que no se guarden. Una
  ventana privada no deja rastro al cerrarla
- **Cualquier navegador actual**: en Chrome y Edge, «Guardar» escribe en el archivo
  abierto, y en Brave también una vez activado `brave://flags/#file-system-access-api`;
  en los demás casos cada guardado es una descarga. Para elegir la ubicación, activa en
  los ajustes del navegador que pregunte dónde guardar cada descarga

Los casos en que el navegador impide que EdenText coincida exactamente con Word o
LibreOffice se describen en [Known limitations](../../CHANGELOG.md#known-limitations) (en inglés).

## Galería

Los documentos de estas imágenes están en [`docs/showcase/`](../showcase/) en `.odt` y
`.docx`, listos para abrir en EdenText, LibreOffice o Word. Los genera
`scripts/showcase/run.mjs`; las fotografías son de la NASA y el libro es de Lewis Carroll,
ambos de dominio público.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Control de cambios y comentarios" width="100%"></a><br><b>Revisión</b>: control de cambios, hilos de comentarios al margen, una marca de agua de borrador</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Un libro a doble página" width="100%"></a><br><b>Libro</b>: A5 con márgenes simétricos. Cada capítulo empieza en una página derecha, el encabezado muestra el título del libro en las páginas izquierdas y el del capítulo en las derechas, y la numeración empieza en el primer capítulo</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Un boletín a dos columnas" width="100%"></a><br><b>Boletín</b>: columnas, imágenes con leyenda, un recuadro lateral</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tablas con fórmulas" width="100%"></a><br><b>Tablas</b>: estilos de tabla y fórmulas como en una hoja de cálculo</td>
</tr>
</table>

## Colaboración

**Archivo → Colaborar…** inicia una sesión para el documento abierto y te da dos enlaces: uno
para editar y otro de solo lectura. Quien abre un enlace recibe el documento en su navegador
y ve cada cambio en el momento en que se produce. Nadie necesita una cuenta ni instalar nada.

- Ves dónde están los demás (cursor y selección, con su nombre), puedes saltar hasta alguien o
  seguirlo, mencionar a otras personas en comentarios y escribir en el chat de la sesión.
- «Deshacer» solo revierte tus propios cambios; los comentarios y los cambios registrados
  llevan el nombre de su autor.
- Una sesión dura mientras alguien la tenga abierta y admite hasta seis personas, salvo que
  el administrador fije otro límite. Solo quien la inició guarda el documento; los demás
  pueden quedarse con una copia al salir.
- Todos los participantes de una sesión deberían usar la misma versión de EdenText.

**Cifrado.** La clave es la parte del enlace que va tras `#`, que un navegador nunca envía a
ningún servidor. Cada navegador cifra lo que envía (AES-GCM), de modo que el relay transmite
datos que no puede leer y no guarda nada. Lo que sí ve son direcciones de red, horas, tamaños
de los mensajes y cuántas personas comparten una sesión. Quien tenga el enlace para editar
puede cambiar el documento, así que compártelo con el mismo cuidado que el propio documento.

**Dónde funciona.** Las sesiones necesitan un relay, un pequeño servidor que está en
[`relay/`](../../relay) y se publica con cada versión como `ghcr.io/stffnb/edentext-relay`.
La orden «Colaborar» solo aparece donde la app encuentra uno:

- **Kubernetes:** el [chart de Helm](../../charts/edentext) ejecuta el relay de forma
  predeterminada.
- **Docker:** ejecuta la imagen del relay junto a la de la app y define
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` en el contenedor de la app, que entonces le pasa
  `/relay` por su cuenta. Hay un ejemplo de compose en [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (en inglés).
- **Servidor propio:** ejecuta la imagen del relay (puerto 4390) y haz que el servidor web que
  tiene delante le pase `/relay` en el host de la app, como WebSocket. La imagen de contenedor
  de la app busca ahí el relay; una compilación propia lo hace con
  `VITE_COLLAB_RELAY=same-origin npm run build`, y
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` indica un relay en otro host. Los límites
  del relay son variables de entorno, enumeradas en [`relay/CLAUDE.md`](../../relay/CLAUDE.md)
  (en inglés).
- **Desarrollo:** `npm run relay` junto a `npm run dev`.

La imagen de contenedor de la app sin `EDENTEXT_RELAY_UPSTREAM` ni un proxy propio y el archivo zip de cada
versión no ofrecen sesiones. En [edentext.app](https://edentext.app) funcionan sin más, a través del relay en
`relay.edentext.app`, que gestiona el mantenedor del proyecto en un servidor en
Alemania (netcup). Es el relay de [`relay/`](../../relay)
sin cambios, así que solo reenvía datos cifrados y no guarda nada de ellos.

## Aplicación de escritorio

Cada versión incluye además instaladores de escritorio sin firmar, creados con Electron:

- **macOS**: `EdenText-<version>-arm64.dmg` (Apple Silicon) o `EdenText-<version>.dmg` (Intel).
  Arrastra la app a Aplicaciones. Como no está firmada, ábrela la primera vez con clic
  derecho → Abrir, o ejecuta `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows**: `EdenText-Setup-<version>.exe`. SmartScreen avisa de un editor
  desconocido: Más información → Ejecutar de todas formas.
- **Linux**: `EdenText-<version>.AppImage` (`chmod +x` y luego ejecútalo) o el `.deb`
  (`sudo apt install ./edentext_*.deb`).

La app de escritorio abre documentos desde el gestor de archivos y guarda los cambios en
el mismo archivo, escribe PDF directamente sin el diálogo de impresión y avisa al
iniciarse cuando hay una versión más reciente.

## Desarrollo

```bash
npm install
npm run dev      # servidor de desarrollo con recarga en caliente
npm run relay    # relay de colaboración para sesiones compartidas en el servidor de desarrollo
npm test         # suite de pruebas
npm run build    # compilación de producción → dist/
cd desktop && npm install && npm start   # app de escritorio sobre la misma compilación
```

Creado con Svelte 5, TypeScript, Vite y TipTap 3 (ProseMirror).

## Autoalojamiento

EdenText no necesita backend ni guarda nada en el servidor; los documentos se quedan en el
navegador. Con cada versión se publica una imagen de contenedor (amd64 y arm64):

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Como alternativa, cada versión incluye el archivo `edentext-<tag>.zip` con la app
compilada; `npm run build` genera los mismos archivos en `dist/`. Cualquier servidor web
puede alojar esa carpeta. La imagen de contenedor también se puede crear en local con
`docker build -t edentext .`.
Para Kubernetes hay un chart de Helm mantenido por la comunidad en [`charts/edentext`](../../charts/edentext).
Cómo configurar el asistente de IA, el dictado y las plantillas de documento para todos los usuarios se explica en [`docs/self-hosting.md`](../self-hosting.md) (en inglés).

Para actualizar, copia los archivos nuevos sobre los antiguos en lugar de vaciar antes la
carpeta. Las pestañas abiertas antes de la actualización siguen cargando los archivos de
su versión hasta que se recargan. El servidor debe responder a los archivos que faltan con
404 y no con `index.html`, para que esas pestañas puedan pedir la recarga.

Recomendamos servir EdenText por HTTPS. Por HTTP simple el editor también funciona, pero
los navegadores desactivan entonces algunas funciones: el uso sin conexión, la instalación
como app, guardar directamente en el archivo abierto (en su lugar se descarga) y los
botones de copiar. En localhost todo funciona igual que con HTTPS.

En [edentext.app](https://edentext.app) hay una versión alojada en GitHub Pages,
disponible libremente para todo el mundo (cuenta las visitas de forma anónima con
GoatCounter, alojado en la UE, sin cookies ni direcciones IP guardadas; la app de
escritorio, la imagen de contenedor, la descarga de cada versión y las compilaciones
propias no incluyen ningún contador).

## Integración

Otra aplicación web puede mostrar EdenText en un iframe y gestionar ella misma el documento.
Con `?embed=1` el editor prescinde de su propia gestión de archivos. El script auxiliar `embed.js`,
servido por cada instancia, carga archivos en el editor y los recupera como ODT, DOCX o PDF; consulta
[docs/architecture/embed.md](../../docs/architecture/embed.md).
La aplicación anfitriona también puede fijar el idioma, el tema y el color de énfasis, y desactivar el asistente de IA.
En modo integrado el editor
muestra el logotipo de EdenText y el aviso «Powered by EdenText», que los términos de la AGPL
exigen conservar ([NOTICE.md](../../NOTICE.md)); solo la
[licencia comercial](../../LICENSE.commercial.md) permite omitirlos.

Para servir el editor desde tu propio servidor, instala los dos paquetes de npm.
`@edentext/app` contiene el editor ya compilado y lo copia a tus archivos estáticos (o lo hace
un plugin de Vite); `@edentext/embed` es el script auxiliar, con un elemento `<eden-text>` y un
componente de React.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Arquitectura

```mermaid
flowchart TD
  Browser[Navegador: app local que funciona sin conexión] --> App[Estructura de la app e interfaz en Svelte]
  App --> Editor[Editor TipTap / ProseMirror]
  Editor <--> Document[Documento estructurado y extensiones del editor]
  Document --> Layout[Estilos, maquetación, paginación y marcos]
  Document <--> Storage[localStorage: documentos, ajustes y copias de recuperación]
  Document <--> Interchange[Importación/exportación ODT y DOCX]
  Interchange --> Files[API de archivos del navegador, descargas y plantillas]
  Editor --> Tools[Ortografía, gramática, fórmulas y revisión]
  Editor <--> Session[Sesión compartida: Yjs, cifrada en el navegador]
  Session <-.-> Relay[Servidor relay: relay/ o relay.edentext.app]
  Layout --> Render[Páginas editables en el navegador]
```

EdenText funciona por completo en el navegador: `App.svelte` compone la interfaz en torno
al modelo de documento de TipTap y sus extensiones. Los estilos y la maquetación convierten
ese modelo en páginas editables; el almacenamiento guarda el estado local y las copias de
recuperación. La importación y la exportación traducen ese mismo modelo a ODT y DOCX, y las
API de archivos del navegador guardan o descargan los archivos resultantes. Los detalles
sobre formatos y maquetación están en la [documentación de arquitectura](../architecture/) (en inglés).

Una sesión compartida envía sus cambios cifrados a través del relay, la única parte en un servidor, que solo los reenvía y no guarda nada.

## Contribuir

Las contribuciones son bienvenidas: consulta [CONTRIBUTING.md](../../CONTRIBUTING.md) (en
inglés). Para fusionar hace falta haber firmado el [CLA](../../CLA.md), algo que se comprueba
automáticamente en cada pull request.

### Colaboradores

Gracias a todas las personas que han ayudado con ideas, informes de errores, pruebas y
comentarios.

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

Gracias también a Patrick R.

## Licencia

Copyright © 2026 Steffen Becker · Hecho en Alemania

[AGPL-3.0](../../LICENSE), con términos adicionales según su sección 7 sobre la atribución de autoría y las versiones modificadas ([NOTICE.md](../../NOTICE.md)). Si la AGPL no encaja, hay una [licencia comercial](../../LICENSE.commercial.md); la [página de licencias](https://edentext.app/license) explica cuándo la necesitas. Los tipos de letra y los datos lingüísticos incluidos conservan
sus propias licencias: consulta [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
El script auxiliar y las herramientas de npm están bajo la licencia MIT, así que una página
anfitriona puede usarlos sea cual sea su propia licencia ([NOTICE.md](../../NOTICE.md)).

*EdenText es un proyecto independiente, sin relación con Microsoft ni con The Document
Foundation. `.docx` y `.odt` se admiten por interoperabilidad.*

*Esta es una traducción del [README](../../README.md) en inglés; en caso de discrepancia, prevalece la versión inglesa.*

[^1]: Transferencia por red, comprimida: ~1,8 MB de código de la app; el resto es el
    corrector ortográfico con el diccionario del idioma del navegador y los tipos de letra
    que muestra una página. Los diccionarios de griego y ucraniano añaden ~2,5 y ~1,5 MB.
    Todo lo demás se descarga cuando hace falta y se conserva para usarlo sin conexión;
    todos los tipos de letra, diccionarios y diccionarios de sinónimos juntos suman ~24 MB, o ~32 MB con el
    corrector gramatical de inglés.
