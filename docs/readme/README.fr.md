<p align="center">
  <img src="../../public/favicon.svg" width="80" alt="">
</p>

<h1 align="center">
  <img src="../../public/EdenText.png" height="40" alt="EdenText">
</h1>

<p align="center">
  <strong>Traitement de texte complet, directement dans le navigateur</strong><br>
  Gratuit · Open source · Private by Design
</p>

<p align="center">
  <a href="https://github.com/stffnb/edentext/actions/workflows/ci.yml"><img src="https://github.com/stffnb/edentext/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-blue" alt="Licence : AGPL-3.0"></a>
  <a href="../../CHANGELOG.md"><img src="https://img.shields.io/github/package-json/v/stffnb/edentext" alt="Version"></a>
  <img src="https://img.shields.io/badge/status-beta-orange" alt="Statut : bêta">
</p>

<p align="center">
  <a href="https://edentext.app"><strong>▶ Ouvrir EdenText</strong></a> · <a href="https://edentext.app/about/">À propos d’EdenText</a>
</p>

<p align="center">
  <a href="README.id.md">Bahasa Indonesia</a> · <a href="README.de.md">Deutsch</a> · <a href="../../README.md">English</a> · <a href="README.es.md">Español</a> · <b>Français</b> · <a href="README.it.md">Italiano</a> · <a href="README.nl.md">Nederlands</a> · <a href="README.pl.md">Polski</a> · <a href="README.pt.md">Português</a> · <a href="README.el.md">Ελληνικά</a> · <a href="README.ru.md">Русский</a> · <a href="README.uk.md">Українська</a> · <a href="README.ar.md">العربية</a> · <a href="README.fa.md">فارسی</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.zh-CN.md">简体中文</a> · <a href="README.zh-TW.md">繁體中文</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="../hero-dark.webp">
  <img src="../hero-light.webp" alt="Une lettre d’information sur deux colonnes en cours d’édition dans EdenText, avec ses fonctionnalités annotées">
</picture>

---

EdenText est un traitement de texte gratuit et open source qui s’utilise dans le navigateur. Il ouvre et enregistre les fichiers Word et OpenDocument, et permet d’écrire à plusieurs en temps réel grâce à un lien chiffré de bout en bout. Aucun compte n’est nécessaire, et vos documents restent sur votre ordinateur tant que vous ne les partagez pas. Il suffit d’ouvrir le lien, ou d’installer EdenText comme application pour l’utiliser hors ligne. Pour la plupart des langues, le premier téléchargement fait environ 3 Mo ; les dictionnaires et les polices sont chargés au besoin[^1]. L’interface est disponible en indonésien, allemand, anglais, espagnol, français, italien, néerlandais, polonais, portugais, grec, russe, ukrainien, arabe, persan, japonais, coréen et chinois (simplifié et traditionnel).

