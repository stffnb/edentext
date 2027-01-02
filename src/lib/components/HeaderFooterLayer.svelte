<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { insertPageField } from './toolbar/pageNumber';
  import { cutZoneFrames, markHiddenText } from '../editor/extensions/boxOverflow';
  import { tick, untrack } from 'svelte';
  import { Editor, type Content } from '@tiptap/core';
  import { layOutZoneTabs, zoneDefaultStops } from '../editor/extensions/tabStops';
  import { FORCE_PAGE_RECALC, placeZoneFrames } from '../editor/extensions/pageBreaks';
  import { fitFrameOverhang, frameRoom, type FrameGeometry } from '../editor/extensions/paragraphFrame';
  import { setChapterStarts, setPageLabels, pageFieldText, zoneOpened } from '../editor/extensions/pageField';
  import { zoneExtensions } from '../editor/extensions';
  import { scrollMarginBelowBar } from '../editor/extensions/overlay';
  import { RESTRICTION_BYPASS } from '../editor/extensions/editRestriction';
  import { StateStep, ZoneHistory, flushPending, takeStateSteps } from '../editor/extensions/stateHistory';
  import { RECORDING } from '../editor/extensions/trackChanges';
  import { ZONE_SETTLED, connectZones } from '../editor/zoneReview';
  import { authorColors } from '../editor/authorColors';
  import { isUndoRedo, STATE_THEIRS } from '../editor/undo';
  import { redraws } from '../editor/yjsPlaces';
  import { isPaginating } from '../editor/extensions/pageBreaks';
  import { tellGone } from '../collab/gone.svelte';
  import { TextSelection, type Transaction } from '@tiptap/pm/state';
  import { pictureEvents } from './pictureFile';
  import { dropOrphanPictures, fillPastedPictures, localPastedHtml, plainPastedSpaces, unwrapPastedBoxes } from '../editor/paste';
  import { ownNumberings } from '../editor/extensions/cellNumbering';
  import { plainText, selfContainedSerializer } from '../export/textExport';
  import type { DOMSerializer } from '@tiptap/pm/model';
  import { boxClipboardSerializer } from '../editor/extensions/textBox';
  import { readClickCaret } from '../editor/clickCaret';
  import { revealCaretAfterLayout } from '../editor/revealCaret';
  import { tableLanguage } from '../storage/tableOptions.svelte';
  import { hfIsEmpty, linkZones, zoneSource, DEFAULT_HF_DISTANCES, HF_ZONE_KEYS, NO_HF_FRAMES, type HfSetFrames, type HfFrame, type HfDoc, type HfZone, type HfVariant, type HfDistances, type HfSet, type HfZoneKey, type PageZones } from '../storage/headerFooter';
  import { cmToPx, PX_PER_CM, type PageMargins } from '../storage/pageMargins';
  import { holesOf, writeZoneHoles, type ZoneHole } from '../editor/extensions/zoneHoles';
  import { opensSection } from '../utils/sectionOpener';
  import { type Orientation } from '../storage/pageOrientation';
  import { pageDimsCm, type PageFormat } from '../storage/pageFormat';
  import { DEFAULT_PAGE_NUMBERING, isLeftPage, printedPageNumber, sectionAtTop, type PageNumbering } from '../storage/pageNumbering';
  import { formatOrdinal } from '../utils/orderedListTypes';
  import { publishHfLink } from './hfLink.svelte';
  import { floatingToolbars } from '../storage/floatingToolbars.svelte';
  import { cssBorder, borderOvershootPx } from '../editor/extensions/tableCellBorders';
  import { chapterOn, type ChapterDisplay, type ChapterStart } from '../utils/chapterField';
  import { t } from '../i18n/i18n.svelte';
  import { nameIsland } from '../i18n/shortcut';
  import { allPagesDrawn } from './pageWindow.svelte';
  import { claimZone, heldZones, yieldsZone, zoneHolder } from '../collab/zones.svelte';
  import { reading } from '../collab/reading.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';
  import { withSection, withSectionProps, zoneSteps } from './sectionSetup';

  let {
    headerDoc = $bindable(),
    footerDoc = $bindable(),
    headerFirstDoc = $bindable(),
    footerFirstDoc = $bindable(),
    differentFirstPage = false,
    headerEvenDoc = $bindable(),
    footerEvenDoc = $bindable(),
    differentOddEven = false,
    numPages,
    pageBoxes,
    currentPage,
    pageMargins,
    orientation,
    pageFormat = 'A4',
    hfDistances = DEFAULT_HF_DISTANCES,
    hfFrames = NO_HF_FRAMES,
    hfEditor = $bindable(),
    hfActive = $bindable(),
    onZoneTaken,
    activePage = $bindable(1),
    hfTick = $bindable(),
    extraHfSections = $bindable([]),
    sectionStartPages = [],
    sharedStarts = [],
    blankPages = [],
    pageRtl = false,
    chapterStarts = [],
    pageNumbering = DEFAULT_PAGE_NUMBERING,
    zoneHeights = $bindable([]),
    zoneIntrusions = $bindable([]),
    zoneHoles = $bindable(''),
    pageZones = $bindable([]),
    interactive = true,
    onlyPage = 0,
    bodyEditor = null,
  }: {
    headerDoc: HfDoc;
    footerDoc: HfDoc;
    headerFirstDoc: HfDoc;
    footerFirstDoc: HfDoc;
    differentFirstPage?: boolean;
    headerEvenDoc: HfDoc;
    footerEvenDoc: HfDoc;
    differentOddEven?: boolean;
    numPages: number;
    /** One box per page (Editor.svelte): a section on its own paper differs in size. */
    pageBoxes: { top: number; left: number; height: number; width: number }[];
    currentPage: number;
    /** How the page-number field counts (format + start value). */
    pageNumbering?: PageNumbering;
    pageMargins: PageMargins;
    orientation: Orientation;
    pageFormat?: PageFormat;
    hfDistances?: HfDistances;
    hfFrames?: HfSetFrames;
    hfEditor: Editor | null;
    hfActive: HfZone | null;
    /** Called before a zone closes for what another person did: the keys go to nobody. */
    onZoneTaken?: () => void;
    /** The page whose zone is being edited, which the ruler measures. */
    activePage?: number;
    hfTick: number;
    extraHfSections?: HfSet[];
    sectionStartPages?: number[];
    /** The sections (1 = the first past the document's own) opening below another's text. */
    sharedStarts?: number[];
    // Pages a section's start side leaves blank: LibreOffice draws no zone there.
    blankPages?: number[];
    pageRtl?: boolean;
    chapterStarts?: ChapterStart[];
    /** Rendered height (px) of each set's six zones, in HF_ZONE_KEYS order — read back
     *  by Editor.svelte, whose margins have to clear the band the zone really needs. */
    zoneHeights?: number[][];
    /** How far past the body's top each header's frames set against the body keep its text
     *  (px, same layout) — a letterhead block the body wraps below; for a footer, how far
     *  its frames' gaps reach above its text. */
    zoneIntrusions?: number[][];
    /** The places the body text keeps clear of the zones' frames (zoneHoles.ts). */
    zoneHoles?: string;
    /** The pages a field's text makes a zone taller or shorter on than `zoneHeights` says. */
    pageZones?: PageZones[];
    /** False in a split view's second pane: it draws the zones, it does not edit them. */
    interactive?: boolean;
    /** A page-grid cell's page: the cell clips every other, so only its zones are drawn. */
    onlyPage?: number;
    /** The body editor, whose undo stack the zones' edits join. */
    bodyEditor?: Editor | null;
  } = $props();

  const PAGE_GAP = 20;
  // Minimum zone height (~one 12pt line), so a thin margin band (footer distance ≥
  // bottom margin, as some Word docs have) still renders instead of collapsing to 0.
  const MIN_ZONE_PX = 20;
  // The read-only editors the inactive zones are cloned from, one per section's page, which
  // their paragraph frames are placed on (paragraphFrame.ts).
  const renderExts = (index: number) => zoneExtensions('', false, () => frameGeoOf(zoneFirstPage(index)));

  // All geometry is in unscaled document px — the layer lives inside the scaled
  // .paper, so the zoom transform applies to it identically to the page background.
  let pageWidthPx = $derived(pageDimsCm(pageFormat, orientation).w * PX_PER_CM);
  let pageHeightPx = $derived(pageDimsCm(pageFormat, orientation).h * PX_PER_CM);
  // A section on its own paper makes the pages differ, so every box comes from the
  // grid Editor.svelte publishes; the document's own is the fallback.
  const boxOf = (page: number) => pageBoxes[page - 1]
    ?? { top: (page - 1) * (pageHeightPx + PAGE_GAP), left: 0, height: pageHeightPx, width: pageWidthPx };
  // A section with page margins of its own puts its zones on them, not the document's
  // — the running head of a mirrored body would otherwise sit at the wrong margin.
  function marginsOf(page: number): PageMargins {
    const i = sectionOf(page);
    const s = sets[i];
    const own = page === sectionFirstPage(i) ? s?.marginsFirst ?? s?.margins : s?.margins;
    return own ?? pageMargins;
  }
  const contentWidthOf = (page: number) => {
    const m = marginsOf(page);
    return Math.max(0, boxOf(page).width - cmToPx(m.left) - cmToPx(m.right));
  };
  // Edge→zone distance in px. The footer may sit farther from the edge than the body
  // bottom margin (Word's w:footer > w:bottom); the zone then grows up into the margin.
  let headerDistPx = $derived(Math.min(cmToPx(hfDistances.header), pageHeightPx));
  let footerDistPx = $derived(Math.min(cmToPx(hfDistances.footer), pageHeightPx));
  // A section whose page setup gives it its own distances puts its zones on those.
  function distancesOf(page: number): { header: number; footer: number } {
    const i = sectionOf(page);
    const s = sets[i];
    const d = (page === sectionFirstPage(i) ? s?.distancesFirst ?? s?.distances : s?.distances) ?? null;
    return d
      ? { header: Math.min(cmToPx(d.header), pageHeightPx), footer: Math.min(cmToPx(d.footer), pageHeightPx) }
      : { header: headerDistPx, footer: footerDistPx };
  }

  // Only the pages around the one being read carry their zones: a long document's layer
  // is a thousand absolutely-placed boxes otherwise, laid out again on every pass. The
  // window shifts a step at a time, so a scroll does not rebuild it on every tick.
  const WINDOW_STEP = 25;
  const WINDOW_PAGES = 75;
  function allPages(): number[] {
    const total = Math.max(1, numPages);
    if (onlyPage && !allPagesDrawn.on) return onlyPage <= total ? [onlyPage] : [];
    if (allPagesDrawn.on || total <= WINDOW_PAGES) return Array.from({ length: total }, (_, i) => i + 1);
    const step = Math.floor((currentPage - 1) / WINDOW_STEP) * WINDOW_STEP - WINDOW_STEP + 1;
    const start = Math.max(1, Math.min(total - WINDOW_PAGES + 1, step));
    return Array.from({ length: WINDOW_PAGES }, (_, i) => start + i);
  }
  let pages = $derived(allPages().filter((p) => !blankPages.includes(p)));

  function zoneBox(zone: HfZone, page: number) {
    // Mirrored margins: an even page is the left-hand one, so the pair is swapped.
    const box = boxOf(page);
    const m = marginsOf(page);
    const dist = distancesOf(page);
    const swap = m.mirrored && isLeftPage(pageNumberAt(page));
    // From the page's own left edge — a section on narrower paper is centred.
    const left = box.left + cmToPx(swap ? m.right : m.left);
    const width = contentWidthOf(page);
    const clip = clipOf(zone, page);
    if (zone === 'header') {
      const top = box.top + dist.header;
      return { top, left, width, height: clip ?? Math.max(MIN_ZONE_PX, cmToPx(m.top) - dist.header) };
    }
    // Footer anchors its bottom edge at its distance from the page bottom and grows up.
    const height = clip ?? Math.max(MIN_ZONE_PX, cmToPx(m.bottom) - dist.footer);
    const top = box.top + box.height - dist.footer - height;
    return { top, left, width, height };
  }
  // The page a zone's paragraph frames stand on, and where the zone sits on it: the frames
  // are placed from these variables, so a clone moved to another page follows its zone.
  function frameGeoOf(page: number): FrameGeometry {
    const box = boxOf(page), m = marginsOf(page);
    const swap = m.mirrored && isLeftPage(pageNumberAt(page));
    return { pageW: box.width, pageH: box.height, left: cmToPx(swap ? m.right : m.left), right: cmToPx(swap ? m.left : m.right), top: cmToPx(m.top), bottom: cmToPx(m.bottom) };
  }
  function frameVarsOf(page: number, zoneTop: number): string {
    const g = frameGeoOf(page);
    const m = marginsOf(page), mirror = g.left - cmToPx(m.left);
    return `${mirror ? ` --hf-mirror: ${mirror}px;` : ''} --hf-page-x: ${g.left}px; --hf-page-w: ${g.pageW}px; --hf-page-h: ${g.pageH}px; --hf-margin-t: ${g.top}px; --hf-margin-b: ${g.bottom}px; --hf-page-y: ${zoneTop}px;`;
  }
  // The active (edited) zone grows to fit its content, keeping the anchored edge fixed
  // (footer bottom at footerDistPx, header top at headerDistPx) so the boundary line
  // sits exactly at the content's edge toward the body.
  function activeZoneBox(zone: HfZone, page: number) {
    const b = zoneBox(zone, page);
    // A visible ProseMirror trailing break (a caret line past the real content) is
    // discounted: the frame tracks the real content and the break overflows past the
    // anchored edge, so entering edit never shifts the text.
    const contentPx = Math.max(0, activeContentPx - activeTrailingPx);
    const height = clipOf(zone, page) ?? Math.max(b.height, contentPx);
    if (zone === 'footer') return { ...b, top: b.top + b.height - height, height };
    return { ...b, height };
  }
  // Double-click target: the zone's ::after grows the box out to the page edges, so the
  // whole margin band opens the zone (as in LibreOffice) without a box of its own — a
  // second element per zone is a hundred more to lay out on every pass.
  function hitVars(zone: HfZone, page: number, z: { top: number; left: number; width: number; height: number }) {
    const box = boxOf(page);
    const edge = zone === 'header' ? z.top - box.top : box.top + box.height - z.top - z.height;
    return ` --hit-${zone === 'header' ? 'top' : 'bottom'}: ${-edge}px;` +
      ` --hit-left: ${box.left - z.left}px; --hit-right: ${box.left + box.width - z.left - z.width}px;`;
  }
  // A zone's framed area (HfFrame) as its editor root draws it: borders, padding, the gap
  // outside them and on a page the area's least height, band less gap. A dynamic gap is
  // no margin, so the band reaches max(band, area) as LibreOffice's does (probed).
  function frameOf(index: number, key: HfZoneKey, first = key.endsWith('First')): HfFrame | null {
    const s = sets[index];
    return ((first ? s?.framesFirst ?? s?.frames : s?.frames)?.[key.startsWith('header') ? 'header' : 'footer']) ?? null;
  }
  function frameVars(f: HfFrame | null, header: boolean, bandPx: number | null = null): string {
    if (!f) return '';
    const side = (v: string | null) => (v && cssBorder(v)) || 'none';
    const over = (v: string | null) => (v ? borderOvershootPx(v) : 0);
    const px = (cm: number) => `${cmToPx(cm)}px`;
    const p = f.padding;
    return ` --hf-frame-bt: ${side(f.border.top)}; --hf-frame-br: ${side(f.border.right)};` +
      ` --hf-frame-bb: ${side(f.border.bottom)}; --hf-frame-bl: ${side(f.border.left)};` +
      ` --hf-frame-pad: ${px(p.top)} ${px(p.right)} ${px(p.bottom)} ${px(p.left)};` +
      (f.background ? ` --hf-frame-bg: ${f.background};` : '') +
      // A border reserves its declared width (probed: 0.05pt for a hairline, 2pt for 2pt);
      // the browser lays out whole pixels, so the gap gives the difference back.
      ` --hf-frame-gap-${header ? 'b' : 't'}: ${cmToPx(f.dynamic ? 0 : f.gap) - over(f.border.top) - over(f.border.bottom)}px;` +
      (bandPx == null ? '' : ` --hf-frame-min: ${Math.max(0, bandPx - cmToPx(f.gap))}px;`);
  }
  function pageFrameOf(zone: HfZone, page: number): HfFrame | null {
    const index = Math.min(sectionOf(page), setSig.length - 1);
    return frameOf(index, zoneKey(zone, variantFor(page, index)), page === sectionFirstPage(index));
  }
  // A page's zone frame, filling the page's band.
  function pageFrameVars(zone: HfZone, page: number): string {
    const f = pageFrameOf(zone, page);
    const m = marginsOf(page);
    const d = distancesOf(page);
    return frameVars(f, zone === 'header', zone === 'header' ? cmToPx(m.top) - d.header : cmToPx(m.bottom) - d.footer);
  }
  const boxStyle = (b: { top: number; left: number; width: number; height: number }) =>
    `top: ${b.top}px; left: ${b.left}px; width: ${b.width}px; height: ${b.height}px;`;

  // Section 1 is the app's own editable state; the rest live in extraHfSections.
  let sets = $derived<HfSet[]>([
    {
      header: headerDoc, footer: footerDoc,
      headerFirst: headerFirstDoc, footerFirst: footerFirstDoc, differentFirstPage,
      headerEven: headerEvenDoc, footerEven: footerEvenDoc, differentOddEven, ...hfFrames,
    },
    ...extraHfSections,
  ]);
  // Each zone as a string: '' for an empty one, and what the pages test for fields in.
  const signature = (doc: HfDoc) => (hfIsEmpty(doc) ? '' : JSON.stringify(doc));
  let setSig = $derived(sets.map((s) => ({
    header: signature(s.header), footer: signature(s.footer),
    headerFirst: signature(s.headerFirst), footerFirst: signature(s.footerFirst),
    headerEven: signature(s.headerEven), footerEven: signature(s.footerEven),
  })));

  // Rendered once per set, not per page: a read-only editor per zone, in the off-screen
  // measuring box at its section's text width. A page shows a clone of its DOM, so list
  // markers, table columns and frames render as they do in the live zone.
  let sources = $state<Record<string, HTMLElement>>({});
  let sourceVersion = $state(0);
  const stored = new Set<Editor>();
  const staticEditors: Record<string, Editor> = {};
  // Authors share one colour table: a new one in any part repaints the stored zones.
  let palette = '';
  function repaint() {
    const body = bodyEditor?.state.doc;
    const now = body ? [...authorColors(body).keys()].join('\n') : '';
    if (now === palette) return;
    palette = now;
    for (const ed of stored) ed.view.dispatch(ed.state.tr);
  }
  // A new page setup places the paragraph frames anew: their decorations read it.
  let frameGeoKey = '';
  $effect(() => {
    const key = JSON.stringify([sets.map((_, i) => frameGeoOf(zoneFirstPage(i))), frameGeoOf(editingPage)]);
    if (key === frameGeoKey) return;
    frameGeoKey = key;
    untrack(() => {
      for (const ed of [...stored, ...(hfEditor ? [hfEditor] : [])]) if (!ed.isDestroyed) ed.view.dispatch(ed.state.tr.setMeta('addToHistory', false));
    });
  });
  // One frame for all zones: each bump clones every zone into every page and re-measures.
  let bumpFrame = 0;
  const bump = () => {
    bumpFrame ||= requestAnimationFrame(() => { bumpFrame = 0; fitSources(); sourceVersion++; });
  };
  // A paragraph frame's foot below a zone's text is taken back (fitFrameOverhang): on the
  // source's wrapper too (scrollFree), the measuring box's flex item, which holds the float.
  // A picture landing or a font arriving changes it unseen by the mutation observer.
  function fitSources(): boolean {
    let changed = false;
    for (const src of Object.values(sources)) {
      // The wrapper takes back the foot alone: the root's own margin already adds the room.
      const over = fitFrameOverhang(src) + frameRoom(src), wrap = src.parentElement, m = over > 0.005 ? `${-over}px` : '';
      if (wrap && wrap.style.marginBottom !== m) { wrap.style.marginBottom = m; changed = true; }
    }
    return changed;
  }
  let fitFrame = 0;
  const fitSoon = () => {
    fitFrame ||= requestAnimationFrame(() => { fitFrame = 0; if (fitSources()) bump(); });
  };
  // A zone that never scrolls: where the engine lacks overflow-anchor (WebKit), ProseMirror
  // otherwise records the scroll position around each update, a forced layout per zone.
  function scrollFree(node: HTMLElement): HTMLElement {
    const dom = node.appendChild(document.createElement('div'));
    dom.style.overflowAnchor = 'none';
    return dom;
  }
  // A zone lies outside the body's host, so it takes the document's direction itself, which a
  // block's own `dir` is relative to in every section; set on change only (Editor.svelte pageDir).
  function pageDir(node: HTMLElement, rtl: boolean) {
    const set = (on: boolean) => node.setAttribute('dir', on ? 'rtl' : 'ltr');
    set(rtl);
    return { update: set };
  }

  function staticZone(node: HTMLElement, [id, doc]: [string, HfDoc]) {
    const ed = new Editor({ element: { mount: scrollFree(node) }, editable: false, extensions: renderExts(Number(id.split(':')[0]) || 0), content: doc as Content });
    stored.add(ed);
    staticEditors[id] = ed;
    // NodeViews settle after the first render (an image's size, a box's layout).
    const mo = new MutationObserver(bump);
    mo.observe(ed.view.dom, { subtree: true, childList: true, attributes: true, characterData: true });
    sources[id] = ed.view.dom as HTMLElement;
    bump();
    return {
      update([, next]: [string, HfDoc]) {
        if (next !== doc) ed.chain().setMeta(RESTRICTION_BYPASS, true).setContent((doc = next) as Content, { emitUpdate: false }).run();
      },
      destroy() {
        mo.disconnect();
        delete sources[id];
        delete staticEditors[id];
        stored.delete(ed);
        ed.destroy();
      },
    };
  }
  // Whether a zone holds a frame behind the text: the background layer paints those, from
  // a second clone of the zone, so they sit under the body as they do in both products.
  type ZoneNode = { type?: string; attrs?: Record<string, unknown>; content?: ZoneNode[] };
  const behind = (n: ZoneNode): boolean =>
    (n.attrs?.wrap === 'through' && !n.attrs.inFront) || !!n.content?.some(behind);
  let setBehind = $derived(sets.map((s) => Object.fromEntries(HF_ZONE_KEYS.map((k) => [k, !!s[k] && behind(s[k] as ZoneNode)]))));

  // Off-screen copy of every zone at its section's text width. What the body has to
  // clear is the height the zone renders at: counting paragraphs sees neither a line
  // that wraps, nor a taller run, nor the paragraph's own padding.
  let measureRoot = $state<HTMLDivElement | null>(null);
  // Where the zones stand on their pages: it moves their frames without resizing a box.
  let placeKey = $derived(JSON.stringify([pageMargins, hfDistances, sets.map((s, i) => [s.margins, s.marginsFirst, s.distances, s.distancesFirst, s.differentFirstPage, s.differentOddEven, boxOf(zoneFirstPage(i)).height])]));
  $effect(() => {
    const root = measureRoot;
    if (!root) return;
    void sourceVersion; // a frame past the zone changes no box size
    void filledKeys;
    void columnSections;
    void placeKey;
    const version = `${sourceVersion}:${fontVersion}`;
    const boxes = Array.from(root.querySelectorAll<HTMLElement>('.hf-measure-box:not([data-filled])'));
    const filled = Array.from(root.querySelectorAll<HTMLElement>('.hf-measure-box[data-filled]'));
    const n = HF_ZONE_KEYS.length;
    // The laid-out height in hundredths of a px: offsetHeight rounds to whole ones, and a
    // rect is scaled by the zoom. A reserve rounded up costs a line on a page it nearly fits.
    const heightOf = (el: HTMLElement | undefined): number => {
      if (!el) return 0;
      const h = parseFloat(getComputedStyle(el).height);
      return Math.abs(h - el.offsetHeight) < 1 ? Math.round(h * 100) / 100 : el.offsetHeight;
    };
    const read = () => {
      if (root.querySelector('[data-frame-place], [data-frame-spacer]')) fitSoon();
      const next = setSig.map((_, i) => HF_ZONE_KEYS.map((_, k) => heightOf(boxes[i * n + k])));
      if (String(next) !== String(untrack(() => sourceHeights))) sourceHeights = next;
      // A copy no longer shown keeps its height while the zone and the fonts stay as they
      // are: a page count going back and forth must not fall back to the unfilled height.
      const own = version === filledVersion ? { ...untrack(() => filledHeights) } : {};
      filledVersion = version;
      for (const el of filled) if (el.offsetHeight) own[el.dataset.filled!] = heightOf(el);
      if (JSON.stringify(own) !== JSON.stringify(untrack(() => filledHeights))) filledHeights = own;
      // The holes stand on the pages, whose zones are as tall as with their fields filled in.
      const tall = untrack(() => renderedHeights);
      const past = setSig.map((_, i) => HF_ZONE_KEYS.map((key, k) => (key.startsWith('header') ? intrusion(boxes[i * n + k]) : rise(boxes[i * n + k]))));
      const holes = writeZoneHoles(setSig.map((_, i) => ({
        first: !!sets[i].differentFirstPage, even: !!sets[i].differentOddEven,
        zones: HF_ZONE_KEYS.map((key, k) => holesIn(i, key, boxes[i * n + k], tall[i])),
      })));
      if (columnSections.size) for (const i of columnSections) past[i] = past[i].map((px, k) => Math.max(px, clearPx(i, HF_ZONE_KEYS[k], boxes[i * n + k], tall[i])));
      if (String(past) !== String(untrack(() => zoneIntrusions))) zoneIntrusions = past;
      if (holes !== untrack(() => zoneHoles)) zoneHoles = holes;
    };
    // A web font arriving late (an embedded one lands after the import) reflows the zone,
    // so the height is observed rather than read once. The first report comes after the
    // frame's own layout: a read here would force one, ~0.4 s on a long document in WebKit.
    const ro = new ResizeObserver(read);
    for (const el of [...boxes, ...filled]) ro.observe(el);
    return () => ro.disconnect();
  });

  // A zone with page fields is as tall as their text makes it on each page: a longer
  // number wraps a line, and the body has to clear the zone the page really shows. Pages
  // whose fields are equally wide share one filled copy, so a long document measures few.
  // A tab too is laid out in the copy alone, and a line its text would else run past is no line.
  const FILLED = ['"pageNumber"', '"pageCount"', '"chapterField"', '\\t'];
  type Filled = { key: string; id: string; index: number; zoneKey: HfZoneKey; zone: HfZone; page: number; pages: number };
  let fontVersion = $state(0);
  $effect(() => {
    const fonts = document.fonts;
    const arrived = () => { advances.clear(); fontVersion++; };
    fonts?.addEventListener?.('loadingdone', arrived);
    return () => fonts?.removeEventListener?.('loadingdone', arrived);
  });
  // Another document language may line amounts up elsewhere: laid out as for a late font.
  let laidLanguage = tableLanguage();
  $effect(() => {
    if (tableLanguage() === laidLanguage) return;
    laidLanguage = tableLanguage();
    untrack(() => fontVersion++);
  });
  let ruler: CanvasRenderingContext2D | null | undefined;
  const advances = new Map<string, string>();
  // What tells two texts of a field apart in layout: a number or letters cannot break, so
  // only their length and width count; anything else is compared as the text it is.
  type FieldFont = { el: Element; font: string; transform: string };
  function fieldFont(el: Element): FieldFont {
    const cs = getComputedStyle(el);
    const font = `${cs.fontStyle} ${cs.fontVariantCaps === 'small-caps' ? 'small-caps ' : ''}${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    return { el, font, transform: cs.textTransform };
  }
  function fieldShape({ font, transform }: FieldFont, text: string): string {
    if (!/^[\p{Nd}A-Za-z]+$/u.test(text)) return text;
    if (ruler === undefined) {
      try { ruler = document.createElement('canvas').getContext('2d'); } catch { ruler = null; }
    }
    if (!ruler) return text;
    const shown = transform === 'uppercase' ? text.toUpperCase() : transform === 'lowercase' ? text.toLowerCase() : text;
    const id = `${font}\n${shown}`;
    let shape = advances.get(id);
    if (shape === undefined) {
      ruler.font = font;
      advances.set(id, shape = `${shown.length}:${Math.round(ruler.measureText(shown).width * 64)}`);
    }
    return shape;
  }
  let filledZones = $derived.by(() => {
    void sourceVersion;
    void fontVersion;
    const list = new Map<string, Filled>();
    // Per page: its set, its header's place in HF_ZONE_KEYS and the copies its zones match.
    const ofPage: ([number, number, string, string] | undefined)[] = [];
    const fields = new Map<string, FieldFont[]>();
    // Every pane measures all pages, a page-grid cell too: they report into one state.
    for (let page = 1; page <= numPages; page++) {
      if (blankPages.includes(page)) continue;
      const index = Math.min(sectionOf(page), setSig.length - 1);
      const variant = variantFor(page, index);
      const keys = (['header', 'footer'] as const).map((zone) => {
        const zk = zoneKey(zone, variant), id = `${index}:${zk}`, sig = setSig[index][zk];
        const src = sig && FILLED.some((f) => sig.includes(f)) ? sources[id] : undefined;
        if (!src) return '';
        let els = fields.get(id);
        if (!els) fields.set(id, els = Array.from(src.querySelectorAll('[data-page-field]'), fieldFont));
        const total = sig.includes('"pageCount"') ? numPages : 0;
        const key = `${id}|${contentWidthOf(page)}|${els.map((f) => fieldShape(f, fieldText(f.el, page, total, zone))).join('|')}`;
        const known = list.get(key);
        if (known) known.pages++;
        else list.set(key, { key, id, index, zoneKey: zk, zone, page, pages: 1 });
        return key;
      });
      if (keys[0] || keys[1]) ofPage[page - 1] = [index, HF_ZONE_KEYS.indexOf(zoneKey('header', variant)), keys[0], keys[1]];
    }
    // The copy most pages of a zone match stands for the zone; the others are exceptions.
    const usual: Record<string, Filled> = {};
    for (const f of list.values()) if (!usual[f.id] || f.pages > usual[f.id].pages) usual[f.id] = f;
    return { list: [...list.values()], ofPage, usual };
  });
  let filledKeys = $derived(filledZones.list.map((f) => f.key).join('\n'));
  let filledHeights = $state<Record<string, number>>({});
  let filledVersion = '';
  let sourceHeights = $state<number[][]>([]);
  // Each zone's height: with fields, the one most of its pages show.
  let renderedHeights = $derived(sourceHeights.map((row, i) => row.map((px, k) =>
    filledHeights[filledZones.usual[`${i}:${HF_ZONE_KEYS[k]}`]?.key] || px)));
  // The pages whose zones differ from that, raw and fitted to their share of the page.
  let ownBands = $derived.by(() => {
    const out = new Map<number, { k: number; raw: [number, number]; fitted: [number, number] }>();
    filledZones.ofPage.forEach((entry, at) => {
      if (!entry) return;
      const [index, k, header, footer] = entry;
      const usual = [renderedHeights[index]?.[k] ?? 0, renderedHeights[index]?.[k + 1] ?? 0];
      const raw: [number, number] = [filledHeights[header] || usual[0], filledHeights[footer] || usual[1]];
      if (raw[0] === usual[0] && raw[1] === usual[1]) return;
      out.set(at + 1, { k, raw, fitted: fit(index, at + 1 === sectionFirstPage(index), raw[0], raw[1]) });
    });
    return out;
  });
  $effect(() => {
    const next = Array.from(ownBands, ([page, b]): PageZones => ({
      page, header: HF_ZONE_KEYS[b.k], footer: HF_ZONE_KEYS[b.k + 1], headerPx: b.fitted[0], footerPx: b.fitted[1],
    }));
    if (JSON.stringify(next) !== JSON.stringify(untrack(() => pageZones))) pageZones = next;
  });
  // A page's zone as measured and as cut to its band.
  function bandOf(zone: HfZone, page: number): { raw: number; fitted: number } {
    const own = ownBands.get(page), z = zone === 'header' ? 0 : 1;
    if (own) return { raw: own.raw[z], fitted: own.fitted[z] };
    const index = Math.min(sectionOf(page), setSig.length - 1);
    const k = HF_ZONE_KEYS.indexOf(zoneKey(zone, variantFor(page, index)));
    return { raw: renderedHeights[index]?.[k] ?? 0, fitted: zoneHeights[index]?.[k] ?? 0 };
  }

  // LibreOffice gives a page's header and footer together at most 80% of the room between
  // the edges they start from, the footer first, and clips what runs past (probed): the
  // body keeps the rest, so a zone taller than the page cannot push it off.
  const HF_MAX_SHARE = 0.8;
  $effect(() => {
    const next = renderedHeights.map((row, i) => row.map((_, k) => fittedPx(i, row, k)));
    if (String(next) !== String(untrack(() => zoneHeights))) zoneHeights = next;
  });
  // Zone k's band within the cap; HF_ZONE_KEYS pairs each header with its footer (k ^ 1).
  // A clipped zone keeps a line, since a band of 0 reads as one not yet measured.
  function fittedPx(i: number, row: number[], k: number): number {
    if (!row[k]) return row[k] ?? 0;
    return fit(i, HF_ZONE_KEYS[k].endsWith('First'), row[k & ~1], row[k | 1])[k & 1];
  }
  // A header and its footer within the cap, on a set's first page or its others.
  function fit(i: number, first: boolean, header: number, footer: number): [number, number] {
    const s = sets[i];
    const restM = s?.margins ?? pageMargins;
    const m = first ? s?.marginsFirst ?? restM : restM;
    const d = (first ? s?.distancesFirst ?? s?.distances : s?.distances) ?? hfDistances;
    const top = header ? cmToPx(d.header) : cmToPx(m.top);
    const bottom = footer ? cmToPx(d.footer) : cmToPx(m.bottom);
    const room = HF_MAX_SHARE * (boxOf(zoneFirstPage(i)).height - top - bottom);
    // Cut to its share but never below a line, and never grown past its content.
    const foot = footer && Math.min(footer, Math.max(MIN_ZONE_PX, room - (header ? MIN_ZONE_PX : 0)));
    return [header && Math.min(header, Math.max(MIN_ZONE_PX, room - foot)), foot];
  }
  // The band a page's zone is cut to, or null where its content fits.
  function clipOf(zone: HfZone, page: number): number | null {
    const { raw, fitted } = bandOf(zone, page);
    return fitted < raw ? fitted : null;
  }

  // Where a set's zone stands on its section's first page, `heights` its zones' in HF_ZONE_KEYS
  // order: the zone's top, where the body begins there and ends.
  function zonePlace(i: number, key: HfZoneKey, heights: number[]) {
    const s = sets[i], first = key.endsWith('First'), k = HF_ZONE_KEYS.indexOf(key);
    const restM = s.margins ?? pageMargins, m = first ? s.marginsFirst ?? restM : restM;
    const d = (first ? s.distancesFirst ?? s.distances : s.distances) ?? hfDistances;
    const page = boxOf(zoneFirstPage(i)).height, [head, foot] = fit(i, first, heights[k & ~1], heights[k | 1]);
    return {
      page, zoneTop: k & 1 ? page - cmToPx(d.footer) - foot : cmToPx(d.header),
      bodyTop: Math.max(cmToPx(m.top), head ? cmToPx(d.header) + head : 0),
      footTop: foot ? cmToPx(d.footer) + foot : 0, bodyBottom: page - Math.max(cmToPx(m.bottom), foot ? cmToPx(d.footer) + foot : 0),
    };
  }
  // The holes a zone's frames leave in the body text. A frame `intrusion` pushes the text below
  // has none: its section's reach clears it.
  function holesIn(i: number, key: HfZoneKey, box: HTMLElement | undefined, heights: number[], all = false): ZoneHole[] {
    const ed = staticEditors[`${i}:${key}`];
    if (!box || !ed || ed.isDestroyed || !setSig[i][key] || (!all && columnSections.has(i))) return [];
    const at = zonePlace(i, key, heights), pushed = key.startsWith('header') ? at.bodyTop + intrusion(box) : 0;
    // Counted for a right page: on a left one of mirrored margins the pass moves them.
    const first = zoneFirstPage(i), mirror = frameGeoOf(first).left - cmToPx(marginsOf(first).left);
    return holesOf(ed.view, box, at.zoneTop, key.startsWith('header') ? at.zoneTop : 0, at.bodyTop)
      .map((h) => (h.sheet && mirror ? { ...h, at: h.at + mirror } : h)).filter((h) => h.bottom > Math.max(at.bodyTop, pushed) + 1 && h.top < at.bodyBottom - 1);
  }
  // How much further a zone's frames push the text of a section with columns, whose flow has no
  // float beside it: below the ones at its top, above the others.
  function clearPx(i: number, key: HfZoneKey, box: HTMLElement | undefined, heights: number[]): number {
    const holes = holesIn(i, key, box, heights, true), at = zonePlace(i, key, heights);
    let [top, bottom] = [at.bodyTop, at.bodyBottom];
    const half = (top + bottom) / 2;
    for (const h of holes) if ((h.top + h.bottom) / 2 < half) top = Math.max(top, h.bottom); else bottom = Math.min(bottom, h.top);
    if (bottom - top < cmToPx(2)) return 0;
    return key.startsWith('header') ? top - at.bodyTop : Math.max(0, at.page - bottom - at.footTop);
  }
  // The sections whose text runs in columns, looked at only where a zone holds a frame.
  let columnSections = $state.raw(new Set<number>());
  $effect(() => {
    void pageBoxes;
    void sourceVersion;
    const body = bodyEditor?.state.doc, found = new Set<number>();
    if (body && measureRoot?.querySelector('[data-wrap], [data-frame-place]')) {
      let section = 0;
      body.forEach((node) => { if (opensSection(node)) section++; if (node.type.name === 'columns') found.add(section); });
    }
    if ([...found].join() !== [...untrack(() => columnSections)].join()) columnSections = found;
  });

  // The body text a header's frames set against it keep clear: down to the frame's
  // bottom, unless LibreOffice would wrap the text beside it — it leaves a gap under
  // 2cm empty ("optimal" wrap). The lines a deeper frame leaves above it are
  // pushed down too; place them above once a document needs it.
  const WRAP_ROOM_PX = cmToPx(2);
  function intrusion(box: HTMLElement | undefined): number {
    let px = 0;
    for (const el of Array.from(box?.querySelectorAll<HTMLElement>('[data-from-body]') ?? [])) {
      const wrap = el.dataset.wrap;
      const x = el.dataset.columnSide ? el.offsetLeft : Number(el.dataset.pageX) || 0;
      const room = wrap === 'left' ? box!.clientWidth - x - el.offsetWidth : wrap === 'right' ? x : 0;
      if (wrap === 'through' || room >= WRAP_ROOM_PX) continue;
      px = Math.max(px, (Number(el.dataset.pageY) || 0) + el.offsetHeight);
    }
    return px;
  }

  // A footer frame spanning its column keeps its gap above clear of the body, though the
  // footer's text runs through it (probed in LibreOffice: a full-width rule with a 2.54mm
  // gap ends the body 2.5mm higher; one 15cm wide, or with no gap, moves nothing).
  function rise(box: HTMLElement | undefined): number {
    const text = box?.querySelector<HTMLElement>('.tiptap');
    if (!box || !text) return 0;
    const scale = box.getBoundingClientRect().width / (box.offsetWidth || 1) || 1;
    const top = text.getBoundingClientRect().top;
    let px = 0;
    for (const el of Array.from(box.querySelectorAll<HTMLElement>('[data-zone-gap]'))) {
      const para = el.parentElement;
      if (!para || el.offsetWidth < box.clientWidth - 1) continue;
      px = Math.max(px, (Number(el.dataset.zoneGap) || 0) - (para.getBoundingClientRect().top - top) / scale);
    }
    return px;
  }

  // Where a page's body text begins before any frame pushes it: its margin, or below
  // its header where that reaches further (as Editor.svelte works it out).
  function bodyTopOf(page: number): number {
    const index = Math.min(sectionOf(page), setSig.length - 1);
    const key = zoneKey('header', variantFor(page, index));
    const band = setSig[index]?.[key] ? bandOf('header', page).fitted : 0;
    return Math.max(cmToPx(marginsOf(page).top), band ? distancesOf(page).header + band : 0);
  }

  /** A page's header and footer bands for the vertical ruler, px from the page top: null
   *  where the page shows none; the open zone grows with its content. */
  export function rulerBands(page: number) {
    const index = Math.min(sectionOf(page), setSig.length - 1);
    const dist = distancesOf(page);
    const band = (zone: HfZone) => {
      const key = zoneKey(zone, variantFor(page, index));
      const open = interactive && hfActive === zone && editingPage === page;
      if (!setSig[index]?.[key] && !open) return null;
      const measured = zoneHeights[index]?.[HF_ZONE_KEYS.indexOf(key)] ?? 0;
      const height = Math.max(measured, open ? activeContentPx - activeTrailingPx : 0, open ? MIN_ZONE_PX : 0);
      return { top: zone === 'header' ? dist.header : boxOf(page).height - dist.footer - height, height };
    };
    return { header: band('header'), footer: band('footer') };
  }

  // Which section a page belongs to, clamped to what the document actually carries.
  function sectionOf(page: number): number {
    return Math.min(ownSectionOf(page), sets.length - 1);
  }
  // The section a page is in, also past the last one with a set of its own.
  function ownSectionOf(page: number): number {
    return sectionAtTop(page, sectionStartPages, sharedStarts);
  }
  // Whether a page's zone is the previous section's: a section without a set of its own
  // shows the last one there is, which is the same.
  function zoneLinked(zone: HfZone, page: number): boolean {
    const own = ownSectionOf(page);
    return own > 0 && (own >= sets.length || !!sets[own][zone === 'header' ? 'headerLinked' : 'footerLinked']);
  }
  // Link to previous: linking drops the section's own zones for the previous one's (after
  // asking, where they differ); unlinking keeps a copy of those as its own. The zone reopens
  // on the same page, now editing where it comes from.
  async function toggleLink(zone: HfZone): Promise<void> {
    const page = editingPage, own = ownSectionOf(page);
    if (own < 1) return;
    const linked = zoneLinked(zone, page);
    const keys = zone === 'header' ? ['header', 'headerFirst', 'headerEven'] as const : ['footer', 'footerFirst', 'footerEven'] as const;
    if (!linked && keys.some((k) => !hfIsEmpty(sets[own][k]) && JSON.stringify(sets[own][k]) !== JSON.stringify(sets[own - 1][k]))
      && !confirm(zone === 'header' ? t().hf.linkHeaderConfirm : t().hf.linkFooterConfirm)) return;
    hfActive = null;
    await tick();
    const flag = zone === 'header' ? 'headerLinked' : 'footerLinked';
    const filled = linkZones([sets[0], ...withSection(extraHfSections, own)]).slice(1);
    // The zones it gives and takes are one step with the switch.
    flushPending();
    const was = sets, now = linkZones([sets[0], ...withSectionProps(filled, own, { [flag]: !linked }, own + 1)]);
    extraHfSections = now.slice(1);
    bodyEditor?.view.dispatch([...zoneSteps(was, now), ...takeStateSteps()].reduce((tr, step) => tr.step(step), bodyEditor.state.tr));
    await tick();
    startEdit(zone, page);
  }
  // The Header & Footer tab's Link to previous reads the open zone's link here.
  $effect(() => {
    if (!interactive) return;
    const zone = hfActive;
    publishHfLink(zone ? { zone, section: ownSectionOf(editingPage), linked: zoneLinked(zone, editingPage) } : null,
      zone ? () => void toggleLink(zone) : null);
    return () => publishHfLink(null, null);
  });
  function sectionFirstPage(index: number): number {
    return index === 0 ? 1 : sectionStartPages[index - 1] ?? 1;
  }
  // The first page showing a section's zones, which its measuring copies stand on.
  function zoneFirstPage(index: number): number {
    return sectionFirstPage(index) + (sharedStarts.includes(index) ? 1 : 0);
  }

  // Which variant a page shows, in precedence order: a section's own first page →
  // first (if on), other even pages → even (if on), everything else → default/odd.
  // Each variant, when on, always shows its own (possibly empty) zone.
  function variantFor(page: number, index = sectionOf(page)): HfVariant {
    const s = sets[index] ?? sets[0];
    if (s.differentFirstPage && page === sectionFirstPage(index)) return 'first';
    if (s.differentOddEven && isLeftPage(pageNumberAt(page))) return 'even';
    return 'default';
  }
  // The zone a page shows: its set and key, that zone's signature, and whether it holds
  // a frame behind the text.
  function zoneOf(zone: HfZone, page: number): { id: string; sig: string; bg: boolean } {
    const index = Math.min(sectionOf(page), setSig.length - 1);
    const key = zoneKey(zone, variantFor(page, index));
    return { id: `${index}:${key}`, sig: setSig[index][key], bg: setBehind[index][key] };
  }
  // A frame placed against the page takes its top from there (--page-y); the zone's own
  // distance below the page top is what its layer subtracts.
  const pageVar = (b: { top: number }, page: number) =>
    frameVarsOf(page, b.top - boxOf(page).top) + ` --hf-body-y: ${bodyTopOf(page)}px;`;
  // A measuring copy stands where its section's first page has the zone: a header at its
  // distance; a footer's top depends on its height, so its frames measure from the page top.
  const measureVar = (index: number, key: HfZoneKey) =>
    frameVarsOf(zoneFirstPage(index), key.startsWith('header') ? distancesOf(zoneFirstPage(index)).header : 0);


  // Page, the page count and chapter map (only where the zone shows them), its source
  // editor's DOM and version, the zone, the number the page shows and the fonts' version:
  // everything the action below re-runs on. The label is a parameter of its own because
  // numbering can change without the page doing so.
  type ZoneParams = [number, number, HTMLElement | undefined, unknown, HfZone, string, number, number];

  // The zone's tabs: static HTML no ProseMirror plugin reaches, in layout px, so only a new
  // text, width or late font invalidates them — the action re-runs on every transaction, in
  // each view of a page grid. The zones of one flush lay out together: one layout, not one each.
  const tabQueue = new Set<HTMLElement>();
  const tabsDirty = new WeakSet<HTMLElement>();
  const tabsWidth = new WeakMap<HTMLElement, string>();
  function layOutTabs(node: HTMLElement, changed: boolean) {
    if (changed) tabsDirty.add(node);
    if (!tabQueue.size) {
      queueMicrotask(() => {
        const zones = [...tabQueue].filter((z) => z.isConnected && (tabsDirty.has(z) || tabsWidth.get(z) !== z.style.width));
        tabQueue.clear();
        for (const z of zones) { tabsDirty.delete(z); tabsWidth.set(z, z.style.width); }
        layOutZoneTabs(zones);
        for (const root of zones.flatMap((z) => Array.from(z.querySelectorAll<HTMLElement>('.tiptap')))) { placeZoneFrames(root); fitFrameOverhang(root); }
      });
    }
    tabQueue.add(node);
  }

  // The number a page shows, and the label of it in its section's format (a roman
  // front matter) or the document's.
  function pageNumberAt(page: number): number {
    const starts = [pageNumbering.start, ...sets.slice(1).map((s) => s.pageNumberStart ?? null)];
    return printedPageNumber(page, sectionOf(page), starts, sectionFirstPage);
  }
  function pageLabel(page: number): string {
    return formatOrdinal(pageNumberAt(page), sets[sectionOf(page)]?.pageNumberFormat ?? pageNumbering.format);
  }

  const pageKey = (page: number) => `${pageLabel(page)} ${pageNumberAt(page)}`;

  // A page field in the body prints the label the zones do (pageField.ts).
  $effect(() => {
    const sheets = Array.from({ length: Math.max(1, numPages) }, (_, i) => i + 1);
    setPageLabels(sheets.map(pageLabel), sheets.map(pageNumberAt));
    setChapterStarts(chapterStarts);
  });

  function chapterText(el: Element, page: number, zone: HfZone): string {
    return chapterOn(chapterStarts, page, Number(el.getAttribute('data-level')) || 1, zone,
      (el.getAttribute('data-display') as ChapterDisplay | null) ?? 'name');
  }

  // What a field shows on a page: the chapter there, the page count or the page's label.
  // The count stays decimal, as the field LibreOffice and Word write does.
  function fieldText(el: Element, page: number, total: number, zone: HfZone): string {
    if (el.getAttribute('data-page-field') === 'chapter') return chapterText(el, page, zone);
    return el.hasAttribute('data-num-format') ? pageFieldText(el, 1, total, [], [pageNumberAt(page)]) : pageFieldText(el, 1, total, [pageLabel(page)]);
  }

  // Clone the zone's source, replace the placeholder text in every page-field span with
  // the real value (current page number, or the total page count), then lay out its tabs.
  // A zone that only moves to another page keeps its clone and has its fields' text
  // rewritten: inserting elements makes the browser recount every list in the document,
  // in each view of a page grid, on every row a scroll brings in.
  function fillZone(node: HTMLElement, params: ZoneParams) {
    let made: [HTMLElement | undefined, unknown] | null = null;
    let laidIn = -1;
    const apply = ([page, total, src, , zone, , version, fonts]: ZoneParams) => {
      let changed = !made || made[0] !== src || made[1] !== version;
      if (changed) {
        node.replaceChildren(...(src ? [src.cloneNode(true)] : []));
        made = [src, version];
        // Cut at the sheet the copy stands on, once it has its place there.
        if (node.querySelector('.textbox-node, [data-frame-place]')) requestAnimationFrame(() => {
          markHiddenText([...node.querySelectorAll<HTMLElement>('.textbox-node')]);
          cutZoneFrames(node);
        });
      }
      if (laidIn !== fonts) { laidIn = fonts; changed = true; }
      for (const el of Array.from(node.querySelectorAll('[data-page-field]'))) {
        const text = fieldText(el, page, total, zone);
        const only = el.firstChild;
        if (only instanceof Text && !only.nextSibling) {
          if (only.data !== text) { only.data = text; changed = true; }
        } else if (el.textContent !== text) { el.textContent = text; changed = true; }
      }
      layOutTabs(node, changed);
    };
    apply(params);
    return { update: apply };
  }

  // --- live editing of one zone ---
  let liveMount = $state<HTMLDivElement | null>(null);
  let activeContentPx = $state(0);
  let activeTrailingPx = $state(0);
  let editingPage = $state(1);
  // Set by a double-click (that page); null when editing is triggered externally
  // (Layout-panel buttons), where the current page is used instead.
  let pendingPage: number | null = null;
  $effect(() => { if (interactive) activePage = editingPage; });
  let liveZone: HfZone | null = null;
  let liveKey = ''; // section:variant the live editor writes to
  let liveId = $state(''); // hf:section:zoneKey, as the body's history names it
  // The section of the page being edited and the one whose zone it is, with the page's place
  // in its section: another client's section break moves all three.
  let live = { index: 0, uid: '', source: 0, sourceUid: '', variant: 'default' as HfVariant, offset: 0, switches: '' };
  const uidAt = (index: number) => (index > 0 ? sets[index]?.uid ?? '' : '');
  // After the sections changed: the open zone goes on as the same one, or closes with its section.
  function followSections(): void {
    const { index, uid, source, sourceUid } = live;
    if (uidAt(index) === uid && uidAt(source) === sourceUid && index < sets.length) return;
    const at = (u: string) => (u ? sets.findIndex((s) => s.uid === u) : 0);
    live = { ...live, index: at(uid), source: at(sourceUid) };
    if (live.index < 0 || live.source < 0) { if (theirs) zoneTaken(true); else hfActive = null; return; }
    liveKey = `${live.index}:${live.variant}`;
    liveId = `hf:${live.source}:${liveId.split(':')[2]}`;
  }

  // Another person's change took the open zone's page or variant: it goes on where a page
  // still shows it, else it closes. One's own switch opens what the page shows instead.
  const TAKEN_MS = 500;
  let theirs = false;
  let takenTimer: ReturnType<typeof setTimeout> | undefined;
  const switchesOf = (index: number) =>
    [sets[index]?.differentFirstPage, sets[index]?.differentOddEven, pageNumbering.start, ...sets.map((s) => s.pageNumberStart)].join();
  function zoneTaken(gone: boolean): void {
    clearTimeout(takenTimer);
    onZoneTaken?.();
    hfActive = null;
    if (gone) tellGone();
  }
  function shownOn(zone: HfZone, page: number): number | undefined {
    const shows = (p: number) => p <= numPages && !blankPages.includes(p)
      && zoneSource(sets, sectionOf(p), zone) === live.source && variantFor(p) === live.variant;
    const own = (p: number) => sectionOf(p) === live.index && shows(p);
    // The section's own pages are not laid out yet.
    if (live.index > sectionStartPages.length) return undefined;
    const pages = Array.from({ length: numPages }, (_, i) => i + 1);
    return [page, sectionFirstPage(live.index) + live.offset, ...pages].find(own) ?? pages.find(shows);
  }
  function followZone(zone: HfZone, page: number): void {
    const to = shownOn(zone, page);
    if (to) {
      clearTimeout(takenTimer);
      takenTimer = undefined;
      const index = sectionOf(to);
      if (index !== live.index) live = { ...live, index, uid: uidAt(index), offset: to - sectionFirstPage(index) };
      liveKey = `${index}:${live.variant}`;
      if (to === page) return;
      editingPage = to;
      if (hfEditor) revealCaretAfterLayout(hfEditor.view, () => false);
      return;
    }
    takenTimer ??= setTimeout(function look() {
      const body = bodyEditor?.view;
      if (body && isPaginating(body)) { takenTimer = setTimeout(look, TAKEN_MS); return; }
      takenTimer = undefined;
      if (hfActive === zone && hfEditor && !shownOn(zone, editingPage)) zoneTaken(true);
    }, TAKEN_MS);
  }

  // Which HfSet field a zone + variant is.
  const zoneKey = (zone: HfZone, variant: HfVariant): HfZoneKey =>
    (zone + (variant === 'first' ? 'First' : variant === 'even' ? 'Even' : '')) as HfZoneKey;

  function zoneDoc(index: number, zone: HfZone, variant: HfVariant): HfDoc {
    return (sets[index] ?? sets[0])[zoneKey(zone, variant)];
  }
  // Section 1's zones are separate bindable props; a later section's live in the array,
  // replaced whole so the reassignment reaches App (which persists it).
  function writeZone(index: number, key: HfZoneKey, doc: HfDoc): void {
    if (index > 0) {
      extraHfSections = extraHfSections.map((s, i) => (i === index - 1 ? { ...s, [key]: doc } : s));
    } else if (key === 'header') headerDoc = doc;
    else if (key === 'footer') footerDoc = doc;
    else if (key === 'headerFirst') headerFirstDoc = doc;
    else if (key === 'footerFirst') footerFirstDoc = doc;
    else if (key === 'headerEven') headerEvenDoc = doc;
    else footerEvenDoc = doc;
  }
  function emptyDoc(): HfDoc {
    return { type: 'doc', content: [{ type: 'paragraph' }] };
  }

  // A zone opened while it is still empty starts on LibreOffice's header/footer stops, so
  // chapter\tcentre\tpage number needs no dialog. Only where nothing is set yet: a zone
  // that carries text or stops of its own keeps them.
  function startingDoc(index: number, zone: HfZone, variant: HfVariant, page: number): HfDoc {
    const doc = zoneDoc(index, zone, variant) ?? emptyDoc();
    const para = doc?.content?.[0] as { attrs?: Record<string, unknown> } | undefined;
    if (!doc || !para || !hfIsEmpty(doc) || para.attrs?.tabStops) return doc;
    const stops = zoneDefaultStops(contentWidthOf(page) / PX_PER_CM);
    return stops ? { ...doc, content: [{ ...para, attrs: { ...para.attrs, tabStops: stops } }] } : doc;
  }

  // Not every phone makes a double click of two taps.
  let lastTap = { key: '', at: 0 };
  function tapped(zone: HfZone, page: number) {
    if (!interactive || !matchMedia('(pointer: coarse)').matches) return;
    const key = `${zone}:${page}`, at = performance.now();
    if (lastTap.key === key && at - lastTap.at < 400) startEdit(zone, page);
    lastTap = { key, at };
  }

  // An open zone of the same kind closes first: another page's may be another section's.
  async function startEdit(zone: HfZone, page: number) {
    if (hfActive === zone && page !== editingPage) {
      hfActive = null;
      await tick();
    }
    pendingPage = page;
    hfActive = zone; // the $effect below mounts the live editor
  }

  function destroyLive() {
    hfEditor?.destroy();
    hfEditor = null;
    liveZone = null;
  }

  // Mount / swap / unmount the single live editor as hfActive changes. Driven from
  // double-click (sets editingPage) or the Layout-panel buttons (use currentPage).
  $effect(() => {
    // A split view's second layer only draws: the one live zone editor belongs to the
    // pane that owns the bindings, or both would write the same document.
    if (!interactive) return;
    const zone = hfActive;
    const mount = liveMount; // read unconditionally so it's always a tracked dep
    if (!zone) {
      if (hfEditor) destroyLive();
      return;
    }
    if (!mount) return;
    if (hfEditor && liveZone === zone) {
      // A first-page or odd/even flag flipped under the edited page: stay in the zone
      // and swap to the variant that page now shows.
      const page = untrack(() => editingPage);
      const index = sectionOf(page);
      if (theirs && live.switches === switchesOf(live.index)) { followZone(zone, page); return; }
      if (liveKey === `${index}:${variantFor(page, index)}`) return;
      // Its section moved, by a break or text put in ahead: the zone goes along once the
      // pages are laid out.
      if (index !== live.index && live.index < sets.length) {
        if (live.index > sectionStartPages.length) return;
        const start = sectionFirstPage(live.index);
        const to = [start + live.offset, zoneFirstPage(live.index)].find((p) => p <= numPages && sectionOf(p) === live.index && variantFor(p, live.index) === live.variant);
        if (to) { editingPage = to; return; }
      }
      pendingPage = page;
    }
    // In a session a zone someone else has open stays shut; its tag says who (below).
    const page = pendingPage ?? currentPage, at = sectionOf(page);
    const target = `hf:${zoneSource(sets, at, zone)}:${zoneKey(zone, variantFor(page, at))}`;
    // Reading along or under Restrict Editing, no zone opens.
    if (untrack(reading) || untrack(restrictionMode)) {
      pendingPage = null;
      hfActive = null;
      return;
    }
    if (untrack(() => zoneHolder(target))) {
      pendingPage = null;
      refuse(target);
      hfActive = null;
      return;
    }
    if (hfEditor) destroyLive();

    editingPage = pendingPage ?? currentPage;
    pendingPage = null;
    liveZone = zone;
    // Which section and variant this edit session targets — fixed for its lifetime.
    const editingIndex = sectionOf(editingPage);
    const editingVariant = variantFor(editingPage, editingIndex);
    // A zone linked to the previous section's is that zone: it is edited where it comes from.
    const sourceIndex = zoneSource(sets, editingIndex, zone);
    live = {
      index: editingIndex, uid: uidAt(editingIndex), source: sourceIndex, sourceUid: uidAt(sourceIndex),
      variant: editingVariant, offset: editingPage - sectionFirstPage(editingIndex), switches: switchesOf(editingIndex),
    };
    theirs = false;
    clearTimeout(takenTimer);
    takenTimer = undefined;
    liveKey = `${editingIndex}:${editingVariant}`;
    liveId = `hf:${sourceIndex}:${zoneKey(zone, editingVariant)}`;
    // As in the body: other applications get resolved styles, built on the first copy.
    let clipSerializer: DOMSerializer | null = null;
    const clipboardHtml = { serializeFragment: (...args: Parameters<DOMSerializer['serializeFragment']>) =>
      (clipSerializer ??= selfContainedSerializer(boxClipboardSerializer(ed.schema), () => ed.view.dom)).serializeFragment(...args),
    } as DOMSerializer;
    const ed = new Editor({
      element: mount,
      extensions: [
        ...zoneExtensions(zone === 'header' ? t().hf.headerPlaceholder : t().hf.footerPlaceholder, true, () => frameGeoOf(editingPage)),
        ZoneHistory.configure({ body: () => bodyEditor, id: () => untrack(() => liveId) }),
      ],
      content: startingDoc(editingIndex, zone, editingVariant, editingPage) as Content,
      // No autofocus: its scrollIntoView nudges the page so the just-clicked zone
      // appears to jump. Focus the zone explicitly without scrolling instead.
      // Deferred: leaving a zone removes this DOM mid-render, and the blur ProseMirror
      // dispatches then would tick state while Svelte is still flushing.
      onTransaction: ({ editor }) => {
        placeZoneFrames(editor.view.dom as HTMLElement);
        fitFrameOverhang(editor.view.dom as HTMLElement);
        queueMicrotask(() => hfTick++);
      },
      // A picture fetched for a paste here lands when the zone is next open or edited; one
      // nobody present will bring settles then.
      onCreate: ({ editor }) => { fillPastedPictures(editor.view); dropOrphanPictures(editor.view); },
      onUpdate: ({ editor }) => {
        fillPastedPictures(editor.view);
        writeZone(live.source, zoneKey(zone, editingVariant), editor.getJSON() as HfDoc);
      },
      editorProps: {
        scrollMargin: scrollMarginBelowBar(() => mount),
        // As in the body: a size-less box a foreign paste wraps blocks in is spilled back.
        transformPastedHTML: (html, view) => localPastedHtml(html, { view: () => view }),
        transformPasted: (slice) => ownNumberings(unwrapPastedBoxes(plainPastedSpaces(slice))),
        clipboardSerializer: clipboardHtml,
        clipboardTextSerializer: (slice) => plainText(slice.content),
        handleDOMEvents: { mousedown: readClickCaret, ...pictureEvents(() => hfEditor) },
        handleKeyDown: (_view, event) => {
          if (event.key === 'Escape') {
            hfActive = null;
            return true;
          }
          return false;
        },
      },
    });
    // Focused first: WebKit does so inside the command, and what the focus repairs (a table
    // at the end) would leave the command's transaction stale.
    ed.view.dom.focus({ preventScroll: true });
    ed.commands.focus('end', { scrollIntoView: false });
    hfEditor = ed;
    zoneOpened(zone, ed);
    // A zone opened from the ribbon is at the top or foot of the caret's page, maybe a
    // screen away: scrolled to only then, so a double-clicked one stays put. After what
    // `zoneOpened` puts in, whose caret is the one to show.
    revealCaretAfterLayout(ed.view, () => false);
  });

  // Claimed while open, also when a session starts under it. Two who opened it at once
  // before either heard of the other: the higher client id gives way, its typing may go.
  $effect(() => {
    if (interactive) claimZone(hfEditor ? liveId : null, editingPage);
  });
  $effect(() => {
    if (!interactive || !hfEditor || !yieldsZone(liveId)) return;
    refuse(liveId);
    zoneTaken(false);
  });
  let refused = $state('');
  let refusedTimer: ReturnType<typeof setTimeout> | undefined;
  function refuse(id: string) {
    refused = id;
    clearTimeout(refusedTimer);
    refusedTimer = setTimeout(() => (refused = ''), 1200);
  }

  // An undo or redo on the body's stack that reaches a zone puts that zone's content back,
  // in the open zone's editor too (off its own history, which only groups new edits).
  $effect(() => {
    const body = bodyEditor;
    if (!interactive || !body) return;
    const restore = ({ transaction }: { transaction: Transaction }) => {
      const layout = transaction.steps.some((s) => s instanceof StateStep && s.id === 'layout');
      if (transaction.getMeta(STATE_THEIRS) || redraws(transaction, true)) {
        theirs = true;
        if (layout) live.switches = switchesOf(live.index);
      } else if (layout) theirs = false;
      if (!isUndoRedo(transaction) && !transaction.getMeta(ZONE_SETTLED)) return;
      if (hfEditor && layout) followSections();
      for (const step of transaction.steps) {
        if (!(step instanceof StateStep)) continue;
        const [kind, index, key] = step.id.split(':');
        if (kind !== 'hf' || Number(index) >= sets.length) continue;
        writeZone(Number(index), key as HfZoneKey, step.to as HfDoc);
        const ed = hfEditor;
        if (!ed || step.id !== liveId) continue;
        const at = ed.state.selection.from;
        ed.chain().setMeta('addToHistory', false).setMeta(RECORDING, true).setContent((step.to ?? emptyDoc()) as Content, { emitUpdate: false })
          .command(({ tr }) => { tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at, tr.doc.content.size)))); return true; })
          .run();
      }
    };
    body.on('transaction', restore);
    return () => body.off('transaction', restore);
  });

  // The review reaches every zone the pages show, open or not.
  $effect(() => {
    if (!interactive) return;
    const disconnect = connectZones({
      body: () => bodyEditor,
      list: () => sets.flatMap((s, i) => HF_ZONE_KEYS
        .filter((key) => (!key.endsWith('First') || s.differentFirstPage) && (!key.endsWith('Even') || s.differentOddEven))
        .map((key) => ({ id: `hf:${i}:${key}`, doc: s[key], linked: i > 0 && !!s[key.startsWith('header') ? 'headerLinked' : 'footerLinked'] }))),
      open: openZoneOf,
      live: () => (hfEditor ? liveId : null),
      close: async (ready) => {
        hfActive = null;
        await tick();
        // After the body took the keys back (Editor.svelte, a microtask on).
        setTimeout(ready);
      },
    });
    const body = bodyEditor;
    body?.on('update', repaint);
    untrack(repaint);
    return () => { body?.off('update', repaint); disconnect(); };
  });
  $effect(() => {
    void setSig;
    untrack(repaint);
  });

  // The first page that shows the zone, in the zone's editor.
  async function openZoneOf(id: string, ready: (editor: Editor) => void) {
    const [, section, key] = id.split(':');
    const index = Number(section), variant: HfVariant = key.endsWith('First') ? 'first' : key.endsWith('Even') ? 'even' : 'default';
    const page = Array.from({ length: numPages }, (_, i) => i + 1).find((p) => sectionOf(p) === index && variantFor(p, index) === variant);
    if (!page) return;
    if (!hfEditor || liveId !== id) {
      hfActive = null;
      await tick();
      startEdit(key.startsWith('header') ? 'header' : 'footer', page);
      await tick();
    }
    if (hfEditor) ready(hfEditor);
  }

  // The field texts the live zone last showed; a change in them is not a document change,
  // so nothing else tells its tab plugin that the advances it measured are stale.
  let liveFieldText = '';
  let liveFonts = 0;

  // Keep the live editor's own page-field spans showing the edited page / total.
  $effect(() => {
    void hfTick;
    void numPages;
    void editingPage;
    if (!liveMount) return;
    for (const el of Array.from(liveMount.querySelectorAll('[data-page-field]'))) {
      el.textContent = fieldText(el, editingPage, numPages, hfActive ?? 'header');
    }
    const shownText = Array.from(liveMount.querySelectorAll('[data-page-field]'), (el) => el.textContent).join('\u0001');
    if (shownText !== liveFieldText || liveFonts !== fontVersion) {
      liveFieldText = shownText;
      liveFonts = fontVersion;
      // A wider number, or a font arriving late, moves what a right tab stop aligns; without this
      // the segment keeps the advance of the old one and wraps the zone onto a second line.
      hfEditor?.view.dispatch(hfEditor.state.tr.setMeta(FORCE_PAGE_RECALC, true).setMeta('addToHistory', false));
    }
    // Content height (unscaled by the zoom transform) drives the active zone's frame.
    const tt = liveMount.querySelector('.tiptap') as HTMLElement | null;
    activeContentPx = tt ? tt.offsetHeight - fitFrameOverhang(tt) : 0;
    // A rendered trailing break adds one caret line past the real content; measure that
    // line height (the CSS var below shifts the editor down so it overflows the anchor).
    const last = tt?.lastElementChild;
    const p = last instanceof HTMLParagraphElement ? last : null;
    // Only past real content: in an empty zone that break is the caret line itself, and
    // discounting it would drop the placeholder a line below the anchored edge. Past a frame
    // out of the line it is the line of the paragraph's own mark (editor.css).
    const tb = p && p.childNodes.length > 1 && !p.hasAttribute('data-mark-line') ? (p.querySelector(':scope > br.ProseMirror-trailingBreak') as HTMLElement | null) : null;
    const lineH = p ? parseFloat(getComputedStyle(p).lineHeight) : 0;
    activeTrailingPx = tb && getComputedStyle(tb).display !== 'none' && Number.isFinite(lineH) ? lineH : 0;
  });

  function insertField(kind: 'pageNumber' | 'pageCount' | 'chapterField') {
    insertPageField(hfEditor, kind);
  }

  // Word's Remove Header/Footer: the open zone emptied, one undo step, and closed.
  function removeZone() {
    hfEditor?.commands.clearContent(true);
    hfActive = null;
  }
</script>

<!-- Only the measuring pane runs it: every pane renders the same zones, and a second
     writer would just re-report the same heights. -->
<div class="hf-measure" aria-hidden="true" bind:this={measureRoot}>
  {#each sets as set, i}
    {#each HF_ZONE_KEYS as key}
      <div class="hf-zone hf-measure-box" class:hf-framed={!!frameOf(i, key)} data-zone="{i}:{key}" use:pageDir={pageRtl} style="width: {contentWidthOf(zoneFirstPage(i))}px;{frameVars(frameOf(i, key), key.startsWith('header'))}{measureVar(i, key)}">
        {#if setSig[i]?.[key]}
          <div data-zone-source use:staticZone={[`${i}:${key}`, set[key]]}></div>
        {/if}
      </div>
    {/each}
  {/each}
  {#each filledZones.list as f (f.key)}
    {@const sig = setSig[f.index]?.[f.zoneKey] ?? ''}
    <div
      class="hf-zone hf-measure-box"
      class:hf-framed={!!frameOf(f.index, f.zoneKey)}
      data-filled={f.key}
      use:pageDir={pageRtl}
      style="width: {contentWidthOf(f.page)}px;{frameVars(frameOf(f.index, f.zoneKey), f.zone === 'header')}{measureVar(f.index, f.zoneKey)}"
      use:fillZone={[f.page, sig.includes('"pageCount"') ? numPages : 0, sources[f.id], sig.includes('"chapterField"') ? chapterStarts : null, f.zone, pageKey(f.page), sourceVersion, fontVersion]}
    ></div>
  {/each}
</div>

<!-- Own layer below the body (z-index -1 against .paper's zoom stacking context), so a
     frame behind the text sits under it the way LibreOffice paints it: a second clone of
     the zone with only those frames showing, laid out exactly as the zone above it. -->
<div class="hf-bg-layer">
  {#each pages as p}
    {#each ['header', 'footer'] as const as zone}
      {@const { id, sig, bg } = zoneOf(zone, p)}
      {#if bg && !(interactive && hfActive === zone && editingPage === p)}
        {@const zb = zoneBox(zone, p)}
        <div
          class="hf-zone hf-zone-bg hf-{zone}"
          class:hf-clipped={clipOf(zone, p) !== null}
          class:hf-framed={!!pageFrameOf(zone, p)}
          style={boxStyle(zb) + pageVar(zb, p) + pageFrameVars(zone, p)}
          use:pageDir={pageRtl}
          use:fillZone={[p, sig.includes('"pageCount"') ? numPages : 0, sources[id], sig.includes('"chapterField"') ? chapterStarts : null, zone, pageKey(p), sourceVersion, fontVersion]}
        ></div>
      {/if}
    {/each}
  {/each}
</div>

<div class="hf-layer">
  {#each pages as p}
    {#each ['header', 'footer'] as const as zone}
      {#if !(interactive && hfActive === zone && editingPage === p)}
        {@const { id, sig, bg } = zoneOf(zone, p)}
        {@const total = sig.includes('"pageCount"') ? numPages : 0}
        {@const chapters = sig.includes('"chapterField"') ? chapterStarts : null}
        {@const src = sig ? sources[id] : undefined}
        {@const zb = zoneBox(zone, p)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          class="hf-zone hf-{zone}"
          class:hf-empty={!sig}
          class:hf-has-bg={bg}
          class:hf-clipped={clipOf(zone, p) !== null}
          class:hf-framed={!!pageFrameOf(zone, p)}
          data-zone={id}
          data-hf-label={zone === 'header' ? t().hf.addHeaderHint : t().hf.addFooterHint}
          style={boxStyle(zb) + pageVar(zb, p) + pageFrameVars(zone, p) + (interactive ? hitVars(zone, p, zb) : '')}
          ondblclick={() => interactive && startEdit(zone, p)}
          onclick={() => tapped(zone, p)}
          role="button"
          tabindex="-1"
          use:pageDir={pageRtl}
          use:fillZone={[p, total, src, chapters, zone, pageKey(p), sourceVersion, fontVersion]}
        ></div>
        {@const holder = zoneHolder(`hf:${id}`)}
        {#if holder}
          <div class="hf-tag hf-held ui-dir" class:hf-refused={refused === `hf:${id}`} style="top: {zb.top}px; left: {zb.left}px; --hf-held: {holder.color || 'var(--color-primary)'};">{t().hf.heldBy(nameIsland(holder.name))}</div>
        {/if}
      {/if}
    {/each}
  {/each}

  <!-- Where each zone another person holds is open, on their page, for a jump to it. -->
  {#each heldZones() as [zid, holder] (zid)}
    {@const kind = /:header/.test(zid) ? 'header' : 'footer'}
    <div class="hf-peer-mark" data-zone-peer={holder.id} style={boxStyle(zoneBox(kind, Math.min(holder.page, Math.max(1, numPages)))) + `--hf-held: ${holder.color || 'var(--color-primary)'};`}></div>
  {/each}

  {#if interactive && hfActive}
    {@const box = activeZoneBox(hfActive, editingPage)}
    {@const index = sectionOf(editingPage)}
    {@const variant = variantFor(editingPage, index)}
    <div class="hf-zone hf-{hfActive} hf-active" class:hf-clipped={clipOf(hfActive, editingPage) !== null} class:hf-framed={!!pageFrameOf(hfActive, editingPage)} style={boxStyle(box) + pageVar(box, editingPage) + pageFrameVars(hfActive, editingPage) + ` --hf-tb-offset: ${-activeTrailingPx}px;`} use:pageDir={pageRtl} bind:this={liveMount}></div>
    <div class="hf-tag ui-dir" style="top: {box.top}px; left: {box.left}px;">
      {hfActive === 'header'
        ? (variant === 'first' ? t().hf.firstPageHeader : variant === 'even' ? t().hf.evenPageHeader : t().hf.headerLabel)
        : (variant === 'first' ? t().hf.firstPageFooter : variant === 'even' ? t().hf.evenPageFooter : t().hf.footerLabel)}{sets.length > 1 || sectionStartPages.length
        ? ` · ${t().hf.section} ${ownSectionOf(editingPage) + 1}`
        : ''}{zoneLinked(hfActive, editingPage) ? ` · ${t().hf.sameAsPrevious}` : ''}
    </div>
    {#if floatingToolbars()}
    <!-- On the body's side of the zone, so it covers no logo there. -->
    <div class="hf-bar ui-dir" class:hf-bar-under={hfActive === 'header'} style="top: {hfActive === 'header' ? box.top + box.height : box.top}px; left: {box.left + box.width}px; --zone-width: {box.width}px;">
      <span class="hf-bar-label">{t().hf.insert}</span>
      <button class="hf-bar-btn" title={t().hf.pageNumberTitle} onmousedown={(e) => e.preventDefault()} onclick={() => insertField('pageNumber')}>{t().hf.pageNumber}</button>
      <button class="hf-bar-btn" data-cmd="hfPageCount" title={t().hf.pageCountTitle} onmousedown={(e) => e.preventDefault()} onclick={() => insertField('pageCount')}>{t().hf.pageCount}</button>
      <button class="hf-bar-btn" data-cmd="hfChapter" title={t().hf.chapterTitle} onmousedown={(e) => e.preventDefault()} onclick={() => insertField('chapterField')}>{t().hf.chapter}</button>
      {#if ownSectionOf(editingPage) > 0}
        {@const linked = zoneLinked(hfActive, editingPage)}
        <span class="hf-bar-sep"></span>
        <button class="hf-bar-btn" class:hf-bar-on={linked} data-cmd="hfLinkPrevious" aria-pressed={linked}
          title={hfActive === 'header' ? t().hf.linkHeaderTitle : t().hf.linkFooterTitle}
          onmousedown={(e) => e.preventDefault()} onclick={() => toggleLink(hfActive!)}>{t().hf.linkToPrevious}</button>
      {/if}
      <span class="hf-bar-sep"></span>
      <button class="hf-bar-btn" data-cmd="hfRemove" onmousedown={(e) => e.preventDefault()} onclick={removeZone}>{hfActive === 'header' ? t().hf.removeHeader : t().hf.removeFooter}</button>
      <button class="hf-bar-btn hf-bar-done" data-cmd="closeHf" title={t().hf.doneTitle} onmousedown={(e) => e.preventDefault()} onclick={() => (hfActive = null)}>{t().hf.done}</button>
    </div>
    {/if}
  {/if}
</div>

<style>
  /* Sits inside the scaled .paper, like .band-layer. Zones opt back into pointer
     events so the margin areas are double-clickable to edit (Word behaviour). */
  .hf-layer {
    position: absolute;
    inset: 0;
    z-index: 22;
    pointer-events: none;
  }

  .hf-bg-layer {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
  }
  /* The background clone shows the frames behind the text and nothing else; the zone
     above shows everything but them. The one being edited shows them all, on top. */
  .hf-zone-bg {
    pointer-events: none;
  }
  .hf-zone-bg::after {
    content: none;
  }
  .hf-zone-bg :global(*) {
    visibility: hidden;
  }
  .hf-zone-bg :global([data-wrap='through']:not([data-in-front])),
  .hf-zone-bg :global([data-wrap='through']:not([data-in-front]) *) {
    visibility: visible;
  }
  .hf-has-bg:not(.hf-active) :global([data-wrap='through']:not([data-in-front])) {
    visibility: hidden;
  }

  /* A frame placed against the page is placed from the zone box (its containing block,
     so neither the editor nor its paragraph may take a position of their own): its x in
     the text column, which is the zone's, and its y from the page top, which the zone
     sits --hf-page-y below. Out of the flow, it leaves the zone's height alone. */
  .hf-zone :global(.tiptap),
  .hf-zone :global(:is(p, h1, h2, h3, h4, h5, h6, h7, h8, h9, h10):has(> [data-page-y])) {
    position: static !important;
    --line-shift: 0px !important; /* static, its lines do not shift, nor do its other frames */
  }
  .hf-zone :global([data-page-y]) {
    margin: 0 !important;
    left: var(--page-x);
    top: calc(var(--page-y) - var(--hf-page-y, 0px));
  }
  /* On a left page of mirrored margins the zone stands elsewhere, a frame counted from the sheet
     does not; in a cell it counts from the cell. */
  .hf-zone :global([data-sheet-x]:not(:is(td, th, .textbox-content) *)) {
    translate: calc(0px - var(--hf-mirror, 0px));
  }
  .hf-zone :global([data-from-body]) {
    top: calc(var(--hf-body-y, 0px) + var(--page-y) - var(--hf-page-y, 0px));
  }
  /* Its margins count from the zone's edge: a spacer keeping the text clear of it
     (paragraphFrame.ts) moves the place in the line. */
  .hf-zone :global(:is([data-wrap='left'], [data-wrap='right']):not([data-page-x])) {
    inset-inline-start: 0;
  }
  /* A frame's gap below it makes the zone no taller (measured: a footer rule with a
     2.5mm gap cost a long report three pages against LibreOffice). */
  .hf-zone :global([data-wrap]) {
    margin-bottom: 0 !important;
  }

  .hf-measure {
    position: absolute;
    top: 0;
    left: -10000px;
    visibility: hidden;
    pointer-events: none;
  }
  /* Its frames count from it, as they do from the zone on the page. */
  .hf-measure .hf-zone {
    position: relative;
    height: auto;
  }
  /* The space above a footer's first block carries the zone's own gap to the body
     (import/odt.ts), so it is measured (.hf-measure) but not drawn: drawn, it would
     push the text off the page. */
  .hf-footer:not(.hf-framed) :global(.tiptap > :first-child) {
    --space-before: 0 !important;
  }

  .hf-zone {
    position: absolute;
    display: flex;
    flex-direction: column;
    pointer-events: auto;
    /* Content taller than the margin band spills into the margin (footer up, header
       down) — the zone auto-grows; the anchored edge stays put. */
    overflow: visible;
    --font-west: 'Liberation Serif', 'Times New Roman';
    --font-tail: var(--font-serif);
    font-family: var(--font-west), var(--font-asian, var(--font-tail)), var(--font-tail);
    font-size: 12pt;
    color: var(--color-page-text);
    cursor: text;
  }

  .hf-header {
    justify-content: flex-start;
  }
  /* A zone past its share of the page shows its start and cuts the rest, as LibreOffice
     does; the edited one scrolls instead, so the caret stays in view. */
  .hf-zone.hf-clipped {
    justify-content: flex-start;
    overflow: clip;
  }
  .hf-active.hf-clipped {
    overflow-y: auto;
  }
  .hf-footer {
    justify-content: flex-end;
  }

  /* The margin band around the zone, double-clickable like the zone itself. Not on the
     edited zone, where it would swallow the clicks into the live editor. */
  /* A frame selected in the body keeps its own stacking (behind the text too), so its
     handles can lie under a zone: the zones let the presses through meanwhile (pickFrame). */
  :global(.paper.frame-picked) .hf-zone:not(.hf-active) {
    pointer-events: none;
  }
  .hf-zone:not(.hf-active)::after {
    content: '';
    position: absolute;
    top: var(--hit-top, 0);
    bottom: var(--hit-bottom, 0);
    left: var(--hit-left, 0);
    right: var(--hit-right, 0);
  }

  /* Empty zone: invisible until hovered, then show a faint double-click hint. */
  .hf-empty::before {
    content: attr(data-hf-label);
    color: var(--color-text-muted);
    font-size: 0.9rem;
    font-family: var(--font-sans);
    opacity: 0;
    transition: opacity 0.12s;
  }
  .hf-footer.hf-empty::before {
    margin-top: auto;
  }
  .hf-empty:hover::before {
    opacity: 0.6;
  }

  /* Boundary affordance: a single dashed line at the edge facing the page body
     (footer top, header bottom) instead of a rectangle around the content. */
  .hf-active::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    border-top: 1px dashed var(--color-primary);
    pointer-events: none;
  }
  .hf-active.hf-footer::after {
    top: 0;
  }
  .hf-active.hf-header::after {
    bottom: 0;
  }

  /* Zone label tab, pinned to the zone's top-left corner. */
  .hf-tag {
    position: absolute;
    transform: translateY(calc(-100% - 2px));
    z-index: 150;
    padding: 1px 6px;
    background: var(--color-primary);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.68rem;
    letter-spacing: 0.02em;
    border-radius: calc(var(--radius) - 3px) calc(var(--radius) - 3px) 0 0;
    pointer-events: none;
    white-space: nowrap;
    user-select: none;
  }

  .hf-held {
    background: var(--hf-held);
  }

  .hf-refused {
    animation: hf-refused 0.4s ease-in-out 2;
  }

  @keyframes hf-refused {
    50% { transform: translateY(calc(-100% - 2px)) scale(1.15); }
  }

  .hf-peer-mark { position: absolute; pointer-events: none; border-radius: 2px; }
  :global(.hf-peer-mark.collab-flash) { animation: collab-flash 1.6s ease-out; }

  @media print {
    .hf-held, .hf-peer-mark { display: none; }
  }

  /* A zone's editor (live, source or clone) is a `.tiptap`, so it takes the body's block
     rules; the root's own page rules (96px padding, 1123px min-height, page gradient)
     are reset here — higher specificity, plus !important for the gradient. */
  .hf-zone :global(.tiptap) {
    padding: 0;
    min-height: 0;
    width: 100%;
    background: none !important;
    box-shadow: none;
    /* The zone's own size, which follows the document's default style — not the 12pt
       `.paper .tiptap` puts on the body. */
    font-size: inherit;
    line-height: 1.15;
    outline: none;
    /* Keep the editable root at its content height (min-height:0 would otherwise let
       the flex column shrink it to the band, hiding lines and misreporting height). */
    flex-shrink: 0;
    /* Drop the editor by the trailing-break line so the caret line overflows past the
       anchored edge while the real content stays put (set per active zone). */
    margin-bottom: calc(var(--hf-tb-offset, 0px) + var(--hf-frame-gap-b, 0px) - var(--frame-overhang, 0px));
    /* A framed area (frameVars); unframed, each variable falls back to nothing. */
    margin-top: var(--hf-frame-gap-t, 0px);
    border-top: var(--hf-frame-bt, none);
    border-right: var(--hf-frame-br, none);
    border-bottom: var(--hf-frame-bb, none);
    border-left: var(--hf-frame-bl, none);
    box-sizing: border-box;
  }
  .hf-zone.hf-framed :global(.tiptap) {
    padding: var(--hf-frame-pad);
    background: var(--hf-frame-bg, none) !important;
    min-height: var(--hf-frame-min, 0px);
  }
  .hf-zone :global([data-page-field]) {
    white-space: pre;
  }
  /* A chapter's name wraps like any text; inherited, as measuring a tab turns wrapping off. */
  .hf-zone :global([data-page-field='chapter']) {
    white-space: inherit;
  }

  .hf-bar {
    position: absolute;
    transform: translate(calc(-100% - 4px), -100%);
    z-index: 151;
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px 4px;
    background: var(--color-surface);
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.14);
    pointer-events: auto;
    white-space: nowrap;
  }

  .hf-bar-under { transform: translate(calc(-100% - 4px), 14px); }

  .hf-bar-label {
    padding: 0 4px 0 2px;
    color: var(--color-text-muted);
    font-family: var(--font-sans);
    font-size: 0.7rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    user-select: none;
  }

  .hf-bar-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 1.8rem;
    padding: 0 0.55rem;
    border: none;
    border-radius: calc(var(--radius) - 2px);
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    white-space: nowrap;
    cursor: pointer;
    transition: background 0.12s;
  }
  .hf-bar-btn:hover {
    background: var(--color-btn-hover);
  }
  /* The accent as text: the fill tone carries white and is too dark on the dark chrome. */
  .hf-bar-on {
    background: var(--color-btn-hover);
    color: var(--w-accent);
  }
  .hf-bar-done {
    color: var(--w-accent);
    font-weight: 600;
  }

  .hf-bar-sep {
    width: 1px;
    align-self: stretch;
    margin: 3px 2px;
    background: var(--color-border);
  }

  /* Where touch is the main pointer: as large on the screen at any zoom (`--per-px`), on as
     many rows as the zone's width takes. */
  @media (pointer: coarse) {
    .hf-bar {
      flex-wrap: wrap;
      box-sizing: border-box;
      width: max-content;
      max-width: var(--zone-width);
    }
    /* Over a selected frame hanging out of the zone, which has an arrow and a bar of its own. */
    .hf-active:has(:global(.image-selected, .textbox-selected)) ~ .hf-bar { display: none; }
    .hf-bar-label { font-size: calc(0.7rem * var(--per-px, 1)); }
    .hf-bar-btn {
      height: calc(2rem * var(--per-px, 1));
      padding: 0 calc(0.5rem * var(--per-px, 1));
      font-size: calc(0.8rem * var(--per-px, 1));
    }
  }
</style>
