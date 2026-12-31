<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { selectFrameAt } from '../editor/frameSelect';
  import { tick as settle } from 'svelte';
  import { chapterMoveTo, headingNumbers, hiddenHeadings, shownOutline, type OutlineEntry } from '../editor/extensions/outline';
  import { HeldNode } from '../editor/held';
  import { tellGone } from '../collab/gone.svelte';
  import { flushPending } from '../editor/extensions/stateHistory';
  import { comments } from '../editor/extensions/comment';
  import { styleSheet } from '../styles/sheet.svelte';
  import { selectRange } from './reviewItems';
  import { panesCover } from './paneCover.svelte';
  import { bookmarks, goToTarget } from '../editor/extensions/bookmark';
  import type { MenuEntry } from '../editor/contextMenuItems';
  import BookmarkRow from './BookmarkRow.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import PaneResize from './PaneResize.svelte';
  import PageThumbnails from './PageThumbnails.svelte';
  import NavigatorSearch from './NavigatorSearch.svelte';
  import { searchMatches } from '../editor/extensions/searchReplace';
  import type { PageBox } from '../utils/pageStrip';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import { t, uiRtl } from '../i18n/i18n.svelte';
  import { navigatorSettings, setNavigator, NAVIGATOR_TABS, NAVIGATOR_WIDTH, type NavigatorTab } from '../storage/navigator.svelte';
  import { editsHeld } from '../collab/reading.svelte';
  import { clampPaneWidth, dockSide } from '../storage/panes.svelte';

  // LibreOffice's Navigator and Word's Navigation pane: the chapters of the document as a
  // tree to fold, click to jump, and the chapter operations beside them and on a right
  // click. The other tabs list the bookmarks and the tables and pictures to jump to.
  let { editor, tick, pages = [], currentPage = 1, onShowPage = () => {}, onClose }: {
    editor: Editor | null;
    tick: number;
    /** The sheets and the page being read, for the pages tab's thumbnails. */
    pages?: PageBox[];
    currentPage?: number;
    onShowPage?: (page: number) => void;
    onClose: () => void;
  } = $props();

  const settings = $derived(navigatorSettings());
  const left = $derived(dockSide(settings.side) === 'left');

  const MIN_WIDTH = 180;
  const width = $derived(clampPaneWidth(settings.width, MIN_WIDTH));
  const setWidth = (w: number) => setNavigator({ width: clampPaneWidth(w, MIN_WIDTH) });

  let chapters = $derived.by<OutlineEntry[]>(() => (tick < 0 || !editor ? [] : shownOutline(editor.state.doc)));

  // A row's identity across edits, which shift every position after them: its level and
  // text, and which of the same pair it is. Folding is kept by it.
  // A row shows its chapter number as the page draws it (CSS counters, so counted here).
  type Row = OutlineEntry & { key: string; parent: boolean; num: string };
  let rows = $derived.by<Row[]>(() => {
    const seen = new Map<string, number>();
    const numbers = editor ? headingNumbers(editor.state.doc, styleSheet().outline, hiddenHeadings(editor.state.doc)) : new Map();
    return chapters.map((c, i) => {
      const id = `${c.level}:${c.text}`;
      const n = seen.get(id) ?? 0;
      seen.set(id, n + 1);
      return { ...c, key: `${id}#${n}`, parent: (chapters[i + 1]?.level ?? 0) > c.level, num: numbers.get(c.pos)?.label.trim() ?? '' };
    });
  });

  let folded = $state(new Set<string>());
  const isFolded = (r: Row) => r.parent && folded.has(r.key);

  // What the tree shows: every row with no folded chapter above it.
  let visible = $derived.by<Row[]>(() => {
    const out: Row[] = [];
    let under: number | null = null;
    for (const r of rows) {
      if (under !== null && r.level > under) continue;
      under = isFolded(r) ? r.level : null;
      out.push(r);
    }
    return out;
  });

  function setFolded(keys: Iterable<string>) { folded = new Set(keys); }
  function toggle(r: Row, open = isFolded(r)) {
    const next = new Set(folded);
    if (open) next.delete(r.key); else next.add(r.key);
    folded = next;
  }
  const foldBelow = (level: number) => setFolded(rows.filter((r) => r.parent && r.level >= level).map((r) => r.key));

  type Target = { pos: number; label: string; title?: string; frame?: boolean };
  type Objects = Record<'tables' | 'images' | 'textBoxes' | 'footnotes' | 'endnotes' | 'comments' | 'links', Target[]>;
  const clip = (text: string, n = 60) => (text.length > n ? `${text.slice(0, n).trimEnd()}…` : text);

  // What LibreOffice's Navigator lists besides the chapters, anywhere in the document,
  // in document order: a note by its marker and its text, a link by its text.
  let objects = $derived.by<Objects>(() => {
    const out: Objects = { tables: [], images: [], textBoxes: [], footnotes: [], endnotes: [], comments: [], links: [] };
    if (tick < 0 || !editor) return out;
    const doc = editor.state.doc;
    const notes = new Map<string, { marker: string; text: string }>();
    doc.lastChild?.type.name === 'noteSection' && doc.lastChild.forEach((n) => {
      // A note's later paragraphs share its id and add to its text.
      const known = notes.get(String(n.attrs.id));
      if (known) known.text += ` ${n.textContent}`;
      else notes.set(String(n.attrs.id), { marker: String(n.attrs.text ?? ''), text: n.textContent });
    });
    let link: { href: string; end: number; at: Target } | null = null;
    doc.descendants((node, pos) => {
      const name = node.type.name;
      if (name === 'noteSection') return false;
      if (name === 'table') out.tables.push({ pos, label: t().navigator.tableN(out.tables.length + 1) });
      else if (name === 'image') out.images.push({ pos, frame: true, label: String(node.attrs.alt || t().navigator.imageN(out.images.length + 1)) });
      else if (name === 'textBox') out.textBoxes.push({ pos, frame: true, label: clip(node.textContent.trim()) || t().navigator.textBoxN(out.textBoxes.length + 1) });
      else if (name === 'noteRef') {
        const note = notes.get(String(node.attrs.id));
        const list = node.attrs.kind === 'endnote' ? out.endnotes : out.footnotes;
        list.push({ pos, label: `${note?.marker || list.length + 1}  ${clip(note?.text.trim() ?? '')}` });
      } else if (node.isText) {
        const href = node.marks.find((m) => m.type.name === 'link')?.attrs.href as string | undefined;
        if (href && link?.href === href && link.end === pos) { link.at.label += node.text; link.end = pos + node.nodeSize; }
        else if (href) {
          link = { href, end: pos + node.nodeSize, at: { pos, label: node.text ?? '', title: href } };
          out.links.push(link.at);
        }
      }
      return true;
    });
    for (const l of out.links) l.label = clip(l.label.trim()) || l.title!;
    out.comments = comments(doc).map((c) => ({ pos: c.from, label: clip(c.text.trim()) || clip(c.quote ?? ''), title: c.author ? `${c.author}: ${c.text}` : c.text }));
    return out;
  });


  // The search's matches, each with the words around it in its paragraph. A long list
  // stops at RESULT_CAP rows: past that the search wants narrowing, not scrolling.
  const RESULT_CAP = 500;
  let hits = $derived.by(() => (tick < 0 || !editor ? [] : searchMatches(editor.state).matches));
  let currentHit = $derived.by(() => (tick < 0 || !editor ? -1 : searchMatches(editor.state).current));
  let hitRows = $derived.by(() => {
    if (!editor) return [];
    const doc = editor.state.doc;
    return hits.slice(0, RESULT_CAP).map((m) => {
      const at = doc.resolve(m.from);
      const start = at.start(), end = at.end();
      const before = doc.textBetween(start, m.from, ' ', ' ');
      return {
        before: before.length > 24 ? `…${before.slice(-24).replace(/^\S*\s/, '')}` : before,
        text: doc.textBetween(m.from, m.to, ' ', ' '),
        after: doc.textBetween(m.to, Math.min(end, m.to + 80), ' ', ' '),
      };
    });
  });

  let hitList: HTMLElement | undefined = $state();
  $effect(() => {
    if (settings.tab === 'results' && currentHit >= 0) hitList?.querySelector<HTMLElement>(`[data-hit="${currentHit}"]`)?.scrollIntoView({ block: 'nearest' });
  });

  // One row per name, as the bookmark window lists them.
  let marks = $derived(tick < 0 || !editor ? [] : [...new Set(bookmarks(editor.state.doc).map((b) => b.name))]);

  // Through the reviewing panes' jump: it scrolls once the editor has focus, which a
  // transaction's own scrollIntoView needs and a click in the pane has taken away.
  function jumpTo(pos: number) {
    if (!editor) return;
    const at = Math.min(Math.max(pos, 0), editor.state.doc.content.size);
    landed();
    selectRange(editor, at, at);
  }

  // A pane lying over the document goes with the jump, else it hides where that led.
  function landed() { if (panesCover()) onClose(); }

  // A chapter dragged onto another row lands before it, or after it on the row's lower
  // half: before the next row shown, else at the body's end.
  // It is held by its node: others may add one of the same title meanwhile.
  let dragged: HeldNode | null = null;
  let drop = $state<{ key: string; after: boolean } | null>(null);

  function dropTarget(r: Row, after: boolean): number | null {
    const me = dragged?.pos;
    if (me == null) return null;
    const i = visible.findIndex((v) => v.key === r.key);
    const target = !after ? r.pos : (visible[i + 1]?.pos ?? chapters[chapters.length - 1].end);
    return chapterMoveTo(chapters, me, target) ? target : null;
  }

  function startDrag(e: DragEvent, r: Row) {
    endDrag();
    if (editor) dragged = new HeldNode(editor, r.pos, (theirs) => { endDrag(); if (theirs) tellGone(); });
    e.dataTransfer?.setData('text/plain', r.text);
    if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
  }

  function endDrag() {
    dragged?.release();
    dragged = drop = null;
  }

  function dragOver(e: DragEvent, r: Row) {
    if (!dragged) return;
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const after = e.clientY > box.top + box.height / 2;
    if (dropTarget(r, after) === null) { drop = null; return; }
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
    drop = { key: r.key, after };
  }

  function dropOn(e: DragEvent, r: Row) {
    e.preventDefault();
    const me = dragged?.pos;
    const target = drop ? dropTarget(r, drop.after) : null;
    endDrag();
    // A page setup just changed stays an undo step of its own.
    flushPending();
    if (me != null && target !== null) editor?.chain().focus().moveChapterTo(me, target).run();
  }

  // The chapters a search found something in: in the heading's own section, or anywhere
  // under a folded one, as the Navigation pane marks them.
  let hitKeys = $derived.by(() => {
    const out = new Set<string>();
    if (!hits.length) return out;
    const anyIn = (from: number, to: number) => {
      let lo = 0, hi = hits.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (hits[mid].from < from) lo = mid + 1; else hi = mid; }
      return lo < hits.length && hits[lo].from < to;
    };
    rows.forEach((r, i) => { if (anyIn(r.pos, isFolded(r) ? r.end : (rows[i + 1]?.pos ?? r.end))) out.add(r.key); });
    return out;
  });

  // The caret's own chapter, or the folded one it lies in, so the pane shows where the reader is.
  let currentKey = $derived.by<string | null>(() => {
    if (tick < 0 || !editor) return null;
    const head = editor.state.selection.head;
    let found: string | null = null;
    for (const r of visible) if (r.pos <= head) found = r.key;
    return found;
  });

  let list: HTMLElement | undefined = $state();
  const rowEl = (key: string) => list?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`) ?? null;

  // The current row stays in view as the caret moves through a long outline.
  $effect(() => {
    if (currentKey && settings.tab === 'headings') rowEl(currentKey)?.scrollIntoView({ block: 'nearest' });
  });

  // One row of the tree takes Tab focus, the arrow keys move it (WAI-ARIA tree view).
  let focusKey = $state<string | null>(null);
  const tabKey = $derived(visible.some((r) => r.key === focusKey) ? focusKey : (currentKey ?? visible[0]?.key ?? null));

  function focusRow(r: Row | undefined) {
    if (!r) return;
    focusKey = r.key;
    void settle().then(() => rowEl(r.key)?.focus());
  }

  function rowKey(e: KeyboardEvent, r: Row) {
    const i = visible.findIndex((v) => v.key === r.key);
    // The arrow pointing the way the tree indents unfolds a row.
    const [unfold, fold] = uiRtl() ? ['ArrowLeft', 'ArrowRight'] : ['ArrowRight', 'ArrowLeft'];
    if (e.key === 'ArrowDown') focusRow(visible[i + 1]);
    else if (e.key === 'ArrowUp') focusRow(visible[i - 1]);
    else if (e.key === 'Home') focusRow(visible[0]);
    else if (e.key === 'End') focusRow(visible[visible.length - 1]);
    else if (e.key === unfold) { if (isFolded(r)) toggle(r, true); else if (r.parent) focusRow(visible[i + 1]); }
    else if (e.key === fold) {
      if (r.parent && !isFolded(r)) toggle(r, false);
      else focusRow(visible.slice(0, i).reverse().find((v) => v.level < r.level));
    } else if (e.key === 'Enter' || e.key === ' ') jumpTo(r.pos);
    else if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
      openMenu(chapterMenu(r), uiRtl() ? box.right - 16 : box.left + 16, box.bottom, e.currentTarget as HTMLElement);
    } else return;
    e.preventDefault();
  }

  const move = (pos: number, dir: -1 | 1) => { flushPending(); editor?.chain().focus().moveChapter(pos, dir).run(); };
  const shift = (pos: number, d: -1 | 1) => editor?.chain().focus().shiftChapterLevel(pos, d).run();

  function selectChapter(pos: number) {
    const c = rows.find((r) => r.pos === pos);
    if (editor && c) selectRange(editor, c.pos + 1, c.end - 1);
  }

  // A chapter's context menu, placed in the window so the pane's scroller cannot clip it.
  let menu = $state<{ items: MenuEntry[]; x: number; y: number; from: HTMLElement } | null>(null);
  // The chapter it is for; its entry runs after the menu has closed.
  let menuOn: HeldNode | null = null;
  $effect(() => () => { menuOn?.release(); dragged?.release(); });

  function openMenu(items: MenuEntry[], x: number, y: number, from: HTMLElement) {
    menu = { items, x, y, from };
  }

  function closeMenu() {
    const from = menu?.from, held = menuOn;
    menu = menuOn = null;
    // Escape hands focus back to what opened the menu; a command has moved it on.
    queueMicrotask(() => { held?.release(); if (!document.activeElement || document.activeElement === document.body) from?.focus(); });
  }

  function chapterMenu(r: Row): MenuEntry[] {
    const can = editor?.can(), held = editsHeld();
    const n = t().navigator;
    const chapter = menuOn = editor && new HeldNode(editor, r.pos);
    const on = (act: (pos: number) => void) => () => { const pos = chapter?.take(); if (pos != null) act(pos); };
    return [
      { kind: 'item', label: n.moveUp, disabled: held || !can?.moveChapter(r.pos, -1), run: on((pos) => move(pos, -1)) },
      { kind: 'item', label: n.moveDown, disabled: held || !can?.moveChapter(r.pos, 1), run: on((pos) => move(pos, 1)) },
      { kind: 'item', label: n.promote, disabled: held || !can?.shiftChapterLevel(r.pos, -1), run: on((pos) => shift(pos, -1)) },
      { kind: 'item', label: n.demote, disabled: held || !can?.shiftChapterLevel(r.pos, 1), run: on((pos) => shift(pos, 1)) },
      { kind: 'sep' },
      { kind: 'item', label: n.selectChapter, run: on(selectChapter) },
      { kind: 'item', label: n.deleteChapter, disabled: held, run: on((pos) => editor?.chain().focus().deleteChapter(pos).run()) },
      ...(r.parent ? [{ kind: 'sep' } as const, { kind: 'item', label: isFolded(r) ? n.expand : n.collapse, run: on((pos) => { const now = rows.find((x) => x.pos === pos); if (now) toggle(now); }) } as const] : []),
    ];
  }

  function optionsMenu(): MenuEntry[] {
    const n = t().navigator;
    const deepest = Math.max(1, ...rows.map((r) => r.level));
    const hasParents = rows.some((r) => r.parent);
    return [
      { kind: 'item', label: n.expandAll, disabled: !hasParents, run: () => setFolded([]) },
      { kind: 'item', label: n.collapseAll, disabled: !hasParents, run: () => foldBelow(1) },
      { kind: 'sub', label: n.expandToLevel, disabled: !hasParents, items: Array.from({ length: deepest }, (_, i) => ({ kind: 'item', label: n.levelN(i + 1), run: () => foldBelow(i + 1) })) },
      { kind: 'sep' },
      ...layoutItems(settings, setNavigator),
      { kind: 'item', label: n.wrap, checked: settings.wrap, run: () => setNavigator({ wrap: !settings.wrap }) },
    ];
  }

  const tabLabel = (tab: NavigatorTab) => ({ headings: t().navigator.headings, pages: t().navigator.pages, results: t().navigator.results, bookmarks: t().navigator.bookmarks, objects: t().navigator.objects })[tab];

  function tabKeys(e: KeyboardEvent) {
    const i = NAVIGATOR_TABS.indexOf(settings.tab);
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const tab = NAVIGATOR_TABS[(i + step + NAVIGATOR_TABS.length) % NAVIGATOR_TABS.length];
    setNavigator({ tab });
    void settle().then(() => (e.currentTarget as HTMLElement | null)?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus());
  }
</script>

<aside class="navigator-pane ui-zoom size-{settings.size}" class:left class:wrap={settings.wrap} aria-label={t().navigator.title} style:flex-basis="{width}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={t().navigator.paneWidth} onWidth={setWidth} onReset={() => setWidth(NAVIGATOR_WIDTH)} />
  <header>
    <span class="title">{t().navigator.title}</span>
    <PaneOptions label={t().navigator.options} {left} items={optionsMenu} />
    <button class="icon" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>

  <NavigatorSearch {editor} {tick} onSearch={() => { if (settings.tab !== 'results') setNavigator({ tab: 'results' }); }} />

  <div class="tabs" role="tablist" tabindex="-1" onkeydown={tabKeys}>
    {#each NAVIGATOR_TABS as tab (tab)}
      <button role="tab" id="nav-tab-{tab}" aria-controls="nav-panel" aria-selected={settings.tab === tab} tabindex={settings.tab === tab ? 0 : -1} onclick={() => setNavigator({ tab })}>{tabLabel(tab)}</button>
    {/each}
  </div>

  <div class="body" id="nav-panel" role="tabpanel" aria-labelledby="nav-tab-{settings.tab}">
    {#if settings.tab === 'headings'}
      {#if !rows.length}
        <p class="empty">{t().navigator.empty}</p>
      {:else}
        <ul class="chapters" role="tree" aria-label={t().navigator.headings} bind:this={list}>
          {#each visible as r (r.key)}
            <li role="treeitem" data-key={r.key} aria-level={r.level} aria-expanded={r.parent ? !isFolded(r) : undefined}
              aria-selected={r.key === currentKey} class:current={r.key === currentKey} class:found={hitKeys.has(r.key)}
              class:drop-before={drop?.key === r.key && !drop.after} class:drop-after={drop?.key === r.key && drop.after}
              draggable={!editsHeld()} ondragstart={(e) => startDrag(e, r)}
              ondragover={(e) => dragOver(e, r)} ondrop={(e) => dropOn(e, r)} ondragend={endDrag}
              tabindex={r.key === tabKey ? 0 : -1} style:padding-inline-start="calc(2px + {r.level - 1} * 0.9em)"
              onclick={() => { focusKey = r.key; jumpTo(r.pos); }} onkeydown={(e) => rowKey(e, r)} onfocus={() => (focusKey = r.key)}
              oncontextmenu={(e) => { e.preventDefault(); focusKey = r.key; openMenu(chapterMenu(r), e.clientX, e.clientY, e.currentTarget); }}
              title={r.num ? `${r.num} ${r.text}` : r.text}>
              <!-- The twisty is a mouse target; the keyboard folds with the arrow keys. -->
              <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
              <span class="twisty" class:hidden={!r.parent} onclick={(e) => { e.stopPropagation(); toggle(r); }}
                title={isFolded(r) ? t().navigator.expand : t().navigator.collapse}>
                <svg width="8" height="8" viewBox="0 0 8 8" class="icon-flip" class:folded={isFolded(r)} aria-hidden="true"><path d="M1 2.5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
              </span>
              <span class="label doc-quote" dir="auto">{#if r.num}<span class="num">{r.num}</span>{/if}{r.text || t().navigator.untitled}</span>
              {#if !editsHeld()}<span class="ops">
                <button tabindex="-1" onclick={(e) => { e.stopPropagation(); move(r.pos, -1); }} title={t().navigator.moveUp} aria-label={t().navigator.moveUp}>↑</button>
                <button tabindex="-1" onclick={(e) => { e.stopPropagation(); move(r.pos, 1); }} title={t().navigator.moveDown} aria-label={t().navigator.moveDown}>↓</button>
                <button class="icon-flip" tabindex="-1" onclick={(e) => { e.stopPropagation(); shift(r.pos, -1); }} title={t().navigator.promote} aria-label={t().navigator.promote}>←</button>
                <button class="icon-flip" tabindex="-1" onclick={(e) => { e.stopPropagation(); shift(r.pos, 1); }} title={t().navigator.demote} aria-label={t().navigator.demote}>→</button>
              </span>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    {:else if settings.tab === 'pages'}
      <PageThumbnails {editor} {tick} {pages} {hits} {currentPage} size={settings.size} {onShowPage} />
    {:else if settings.tab === 'results'}
      {#if !hits.length}
        <p class="empty">{t().navigator.noResults}</p>
      {:else}
        <ul class="hits" bind:this={hitList}>
          {#each hitRows as h, i (i)}
            <li><button class="jump hit doc-quote" dir="auto" class:current={i === currentHit} data-hit={i} onclick={() => { landed(); editor?.commands.goToMatch(i); }}>
              {h.before}<mark>{h.text}</mark>{h.after}
            </button></li>
          {/each}
        </ul>
        {#if hits.length > RESULT_CAP}<p class="empty">{t().navigator.moreResults(hits.length - RESULT_CAP)}</p>{/if}
      {/if}
    {:else if settings.tab === 'bookmarks'}
      {#if !marks.length}
        <p class="empty">{t().navigator.noBookmarks}</p>
      {:else}
        <div class="marks">
          {#each marks as name (name)}
            <BookmarkRow
              {name}
              onGoTo={() => { if (editor) { landed(); goToTarget(editor.view, name); } }}
              onRemove={() => editor?.chain().focus().removeBookmark(name).run()}
              onRename={(to) => !!editor?.chain().focus().renameBookmark(name, to).run()}
            />
          {/each}
        </div>
      {/if}
    {:else}
      {#if !Object.values(objects).some((l) => l.length)}
        <p class="empty">{t().navigator.noObjects}</p>
      {/if}
      {#each [
        { label: t().navigator.tables, items: objects.tables },
        { label: t().navigator.images, items: objects.images },
        { label: t().navigator.textBoxes, items: objects.textBoxes },
        { label: t().navigator.footnotes, items: objects.footnotes },
        { label: t().navigator.endnotes, items: objects.endnotes },
        { label: t().navigator.comments, items: objects.comments },
        { label: t().navigator.links, items: objects.links },
      ] as group}
        {#if group.items.length}
          <div class="group">{group.label}</div>
          <ul>
            {#each group.items as o, i (i)}
              <li><button class="jump doc-quote" dir="auto" onclick={() => { if (o.frame && editor) { landed(); selectFrameAt(editor, o.pos); } else jumpTo(o.pos); }} title={o.title ?? o.label}>{o.label}</button></li>
            {/each}
          </ul>
        {/if}
      {/each}
    {/if}
  </div>

  {#if menu}
    <div class="menu-layer">
      <ContextMenu top={menu.y} left={menu.x} items={menu.items} onClose={closeMenu} />
    </div>
  {/if}
</aside>

<style>
  .navigator-pane {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 0 0 240px;
    min-width: 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    --nav-text: 0.8rem;
    /* The modern chrome's toolbar island overlays the top of the row. The ribbon sets
       the variable to 0, being in flow. */
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  /* Outermost of the panes docked left, as it is innermost on the right (App.svelte). */
  .navigator-pane.left { order: -4; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --nav-text: 0.72rem; }
  .size-large { --nav-text: 1rem; }

  header {
    display: flex;
    align-items: center;
    gap: 2px;
    padding-block: 6px;
    padding-inline: 10px 6px;
  }
  .title { flex: 1; font-weight: 600; }

  /* Four tabs outgrow a narrow pane at the large text size: they wrap rather than spill. */
  .tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 2px;
    padding: 0 6px;
    border-bottom: 1px solid var(--color-border);
    font-size: var(--nav-text);
  }
  .tabs button {
    padding: 4px 6px 5px;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    color: var(--color-text-muted);
  }
  .tabs button:hover { color: var(--color-text); }
  .tabs button[aria-selected='true'] { color: var(--color-text); border-bottom-color: var(--color-primary); font-weight: 600; }

  .body { flex: 1; min-height: 0; overflow-y: auto; font-size: var(--nav-text); padding-bottom: 6px; }
  /* The thumbnails scroll themselves: they draw only the tiles in their own view. */
  .body:has(> :global(.thumbs)) { overflow: hidden; padding-bottom: 0; }

  .empty { padding: 12px 10px; color: var(--color-text-muted); }

  .group {
    padding: 8px 10px 2px;
    color: var(--color-text-muted);
    font-size: 0.9em;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }

  ul { list-style: none; margin: 0; padding: 2px 0 0; }
  .marks { padding: 1px 4px; }

  li {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 1px 4px;
  }

  .chapters li {
    margin: 0 4px;
    border-radius: var(--radius);
    cursor: pointer;
    outline: none;
  }
  .chapters li:hover { background: var(--color-btn-hover); }
  .chapters li:focus-visible { box-shadow: inset 0 0 0 1.5px var(--color-primary); }
  /* The reader's chapter: a light tint of the accent and a bar, apart from the hover grey. */
  .chapters li.current {
    background: color-mix(in srgb, var(--color-primary) 22%, transparent);
    box-shadow: inset 2px 0 0 var(--color-primary);
  }
  /* A chapter the search found something in, in the matches' own yellow. */
  .chapters li.found .label { background: rgba(255, 213, 0, 0.45); border-radius: 2px; }
  .chapters li.drop-before { box-shadow: inset 0 2px 0 var(--color-primary); }
  .chapters li.drop-after { box-shadow: inset 0 -2px 0 var(--color-primary); }
  .chapters li.current:focus-visible { box-shadow: inset 2px 0 0 var(--color-primary), inset 0 0 0 1.5px var(--color-primary); }

  .twisty {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 14px;
    height: calc(1lh + 6px);
    align-self: flex-start;
    color: var(--color-text-muted);
  }
  .twisty.hidden { visibility: hidden; }
  .twisty svg { transition: transform 0.12s; }
  .twisty svg.folded { transform: rotate(-90deg); }
  .twisty:hover { color: var(--color-text); }

  .label {
    flex: 1;
    min-width: 0;
    padding: 3px 2px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .wrap .label { white-space: normal; overflow-wrap: anywhere; }
  .num { margin-inline-end: 0.4em; font-variant-numeric: tabular-nums; }

  button {
    border: none;
    border-radius: var(--radius);
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }

  .jump {
    flex: 1;
    min-width: 0;
    padding: 3px 4px;
    text-align: start;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .jump:hover { background: var(--color-btn-hover); }
  .hits li { padding: 0 4px; }
  .hit { white-space: normal; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; line-height: 1.35; }
  .hit mark { background: color-mix(in srgb, var(--color-primary) 30%, transparent); color: inherit; font-weight: 600; border-radius: 2px; }
  .hit.current { background: color-mix(in srgb, var(--color-primary) 22%, transparent); box-shadow: inset 2px 0 0 var(--color-primary); }
  .wrap .jump { white-space: normal; overflow-wrap: anywhere; }

  /* The chapter operations stay out of the way until the row is worth acting on. */
  .ops { display: none; gap: 0; align-self: flex-start; padding-top: 2px; }
  li:hover .ops, li.current .ops { display: flex; }
  .ops button {
    padding: 1px 3px;
    color: var(--color-text-muted);
    line-height: 1;
  }
  .ops button:hover { background: var(--color-btn-hover); color: var(--color-text); }

  .icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    color: var(--color-text-muted);
  }
  .icon:hover { background: var(--color-btn-hover); color: var(--color-text); }

  /* The menus sit in the window, so the pane's scroller cannot clip them. */
  .menu-layer { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .menu-layer :global(.cm-menu) { pointer-events: auto; }
</style>