> [!NOTE]
> EdenText est encore en **bêta** et en développement actif. Des tests et des
> contrôles d’aller-retour en vérifient le bon fonctionnement ; des bugs restent néanmoins
> possibles à ce stade, alors gardez des sauvegardes de vos documents importants. Le navigateur
> conserve aussi les trois dernières versions du document ouvert, au cas où il ne se
> chargerait plus.
>
> **Un bug, ou un document qui s’affiche mal ?** Merci
> d’[ouvrir une issue](https://github.com/stffnb/edentext/issues) : chaque signalement compte.
> Les documents qui s’affichent autrement dans EdenText que dans Word, LibreOffice ou WPS
> Office nous intéressent particulièrement : joignez le fichier (ou une copie allégée) et
> il deviendra un cas de test.

<a href="https://edentext.app"><picture>
  <source media="(prefers-color-scheme: dark)" srcset="../showcase/thesis-dark.png">
  <img src="../showcase/thesis.png" alt="Une thèse en cours d’édition dans EdenText : chapitres numérotés, formules et en-tête de page">
</picture></a>

## Fonctionnalités

- **Une vraie mise en page** – pages A4/Letter, marges, en-têtes et pieds de page, notes
  de bas de page, colonnes, numérotation des pages et des lignes, filigranes ; pour les
  livres, marges en vis-à-vis et chapitres qui commencent sur une page de droite
- **Ouvre et enregistre `.odt` et `.docx`**, exporte en PDF (aussi PDF/A), texte brut, Markdown, HTML, RTF et EPUB ; ouvre aussi `.rtf`, `.txt`, `.md` et `.html` ; modèles (`.ott`/`.dotx`) et
  galerie de lettres (DIN 5008) ; fichiers protégés par mot de passe dans les deux formats
- **Compatible avec Word, LibreOffice et WPS Office** – les documents gardent leur mise en
  page ; des tests automatisés d’aller-retour et de mise en page le vérifient par rapport
  à LibreOffice
- **Styles et typographie** – styles de paragraphe, de caractère, de tableau et de liste avec héritage,
  numérotation des chapitres, lettrines et fonctionnalités de police OpenType
- **Tableaux** avec styles, tri et formules façon tableur
- **Images et mise en page** – rogner, faire pivoter et ajuster les images, les habiller de texte ;
  sections avec leurs propres colonnes, marges et numérotation des pages
- **Tout ce qu’il faut pour un mémoire ou une thèse** – table des matières, légendes,
  renvois, citations et bibliographie, index alphabétique, champs, formules (LaTeX)
- **Formulaires, impression et accessibilité** – cases à cocher, listes déroulantes et sélecteurs de
  date que Word et LibreOffice comprennent ; aperçu avant impression avec choix des pages, export PDF
  avec signets et liens, vérification de l’accessibilité
- **S’adapte à votre façon de travailler** – AutoTexte avec dossiers et recherche, barre d’outils
  Accès rapide et onglet Favoris avec les commandes de votre choix, et vos propres modèles ;
  un volet latéral garde textes et modèles à portée de main ; un fichier de sauvegarde les emporte
  avec vos paramètres sur un autre ordinateur
- **Outils de révision** – suivi des modifications et fils de commentaires dans des bulles
  en marge, comparaison et fusion avec un autre fichier, marques de révision imprimables,
  vérification orthographique (indonésien, allemand, anglais, espagnol, français, italien,
  néerlandais, polonais, portugais, grec, russe, ukrainien, arabe, persan et coréen), synonymes (toutes ces langues sauf le néerlandais, le grec, le persan et le coréen), vérification
  grammaticale (anglais)
- **Collaboration en temps réel** – plusieurs personnes modifient le même document en même
  temps grâce à un lien : chacun voit le curseur des autres, avec une discussion de la session
  et un lien en lecture seule pour ceux qui doivent seulement suivre. Chiffrée de bout en bout :
  le serveur intermédiaire ne peut pas lire le document. Prête à l’emploi sur edentext.app ; une
  installation à vous nécessite un serveur relais, voir [Collaboration](#collaboration)
- **Assistant IA facultatif** – avec le fournisseur de votre choix ou un modèle local ; il
  répond aux questions sur le document et le modifie sous forme de modifications suivies. Il
  peut être désactivé ; les requêtes vont directement au fournisseur, sans passer par
  un serveur EdenText
- **Dictée** – ce que vous dites s’affiche au curseur, grâce à la reconnaissance vocale du
  navigateur ou à votre propre serveur vocal, par ex. Whisper
- **Private by Design** – vos documents ne quittent jamais votre
  ordinateur, tout est traité en local ; fonctionne hors ligne comme application
  installable. L’éditeur n’envoie rien, sauf si vous activez l’assistant IA, qui
  transmet alors au fournisseur que vous avez choisi. Une session partagée transmet le document, chiffré, aux autres participants via le relais. Pour la dictée, le navigateur peut envoyer le son à son service vocal. Lors d’un collage depuis une page web, ses images sont téléchargées une fois depuis leurs serveurs et enregistrées dans le document. Les documents sont enregistrés automatiquement dans le
  navigateur ; dans « Documents récents », on peut choisir de supprimer les documents
  fermés au démarrage suivant ou de ne pas les enregistrer du tout. Une fenêtre de
  navigation privée ne laisse aucune trace une fois fermée
- **Tous les navigateurs actuels** – dans Chrome et Edge, « Enregistrer » écrit dans le
  fichier ouvert, et Brave aussi une fois `brave://flags/#file-system-access-api` activé ;
  sinon, chaque enregistrement est un téléchargement : activez alors « Toujours demander
  où enregistrer les fichiers » dans les paramètres du navigateur pour choisir
  l’emplacement

Les cas où le navigateur empêche EdenText de reproduire exactement Word ou LibreOffice sont
décrits dans [Known limitations](../../CHANGELOG.md#known-limitations) (en anglais).

## Galerie

Les documents à l’origine de ces images se trouvent dans [`docs/showcase/`](../showcase/) en
`.odt` et `.docx`, prêts à être ouverts dans EdenText, LibreOffice ou Word. Ils sont générés
par `scripts/showcase/run.mjs` ; les photos viennent de la NASA et le livre est de Lewis
Carroll, tous deux dans le domaine public.

<table>
<tr>
<td width="50%" valign="top"><a href="../showcase/thesis-review.png"><img src="../showcase/thesis-review.png" alt="Suivi des modifications et commentaires" width="100%"></a><br><b>Révision</b> – suivi des modifications, fils de commentaires en marge, filigrane « brouillon »</td>
<td width="50%" valign="top"><a href="../showcase/book-spread.png"><img src="../showcase/book-spread.png" alt="Un livre en double page" width="100%"></a><br><b>Livre</b> – A5 avec marges en miroir. Chaque chapitre commence sur une page de droite, l’en-tête affiche le titre du livre sur les pages de gauche et celui du chapitre sur les pages de droite, et la numérotation des pages commence au premier chapitre</td>
</tr>
<tr>
<td width="50%" valign="top"><a href="../showcase/newsletter.png"><img src="../showcase/newsletter.png" alt="Une lettre d’information sur deux colonnes" width="100%"></a><br><b>Lettre d’information</b> – colonnes, images légendées, encadré latéral</td>
<td width="50%" valign="top"><a href="../showcase/newsletter-tables.png"><img src="../showcase/newsletter-tables.png" alt="Tableaux avec formules" width="100%"></a><br><b>Tableaux</b> – styles de tableau et formules façon tableur</td>
</tr>
</table>

## Collaboration

**Fichier → Collaborer…** démarre une session pour le document ouvert et vous donne deux
liens, l’un pour modifier, l’autre en lecture seule. Quiconque ouvre un lien reçoit le
document dans son navigateur et voit chaque modification au moment où elle se produit.
Personne n’a besoin de compte ni d’installation.

- Vous voyez où se trouvent les autres (curseur et sélection, avec leur nom), pouvez rejoindre
  quelqu’un ou le suivre, mentionner des personnes dans les commentaires et écrire dans la
  discussion de la session.
- « Annuler » ne reprend que vos propres modifications ; les commentaires et les
  modifications suivies portent le nom de leur auteur.
- Une session dure tant que quelqu’un la garde ouverte et accueille jusqu’à six personnes,
  sauf si l’administrateur fixe une autre limite. Seule la personne qui l’a démarrée
  enregistre le document ; les autres peuvent en garder une copie en partant.
- Tous les participants d’une session devraient utiliser la même version d’EdenText.

**Chiffrement.** La clé est la partie du lien après `#`, qu’un navigateur n’envoie jamais à
un serveur. Chaque navigateur chiffre ce qu’il envoie (AES-GCM) : le relais transmet donc
des données qu’il ne peut pas lire, et n’en conserve aucune. Il voit en revanche les
adresses réseau, les horaires, la taille des messages et le nombre de personnes dans une
session. Quiconque possède le lien de modification peut changer le document : transmettez-le
donc avec autant de soin que le document lui-même.

**Où cela fonctionne.** Les sessions ont besoin d’un relais, un petit serveur situé dans
[`relay/`](../../relay) et publié à chaque version sous le nom `ghcr.io/stffnb/edentext-relay`.
La commande « Collaborer » n’apparaît que là où l’application en trouve un :

- **Kubernetes :** le [chart Helm](../../charts/edentext) fait tourner le relais par défaut.
- **Docker :** lancez l’image du relais à côté de celle de l’application et définissez
  `EDENTEXT_RELAY_UPSTREAM=http://relay:4390` dans le conteneur de l’application, qui lui transmet
  alors lui-même `/relay`. Un exemple compose se trouve dans [`docs/self-hosting.md#collaboration`](../self-hosting.md#collaboration) (en anglais).
- **Votre propre serveur :** lancez l’image du relais (port 4390) et configurez le serveur web
  placé devant pour qu’il lui transmette `/relay` sur l’hôte de l’application, en WebSocket.
  L’image de conteneur de l’application cherche le relais à cet endroit ; une version compilée
  soi-même aussi, avec `VITE_COLLAB_RELAY=same-origin npm run build`, tandis que
  `VITE_COLLAB_RELAY=wss://relay.example.org/relay` désigne un relais sur un autre hôte. Les
  limites du relais sont des variables d’environnement, listées dans
  [`relay/CLAUDE.md`](../../relay/CLAUDE.md) (en anglais).
- **Développement :** `npm run relay` à côté de `npm run dev`.

L’image de conteneur de l’application sans `EDENTEXT_RELAY_UPSTREAM` ni votre propre proxy et l’archive de
version ne proposent pas de sessions. Sur [edentext.app](https://edentext.app), elles fonctionnent d’emblée, via le relais
`relay.edentext.app`, géré par le mainteneur du projet sur un serveur en
Allemagne (netcup). C’est le relais de [`relay/`](../../relay)
sans modification : il ne transmet que des données chiffrées et n’en garde rien.

## Application de bureau

Chaque version s’accompagne aussi d’installateurs non signés pour ordinateur, créés avec Electron :

- **macOS** – `EdenText-<version>-arm64.dmg` (Apple Silicon) ou `EdenText-<version>.dmg` (Intel).
  Glissez l’application dans Applications. Comme elle n’est pas signée, ouvrez-la la première
  fois par clic droit → Ouvrir, ou exécutez `xattr -d com.apple.quarantine /Applications/EdenText.app`.
- **Windows** – `EdenText-Setup-<version>.exe`. SmartScreen signale un éditeur inconnu :
  Informations complémentaires → Exécuter quand même.
- **Linux** – `EdenText-<version>.AppImage` (`chmod +x`, puis lancez-le) ou le `.deb`
  (`sudo apt install ./edentext_*.deb`).

L’application de bureau ouvre les documents depuis le gestionnaire de fichiers et
enregistre les modifications directement dans le même fichier, écrit les PDF sans passer par
la boîte de dialogue d’impression et signale au démarrage lorsqu’une version plus récente est
disponible.

## Développement

```bash
npm install
npm run dev      # serveur de développement avec rechargement à chaud
npm run relay    # relais de collaboration pour les sessions partagées sur le serveur de développement
npm test         # suite de tests
npm run build    # build de production → dist/
cd desktop && npm install && npm start   # application de bureau sur le même build
```

Développé avec Svelte 5, TypeScript, Vite et TipTap 3 (ProseMirror).

## Auto-hébergement

EdenText n’a pas besoin de backend et ne stocke rien sur le serveur ; les documents
restent dans le navigateur. Une image de conteneur est publiée pour chaque version (amd64
et arm64) :

```bash
docker run -p 8080:80 ghcr.io/stffnb/edentext
```

Sinon, chaque version contient le fichier `edentext-<tag>.zip` avec l’application
compilée ; `npm run build` produit les mêmes fichiers dans `dist/`. N’importe quel serveur web peut
héberger ce dossier. L’image de conteneur peut aussi être construite localement avec
`docker build -t edentext .`.
Pour Kubernetes, un chart Helm maintenu par la communauté se trouve dans [`charts/edentext`](../../charts/edentext).
Pour configurer l’assistant IA, la dictée et les modèles de document pour tous les utilisateurs, voir [`docs/self-hosting.md`](../self-hosting.md) (en anglais).

Pour une mise à jour, copiez les nouveaux fichiers par-dessus les anciens au lieu de vider
d’abord le dossier. Les onglets ouverts avant la mise à jour continuent de charger les
fichiers de leur version jusqu’à ce qu’ils soient rechargés. Le serveur doit répondre aux
requêtes de fichiers manquants par une erreur 404 et non par `index.html`, afin que ces onglets
puissent demander à être rechargés.

Nous recommandons de servir EdenText en HTTPS. En HTTP simple, l’éditeur fonctionne aussi,
mais les navigateurs désactivent alors certaines fonctions : l’usage hors ligne,
l’installation comme application, l’enregistrement direct dans le fichier ouvert (il est
téléchargé à la place) et les boutons de copie. Sur localhost, tout fonctionne comme en
HTTPS.

Une version hébergée sur GitHub Pages est librement accessible à tous sur
[edentext.app](https://edentext.app) (elle compte les visites de façon anonyme avec
GoatCounter, hébergé dans l’UE, sans cookies ni adresses IP enregistrées ; l’application
de bureau, l’image de conteneur, l’archive de version et les versions compilées soi-même
ne contiennent aucun compteur).

## Intégration

Une autre application web peut afficher EdenText dans un iframe et gérer elle-même le document.
Avec `?embed=1`, l’éditeur masque sa propre gestion des fichiers. Le module `embed.js`, servi
par chaque instance, y charge des fichiers et les récupère en ODT, DOCX ou PDF ; voir
[docs/architecture/embed.md](../../docs/architecture/embed.md).
L’application hôte peut aussi choisir la langue, le thème et la couleur d’accentuation, et désactiver l’assistant IA.
En mode intégré, l’éditeur
affiche le logo EdenText et la mention « Powered by EdenText », que les conditions de l’AGPL
obligent à conserver ([NOTICE.md](../../NOTICE.md)) ; seule la
[licence commerciale](../../LICENSE.commercial.md) permet de les omettre.

Pour servir l’éditeur depuis votre propre serveur, installez les deux paquets npm.
`@edentext/app` contient l’éditeur déjà compilé et le copie dans vos fichiers statiques (un
plugin Vite peut aussi s’en charger) ; `@edentext/embed` est le script d’aide, avec un élément
`<eden-text>` et un composant React.

```sh
npm install @edentext/app @edentext/embed
npx edentext-copy public/edentext --languages en,de
```

## Architecture

```mermaid
flowchart TD
  Browser[Navigateur : application locale, utilisable hors ligne] --> App[Coque de l’application et interface Svelte]
  App --> Editor[Éditeur TipTap / ProseMirror]
  Editor <--> Document[Document structuré et extensions de l’éditeur]
  Document --> Layout[Styles, mise en page, pagination et cadres]
  Document <--> Storage[localStorage : documents, paramètres et copies de récupération]
  Document <--> Interchange[Import/export ODT et DOCX]
  Interchange --> Files[API de fichiers du navigateur, téléchargements et modèles]
  Editor --> Tools[Orthographe, grammaire, formules et révision]
  Editor <--> Session[Session partagée : Yjs, chiffrée dans le navigateur]
  Session <-.-> Relay[Serveur relais : relay/ ou relay.edentext.app]
  Layout --> Render[Pages modifiables dans le navigateur]
```

EdenText fonctionne entièrement dans le navigateur : `App.svelte` assemble l’interface
autour du modèle de document TipTap et de ses extensions. Les styles et la mise en page
transforment ce modèle en pages modifiables ; le stockage conserve l’état local et les
copies de récupération. L’import et l’export traduisent ce même modèle en ODT et DOCX, et
les API de fichiers du navigateur enregistrent ou téléchargent les fichiers obtenus. Les
détails sur les formats et la mise en page se trouvent dans la
[documentation d’architecture](../architecture/) (en anglais).

Une session partagée envoie ses modifications chiffrées par le relais, seule partie côté serveur, qui ne fait que les transmettre et ne garde rien.

## Contribuer

Les contributions sont les bienvenues – voir [CONTRIBUTING.md](../../CONTRIBUTING.md) (en
anglais). Pour qu’une pull request soit fusionnée, il faut avoir signé le [CLA](../../CLA.md) ; c’est
vérifié automatiquement.

### Contributeurs

Merci à toutes celles et tous ceux qui ont aidé par leurs idées, leurs signalements de
bugs, leurs tests et leurs retours.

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

Merci également à Patrick R.

## Licence

Copyright © 2026 Steffen Becker · Fabriqué en Allemagne

[AGPL-3.0](../../LICENSE), avec des conditions supplémentaires au titre de son article 7 sur les mentions d’auteur et les versions modifiées ([NOTICE.md](../../NOTICE.md)). Si l’AGPL ne convient pas, une
[licence commerciale](../../LICENSE.commercial.md) est disponible ; la [page des licences](https://edentext.app/license) explique quand elle est nécessaire. Les polices et données linguistiques fournies
conservent leurs propres licences – voir [THIRD-PARTY-NOTICES.md](../../THIRD-PARTY-NOTICES.md).
Le script d’aide et les outils npm sont sous licence MIT : une page hôte peut donc les
utiliser quelle que soit sa propre licence ([NOTICE.md](../../NOTICE.md)).

*EdenText est un projet indépendant, sans lien avec Microsoft ni avec The Document
Foundation. Les formats `.docx` et `.odt` sont pris en charge à des fins d’interopérabilité.*

*Ceci est une traduction du [README](../../README.md) anglais ; en cas de divergence, la version anglaise fait foi.*

[^1]: Volume transféré, compressé : ~1,8 Mo de code d’application, le reste étant le
    correcteur orthographique avec le dictionnaire de la langue du navigateur et les
    polices qu’affiche une page ; les dictionnaires grec et ukrainien ajoutent ~2,5 et
    ~1,5 Mo. Tout le reste est téléchargé à la première utilisation puis conservé pour
    une utilisation hors ligne ; l’ensemble des polices, dictionnaires et dictionnaires des
    synonymes pèse ~24 Mo, ou ~32 Mo avec la vérification grammaticale anglaise.
