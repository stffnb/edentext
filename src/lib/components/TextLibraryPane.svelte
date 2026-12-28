<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { tick as rendered, untrack } from 'svelte';
  import Icon from './ribbon/Icon.svelte';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { askAutoText, refusedText } from './AutoTextSaveDialog.svelte';
  import { askFolder, askText } from './PromptDialog.svelte';
  import { askFolderRename, askNewFolder, confirmFolderDelete, placeFor } from './libraryFolders';
  import { MAX_ID } from './ribbon/commandLists';
  import { barItem } from './ribbon/pinEntries';
  import type { MenuEntry } from '../editor/contextMenuItems';
  import { autoTextFromSelection, insertAutoTextEntry } from '../editor/autoTextContent';
  import { locale, t, uiRtl } from '../i18n/i18n.svelte';
  import { withShortcut } from '../i18n/shortcut';
  import { autoTextClash, autoTextPreview, folderOf, freeName, inFolderOf, searchEntries, type AutoTextEntry } from '../storage/autoText';
  import { addAutoText, addAutoTextFolder, autoTextEntries, autoTextFolders, removeAutoText, updateAutoText, type AutoTextOutcome } from '../storage/autoText.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';
  import { folderCommand, moveFolder } from '../storage/autoTextCategories';
  import { MAX_FOLDER_DEPTH, allFolders, folderKey, folderLabel, inFolder, moveProblem, samePath, type FolderPath } from '../storage/folders';
  import { pickText, templateOffer, type HostTemplate } from '../storage/hostConfig.svelte';
  import { addOwnFolder, copyOwnTemplate, deleteOwnTemplate, moveOwnFolder, moveOwnTemplate, ownTemplateOffer, ownTemplates, paneTemplates, templateFolders } from '../storage/ownTemplates.svelte';
  import { templateFolder, type OwnTemplate, type Refusal } from '../storage/ownTemplates';
  import { clampPaneWidth, dockSide, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout } from '../storage/panes.svelte';
  import { folderGroup, foldedGroups, setFoldedGroups, type LibrarySection } from '../storage/textLibrary.svelte';
  import { askRename, isolated, refusalText } from '../templates/own';
  import { TEMPLATES } from '../templates/registry';
  import type { TemplateEntry } from '../templates/types';

  // The AutoText entries by folder and the templates New from Template offers, as one tree
  // beside the page: a click inserts an entry at the caret or opens a new document. Docked as
  // the reviewing panes. `bar`: there is a quick access bar to put a folder on.
  let { editor, tick, bar, onPick, onPickHost, onPickOwn, onSaveTemplate, onManage, onClose }: {
    editor: Editor | null;
    tick: number;
    bar: boolean;
    onPick: (entry: TemplateEntry) => void;
    onPickHost: (entry: HostTemplate) => void;
    onPickOwn: (entry: OwnTemplate) => void;
    onSaveTemplate: () => void;
    onManage: () => void;
    onClose: () => void;
  } = $props();

  const MIN_WIDTH = 200;
  const layout = $derived(paneLayout('textLibrary'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('textLibrary', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  const m = () => t().textLibrary;
  const searchLabel = $derived(paneTemplates() ? m().search : t().autoText.search);
  const editable = $derived(tick >= 0 && !!editor?.isEditable && !restrictionMode());
  const hasSelection = $derived(tick >= 0 && !!editor && !editor.state.selection.empty);
  const own = $derived(ownTemplateOffer());
  const offer = $derived(templateOffer());
  let query = $state('');
  let notice = $state('');

  type Node = {
    key: string; label: string; tip?: string; children?: Node[]; count?: number;
    /** An empty section's word on how to fill it. */
    hint?: boolean;
    folder?: FolderPath; text?: AutoTextEntry; template?: OwnTemplate; run?: () => void;
    /** Where something dropped on the row goes, and the section it must come from. */
    section?: LibrarySection; into?: FolderPath;
  };
  type Row = Node & { level: number; pos: number; size: number; open?: boolean };

  const TEXT = 'text', FORMS = 'templates', OWN = 't:own', REST = 't:rest';
  const searching = $derived(query.trim() !== '');
  const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
  /** The folders as a tree, each with its subfolders first; `all` of them, or those of a search's hits. */
  function inFolders(section: LibrarySection, all: readonly FolderPath[], items: { at: FolderPath; node: Node }[]): Node[] {
    const top: Node[] = [];
    const byKey = new Map<string, Node>();
    for (const folder of searching ? allFolders(items.map((e) => e.at)) : all) {
      const node: Node = { key: folderGroup(section, folder), label: folder.at(-1)!, tip: folder.length > 1 ? folderLabel(folder) : undefined, folder, section, into: folder, count: 0, children: [] };
      byKey.set(folderKey(folder), node);
      (byKey.get(folderKey(folder.slice(0, -1)))?.children ?? top).push(node);
    }
    for (const { at, node } of items) {
      (byKey.get(folderKey(at))?.children ?? top).push({ ...node, section, into: at });
      for (let path = at; path.length; path = path.slice(0, -1)) { const above = byKey.get(folderKey(path)); if (above) above.count!++; }
    }
    return top;
  }
  const textNodes = $derived.by((): Node[] => {
    const nodes = inFolders('text', autoTextFolders(), searchEntries(autoTextEntries(), query)
      .map((e) => ({ at: folderOf(e), node: { key: `e:${e.id}`, label: e.name, text: e, run: () => insert(e) } })));
    if (!nodes.length) return searching ? [] : [{ key: 'h:text', label: m().emptyText, hint: true, section: 'text', into: [] }];
    // Beside folders the entries in none are a group too, so a long list of them folds.
    const loose = nodes.filter((n) => n.text);
    if (!loose.length || loose.length === nodes.length) return nodes;
    return [...nodes.filter((n) => n.folder), { key: folderGroup('text', []), label: t().autoText.noCategory, count: loose.length, children: loose, section: 'text', into: [] }];
  });
  const templateNodes = $derived.by((): Node[] => {
    const words = plain(query).split(/\s+/).filter(Boolean);
    const hit = (n: Node, folder: FolderPath = []) => { const text = plain([n.label, n.tip, ...folder].join('\n')); return words.every((w) => text.includes(w)); };
    const mine = own.shown ? ownTemplates().map((e) => ({ at: templateFolder(e), node: { key: `o:${e.id}`, label: e.name, template: e, run: () => onPickOwn(e) } as Node })).filter((e) => hit(e.node, e.at)) : [];
    const rest = [
      ...offer.items.map((e): Node => ({ key: `i:${e.id}`, label: pickText(e.name, locale()), tip: pickText(e.description, locale()), run: () => onPickHost(e) })),
      ...(offer.builtIn ? TEMPLATES : []).map((e): Node => ({ key: `b:${e.id}`, label: e.name(), tip: e.description(), run: () => onPick(e) })),
    ].filter((n) => hit(n));
    if (!own.shown) return rest;
    const nodes = inFolders('forms', templateFolders(), mine);
    const place = { section: 'forms', into: [] } as const;
    const empty: Node[] = own.save && !searching && !nodes.length ? [{ key: 'h:own', label: m().emptyTemplates, hint: true, ...place }] : [];
    return [
      ...(nodes.length || empty.length ? [{ key: OWN, label: t().ownTemplates.title, count: mine.length, children: [...nodes, ...empty], ...place }] : []),
      ...(rest.length ? [{ key: REST, label: t().ownTemplates.others, count: rest.length, children: rest }] : []),
    ];
  });
  const roots = $derived([
    { key: TEXT, label: t().autoText.title, children: textNodes, section: 'text', into: [] },
    ...(paneTemplates() ? [{ key: FORMS, label: m().templates, children: templateNodes }] : []),
  ].filter((n) => !searching || n.children.length) as Node[]);

  // A search shows its hits unfolded; what is folded meanwhile holds only for that search.
  let foldedHits = $state.raw<ReadonlySet<string>>(new Set());
  $effect(() => { void query; untrack(() => { foldedHits = new Set(); }); });
  const folded = $derived(searching ? foldedHits : new Set(foldedGroups()));
  const setFolded = (keys: Set<string>) => { if (searching) foldedHits = keys; else setFoldedGroups(keys); };
  function toggle(row: Row, open = !row.open) {
    const keys = new Set(folded);
    if (open) keys.delete(row.key); else keys.add(row.key);
    setFolded(keys);
  }
  const rows = $derived.by(() => {
    const out: Row[] = [];
    const add = (nodes: Node[], level: number) => nodes.forEach((n, i) => {
      const open = !!n.children?.length && !folded.has(n.key);
      out.push({ ...n, level, pos: i + 1, size: nodes.length, open });
      if (open) add(n.children!, level + 1);
    });
    add(roots, 1);
    return out;
  });

  // Of a long tree only the rows in view are drawn; paddings keep the place of the others.
  const DRAW_ALL = 200, SPARE = 12;
  const rowHeight = $derived({ small: 23, medium: 26, large: 32 }[layout.size]);
  let scroller = $state<HTMLElement>();
  let tree = $state<HTMLElement>();
  let height = $state(0);
  let first = $state(0);
  let fit = $state(60);
  const windowed = $derived(rows.length > DRAW_ALL);
  const from = $derived(windowed ? Math.max(0, Math.min(first, rows.length - fit) - SPARE) : 0);
  const to = $derived(windowed ? Math.min(rows.length, first + fit + SPARE) : rows.length);
  function look() {
    if (!scroller || !windowed) return;
    const row = scroller.scrollHeight / rows.length;
    const next = Math.floor(scroller.scrollTop / row);
    const focused = tree !== document.activeElement && !!tree?.contains(document.activeElement);
    fit = Math.ceil(scroller.clientHeight / row) + 1;
    first = next;
    // The row with the keys may leave the drawn part; the tree then holds them for it.
    if (focused) void rendered().then(() => { if (!tree?.contains(document.activeElement)) tree?.focus({ preventScroll: true }); });
  }
  $effect(() => { void [rows.length, height, rowHeight]; untrack(() => void rendered().then(look)); });

  let activeKey = $state('');
  const at = $derived(Math.max(0, rows.findIndex((r) => r.key === activeKey)));
  const rowEl = (key: string) => tree?.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`);
  async function focusRow(i: number) {
    const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
    if (!row) return heading?.focus();
    const index = rows.indexOf(row);
    activeKey = row.key;
    if (scroller && windowed && (index < from || index >= to)) {
      scroller.scrollTop = Math.max(0, index - fit / 2) * scroller.scrollHeight / rows.length;
      look();
    }
    await rendered();
    const el = rowEl(row.key);
    el?.focus({ preventScroll: true });
    el?.scrollIntoView({ block: 'nearest' });
  }
  /** Shows an entry, its groups unfolded, with the keys on it. */
  async function goTo(key: string, ...groups: string[]) {
    query = '';
    await rendered();
    if (groups.some((g) => folded.has(g))) setFolded(new Set([...folded].filter((k) => !groups.includes(k))));
    await rendered();
    const i = rows.findIndex((r) => r.key === key);
    if (i >= 0) await focusRow(i);
  }

  function insert(entry: AutoTextEntry) {
    if (editable) notice = insertAutoTextEntry(editor, entry) ? '' : t().autoText.cannotInsert;
  }
  async function stored(change: Promise<AutoTextOutcome>): Promise<boolean> {
    const done = await change;
    notice = done === 'stored' ? '' : refusedText(done);
    return done === 'stored';
  }
  const showEntry = (name: string) => {
    const e = autoTextEntries().find((x) => x.name === name);
    return e && goTo(`e:${e.id}`, ...groupsTo('text', folderOf(e)));
  };
  /** The groups to unfold for what lies in a folder to show. */
  const groupsTo = (section: LibrarySection, path: FolderPath): string[] =>
    [...(section === 'text' ? [TEXT, folderGroup('text', [])] : [FORMS, OWN]), ...path.map((_, i) => folderGroup(section, path.slice(0, i + 1)))];

  async function rename(row: Row) {
    const { text, template, folder, key } = row;
    if (template) await askRename(template);
    else if (folder) {
      const to = await askFolderRename(foldersOf(row.section!), folder);
      if (to && await changeFolder(row.section!, folder, to)) return goTo(folderGroup(row.section!, to), ...groupsTo(row.section!, to.slice(0, -1)));
    } else if (text) {
      for (let value = text.name; ;) {
        const name = (await askText(t().autoText.name, value))?.trim();
        if (!name || name === text.name) break;
        if (!autoTextClash(autoTextEntries(), name, '', text.id).name) { await stored(updateAutoText([text.id], { name })); break; }
        alert(t().autoText.nameTaken);
        value = name;
      }
    }
    await rendered();
    const i = rows.findIndex((r) => r.key === key);
    if (i >= 0) await focusRow(i);
  }
  async function duplicate({ text, template }: Row) {
    if (template) {
      const done = await copyOwnTemplate(template.id);
      return done.ok ? goTo(`o:${done.id}`, ...groupsTo('forms', templateFolder(template))) : alert(refusalText(done.why));
    }
    if (!text) return;
    // A shortcut names one entry only, so the copy has none.
    const name = freeName(text.name, new Set(autoTextEntries().map((e) => e.name)));
    if (await stored(addAutoText([{ name, shortcut: '', ...inFolderOf(folderOf(text)), content: text.content }]))) await showEntry(name);
  }
  async function remove(row: Row) {
    const { text, template, folder } = row;
    const i = rows.findIndex((r) => r.key === row.key);
    if (template) {
      if (!confirm(t().ownTemplates.confirmDelete(isolated(template.name)))) return;
      const why = await deleteOwnTemplate(template.id);
      if (why) return alert(refusalText(why));
    } else if (folder) {
      if (!confirmFolderDelete(folder, holds(row)) || !await changeFolder(row.section!, folder, null)) return;
    } else if (!text || !confirm(m().confirmDelete(isolated(text.name))) || !await stored(removeAutoText([text.id]))) return;
    await rendered();
    await focusRow(i);
  }
  async function saveSelection(into: FolderPath = []) {
    const name = await askAutoText(autoTextFromSelection(editor), '', into);
    if (name) await showEntry(name);
  }

  const foldersOf = (section: LibrarySection) => (section === 'text' ? autoTextFolders() : templateFolders());
  // Whether anything lies in the folder, whatever a search shows of it.
  const holds = ({ section, folder }: Row) => foldersOf(section!).some((f) => f.length > folder!.length && inFolder(f, folder!))
    || (section === 'text' ? autoTextEntries().map(folderOf) : ownTemplates().map(templateFolder)).some((path) => inFolder(path, folder!));
  const kept = async (section: LibrarySection, text: () => Promise<AutoTextOutcome>, forms: () => Promise<Refusal | null>): Promise<boolean> => {
    if (section === 'text') return stored(text());
    const why = await forms();
    notice = why ? refusalText(why) : '';
    return !why;
  };
  const changeFolder = (section: LibrarySection, from: FolderPath, to: FolderPath | null) => kept(section, () => moveFolder(from, to), () => moveOwnFolder(from, to));
  async function newFolder({ section, into }: Row) {
    if (!section) return;
    const path = await askNewFolder(foldersOf(section), into ?? []);
    if (path && await kept(section, () => addAutoTextFolder(path), () => addOwnFolder(path))) await goTo(folderGroup(section, path), ...groupsTo(section, path.slice(0, -1)));
  }

  // Moving: by a drag, by the menu's Move to, or by cutting a row and pasting it on another one.
  const placeOf = (row: Row): FolderPath | null => (row.folder ? row.folder.slice(0, -1) : row.text ? folderOf(row.text) : row.template ? templateFolder(row.template) : null);
  const placeName = (section: LibrarySection, path: FolderPath) => (path.length ? folderLabel(path) : section === 'text' ? t().autoText.noCategory : t().ownTemplates.title);
  /** Why the row cannot go into the folder; '' = it is there already or would lie in itself. */
  function refusal(row: Row, section: LibrarySection | undefined, into: FolderPath | undefined): string | null {
    const from = placeOf(row);
    if (!from || !into || section !== row.section || samePath(from, into)) return '';
    const why = row.folder && moveProblem(foldersOf(section!), row.folder, into);
    return why === 'depth' ? t().folders.tooDeep(MAX_FOLDER_DEPTH) : why ? '' : null;
  }
  let said = $state('');
  async function move(row: Row, into: FolderPath) {
    const section = row.section!, why = refusal(row, section, into);
    if (why !== null) { notice = why; return; }
    let key = row.key;
    if (row.folder) {
      const to = placeFor(foldersOf(section), row.folder, into, row.folder.at(-1)!);
      if (!to || !await changeFolder(section, row.folder, to)) return;
      key = folderGroup(section, to);
    } else if (!await kept(section, () => updateAutoText([row.text!.id], inFolderOf(into)), () => moveOwnTemplate(row.template!.id, into))) return;
    said = t().folders.moved(isolated(row.label), isolated(placeName(section, into)));
    if (searching) { await rendered(); const i = rows.findIndex((r) => r.key === key); if (i >= 0) return focusRow(i); }
    await goTo(key, ...groupsTo(section, into));
  }
  async function moveTo(row: Row) {
    const section = row.section!;
    const to = await askFolder(t().folders.moveName(isolated(row.label)), foldersOf(section).filter((f) => !row.folder || !inFolder(f, row.folder)), placeOf(row)!, placeName(section, []));
    if (to) await move(row, to.folder);
    else await focusRow(rows.findIndex((r) => r.key === row.key));
  }
  let cut = $state.raw<Row | null>(null);

  // By pointer events, not the browser's own drag, which would carry text the page takes.
  // The row goes by its key: the tree may change or be drawn anew meanwhile.
  const DRAG_FROM = 5, EDGE = 28, UNFOLD_MS = 700;
  let drag = $state.raw<{ row: Row; x: number; y: number; into: FolderPath | null; mark: string } | null>(null);
  function onpointerdown(e: PointerEvent, row: Row) {
    if (e.button || !e.isPrimary || e.pointerType === 'touch' || !placeOf(row) || (e.target as Element).closest('button')) return;
    const from = { x: e.clientX, y: e.clientY };
    let at = from, over = '', since = 0, frame = 0, ended = false;
    const listeners = new AbortController();
    const on = <K extends keyof WindowEventMap>(type: K, run: (e: WindowEventMap[K]) => void) => window.addEventListener(type, run, { signal: listeners.signal, capture: true });
    const point = () => {
      const el = document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-key]');
      const under = el && tree?.contains(el) ? rows.find((r) => r.key === el.dataset.key) : undefined;
      if (under?.key !== over) { over = under?.key ?? ''; since = performance.now(); }
      const why = under ? refusal(row, under.section, under.into) : '';
      const into = under && why !== '' ? under.into! : null;
      // The folder it would go into is marked, also from a row that lies in it.
      const mark = !into ? '' : under!.children ? under!.key : rows.slice(0, rows.indexOf(under!)).findLast((r) => r.children && r.section === row.section && samePath(r.into!, into))?.key;
      drag = { row, ...at, into, mark: mark ?? '' };
    };
    const step = () => {
      const box = scroller?.getBoundingClientRect();
      if (scroller && box && at.x >= box.left && at.x <= box.right) {
        const past = at.y < box.top + EDGE ? at.y - box.top - EDGE : at.y > box.bottom - EDGE ? at.y - box.bottom + EDGE : 0;
        if (past) scroller.scrollTop += Math.max(-EDGE, Math.min(EDGE, past)) / 2;
      }
      point();
      const under = rows.find((r) => r.key === over);
      if (under?.children?.length && !under.open && under.key !== row.key && under.section === row.section && performance.now() - since > UNFOLD_MS) toggle(under, true);
      frame = requestAnimationFrame(step);
    };
    const stop = () => { cancelAnimationFrame(frame); drag = null; ended = true; document.documentElement.classList.remove('lib-dragging'); };
    on('pointermove', (m) => {
      if (m.pointerId !== e.pointerId || ended) return;
      at = { x: m.clientX, y: m.clientY };
      if (drag) return;
      if (Math.hypot(at.x - from.x, at.y - from.y) < DRAG_FROM) return;
      document.documentElement.classList.add('lib-dragging');
      point();
      frame = requestAnimationFrame(step);
    });
    on('keydown', (k) => { if (drag) { k.preventDefault(); k.stopImmediatePropagation(); if (k.key === 'Escape') stop(); } });
    on('pointercancel', () => { stop(); listeners.abort(); });
    on('blur', (b) => { if (b.target === window) stop(); });
    on('pointerup', (u) => {
      if (u.pointerId !== e.pointerId) return;
      listeners.abort();
      if (!drag && !ended) return;
      at = { x: u.clientX, y: u.clientY };
      if (drag) point();
      const into = drag?.into;
      stop();
      // The click that ends a drag neither inserts nor folds.
      const swallow = (c: MouseEvent) => { c.preventDefault(); c.stopPropagation(); };
      window.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => window.removeEventListener('click', swallow, true));
      const now = rows.find((r) => r.key === row.key) ?? row;
      if (into) void move(now, into);
    });
    endDrag = () => { stop(); listeners.abort(); };
  }
  let endDrag = () => {};
  $effect(() => () => endDrag());

  const can = (row: Row) => ({ change: !!row.text || !!row.template, copy: !!row.text || (!!row.template && own.save) });
  function menuOf(row: Row): MenuEntry[] {
    if (row.folder) {
      const id = folderCommand(row.folder), full = row.folder.length >= MAX_FOLDER_DEPTH;
      return [
        // Longer ids are not kept (`cleanIds`).
        ...(bar && row.section === 'text' && id.length <= MAX_ID ? [barItem(id), { kind: 'sep' } as const] : []),
        ...(row.section === 'text' ? [{ kind: 'item', label: t().autoText.saveSelection, disabled: !hasSelection, run: () => void saveSelection(row.folder) } as const] : []),
        ...(row.section === 'text' || own.save ? [{ kind: 'item', label: t().folders.newSub, disabled: full, title: full ? t().folders.tooDeep(MAX_FOLDER_DEPTH) : undefined, run: () => void newFolder(row) } as const] : []),
        { kind: 'sep' },
        { kind: 'item', label: t().autoText.renameCategory, hint: 'F2', run: () => void rename(row) },
        { kind: 'item', label: t().folders.moveTo, run: () => void moveTo(row) },
        { kind: 'item', label: t().autoText.deleteCategory, run: () => void remove(row) },
      ];
    }
    if (row.key === TEXT || row.key === OWN && own.save) return [{ kind: 'item', label: t().folders.new, run: () => void newFolder(row) }];
    if (!row.run) return [];
    const { change, copy } = can(row);
    return [
      { kind: 'item', label: row.text ? t().common.insert : t().templates.title, strong: true, disabled: !!row.text && !editable, run: row.run },
      ...(change ? [
        { kind: 'sep' },
        { kind: 'item', label: t().ownTemplates.rename, hint: 'F2', run: () => void rename(row) },
        { kind: 'item', label: m().copy, disabled: !copy, run: () => void duplicate(row) },
        { kind: 'item', label: t().folders.moveTo, disabled: !foldersOf(row.section!).length, run: () => void moveTo(row) },
        { kind: 'item', label: t().browserDocs.delete, run: () => void remove(row) },
      ] as MenuEntry[] : []),
    ];
  }
  let menu = $state.raw<{ items: MenuEntry[]; x: number; y: number; from: HTMLElement } | null>(null);
  function openMenu(row: Row, from: HTMLElement, x = 0, y = 0) {
    const items = menuOf(row);
    if (!items.length) return;
    const box = from.getBoundingClientRect();
    activeKey = row.key;
    menu = { items, from, x: x || (uiRtl() ? box.right : box.left), y: y || box.bottom + 2 };
  }
  function closeMenu() {
    const from = menu?.from;
    menu = null;
    queueMicrotask(() => { if (!document.activeElement || document.activeElement === document.body) from?.focus(); });
  }

  function activate(row: Row) {
    if (row.children) toggle(row);
    else row.run?.();
  }

  function onkeydown(e: KeyboardEvent) {
    const row = rows[at];
    if (!row || e.altKey) return;
    const button = (e.target as HTMLElement).closest('button');
    if (e.ctrlKey || e.metaKey) {
      const paste = e.code === 'KeyV' || e.key === 'v';
      if (button || e.shiftKey || !(paste || e.code === 'KeyX' || e.key === 'x')) return;
      if (paste) {
        const from = cut && (rows.find((r) => r.key === cut!.key) ?? cut);
        if (!from || !row.into || row.section !== from.section) return;
        cut = null;
        void move(from, row.into);
      } else {
        if (!placeOf(row)) return;
        cut = row;
        notice = t().folders.cut(isolated(row.label), withShortcut('Ctrl+V'));
      }
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    const buttons = [...(rowEl(row.key)?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    const go = uiRtl() ? -step : step;
    const parent = rows.findLastIndex((r, i) => i < at && r.level < row.level);
    if (button) {
      // Across the row's own buttons, and back to the row before the first.
      if (go) { const next = buttons.indexOf(button) + go; if (next < 0) void focusRow(at); else buttons[next]?.focus(); }
      else if (e.key === 'Escape') void focusRow(at);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') void focusRow(at + (e.key === 'ArrowDown' ? 1 : -1));
      else return;
    } else if (e.key === 'ArrowDown') void focusRow(at + 1);
    else if (e.key === 'ArrowUp') { if (at) void focusRow(at - 1); else search?.focus(); }
    else if (e.key === 'Home') void focusRow(0);
    else if (e.key === 'End') void focusRow(rows.length - 1);
    else if (go > 0) {
      if (row.children?.length && !row.open) toggle(row, true);
      else if (row.children?.length) void focusRow(at + 1);
      else buttons[0]?.focus();
    } else if (go < 0) {
      if (row.open) toggle(row, false);
      else if (parent >= 0) void focusRow(parent);
    } else if (e.key === 'Enter' || e.key === ' ') activate(row);
    else if (e.key === 'F2' && placeOf(row)) void rename(row);
    else if (e.key === 'Delete' && placeOf(row)) void remove(row);
    else if (e.key === 'F10' && e.shiftKey && rowEl(row.key)) openMenu(row, rowEl(row.key)!);
    else if (e.key === 'Escape' && cut) { cut = null; notice = ''; }
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  function searchKey(e: KeyboardEvent) {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); void focusRow(0); }
    else if (e.key === 'Enter') {
      // The first hit, not the group it stands in.
      const i = searching ? rows.findIndex((r) => r.run) : -1;
      if (i >= 0) { e.preventDefault(); void focusRow(i); }
    }
  }

  function optionItems(): MenuEntry[] {
    const keys = (nodes: Node[]): string[] => nodes.flatMap((n) => (n.children?.length ? [n.key, ...keys(n.children)] : []));
    const groups = keys(roots);
    return [
      { kind: 'item', label: t().navigator.expandAll, run: () => setFolded(new Set()) },
      { kind: 'item', label: t().navigator.collapseAll, run: () => setFolded(new Set(groups)) },
      { kind: 'sep' },
      { kind: 'item', label: t().autoText.manage, run: onManage },
      { kind: 'sep' },
      ...layoutItems(layout, setLayout),
    ];
  }

  let heading = $state<HTMLHeadingElement>();
  let search = $state<HTMLInputElement>();
  /** Where a hit lies, said on its row where the group above does not say it all. */
  const pathOf = (row: Row) => (row.folder ? '' : folderLabel(placeOf(row) ?? []));
  const tipOf = (row: Row) => [row.label, pathOf(row), row.text ? autoTextPreview(row.text, 300) : row.tip].filter(Boolean).join('\n');
</script>

{#snippet act(id: string, icon: 'pencil' | 'copy' | 'trash', label: string, row: Row, run: (row: Row) => unknown)}
  <button class="act" data-act={id} tabindex={rows[at]?.key === row.key ? 0 : -1} title={label} aria-label={`${label}: ${row.label}`} onclick={() => { activeKey = row.key; void run(row); }}><Icon name={icon} size={14} /></button>
{/snippet}

<aside class="lib-pane ui-zoom size-{layout.size}" class:left aria-labelledby="lib-pane-title" style:flex-basis="{width}px" style:--row="{rowHeight}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={m().paneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <h2 class="title" id="lib-pane-title" tabindex="-1" bind:this={heading}>{paneTemplates() ? m().title : t().autoText.title}</h2>
    <PaneOptions label={m().options} {left} items={optionItems} />
    <button class="close" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>
  <input class="search" type="search" bind:this={search} bind:value={query} onkeydown={searchKey} dir="auto" placeholder={searchLabel} aria-label={searchLabel} />
  <p class="said" role="status">{said}</p>
  <p class="notice" role="status">{notice || (searching && !rows.length ? m().noMatch : '')}</p>
  <div class="body" bind:this={scroller} bind:clientHeight={height} onscroll={look}>
    <!-- svelte-ignore a11y_interactive_supports_focus -->
    <div role="tree" aria-labelledby="lib-pane-title" bind:this={tree} tabindex={windowed && (at < from || at >= to) ? 0 : -1} {onkeydown}
      style:padding-top="{from * rowHeight}px" style:padding-bottom="{(rows.length - to) * rowHeight}px">
      {#each rows.slice(from, to) as row (row.key)}
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div class="row" class:root={row.level === 1} class:group={!!row.children} class:hint={row.hint} class:drop={drag?.mark === row.key} class:moving={(drag?.row ?? cut)?.key === row.key} role="treeitem" data-key={row.key} style:--level={row.level - 1}
          aria-level={row.level} aria-posinset={row.pos} aria-setsize={row.size} aria-expanded={row.children?.length ? !!row.open : undefined} aria-selected="false" aria-label={row.label}
          aria-disabled={(row.text && !editable) || undefined} tabindex={rows[at]?.key === row.key ? 0 : -1} title={row.hint ? undefined : tipOf(row)}
          onfocus={() => (activeKey = row.key)} onpointerdown={(e) => onpointerdown(e, row)}
          onclick={(e) => { if (!(e.target as Element).closest('button')) { activeKey = row.key; activate(row); } }}
          oncontextmenu={(e) => { if (menuOf(row).length) { e.preventDefault(); openMenu(row, e.currentTarget, e.clientX, e.clientY); } }}>
          {#if row.children}
            <svg class="twist icon-flip" class:open={row.open} class:none={!row.children.length} width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="M3.5 2l3 3-3 3" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" /></svg>
          {/if}
          <span class="label doc-quote" dir="auto">{row.label}</span>
          {#if searching && (placeOf(row)?.length ?? 0) > 1 && !row.folder}<bdi class="muted path">{pathOf(row)}</bdi>{/if}
          {#if row.text?.shortcut}<bdi class="muted key">{row.text.shortcut}</bdi>{/if}
          {#if row.count}<span class="muted">{row.count}</span>{/if}
          {#if row.key === TEXT || (row.key === OWN && own.save)}
            <button class="act" data-act="newFolder" tabindex={rows[at]?.key === row.key ? 0 : -1} title={t().folders.new} aria-label={t().folders.new} onclick={() => newFolder(row)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.75 12.75v-9.5h4.5l1.5 1.75h6.5v7.75zM8 7v4M6 9h4" /></svg>
            </button>
          {/if}
          {#if row.key === TEXT}
            <button class="act keep" data-act="saveText" tabindex={rows[at]?.key === row.key ? 0 : -1} disabled={!hasSelection} aria-label={t().autoText.saveSelection}
              title={hasSelection ? t().autoText.saveSelection : `${t().autoText.saveSelection}\n${t().autoText.needsSelection}`} onmousedown={(e) => e.preventDefault()} onclick={() => saveSelection()}>{@render plus()}</button>
          {:else if row.key === FORMS && own.save}
            <button class="act keep" data-act="saveTemplate" tabindex={rows[at]?.key === row.key ? 0 : -1} disabled={!editor} aria-label={t().ownTemplates.saveAs} title={t().ownTemplates.saveAs} onclick={onSaveTemplate}>{@render plus()}</button>
          {:else if row.folder}
            <button class="act" data-act="category" tabindex={rows[at]?.key === row.key ? 0 : -1} aria-haspopup="menu" aria-label={`${m().more}: ${row.label}`} title={m().more} onclick={(e) => openMenu(row, e.currentTarget)}>
              <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3" /><circle cx="8" cy="8" r="1.3" /><circle cx="12.5" cy="8" r="1.3" /></svg>
            </button>
          {:else if can(row).change}
            {@render act('rename', 'pencil', t().ownTemplates.rename, row, rename)}
            {#if can(row).copy}{@render act('copy', 'copy', m().copy, row, duplicate)}{/if}
            {@render act('delete', 'trash', t().browserDocs.delete, row, remove)}
          {/if}
        </div>
      {/each}
    </div>
  </div>
</aside>
{#if menu}
  <div class="menu-layer"><ContextMenu top={menu.y} left={menu.x} items={menu.items} onClose={closeMenu} /></div>
{/if}

{#if drag}
  {@const end = drag.x > window.innerWidth / 2}
  <div class="ghost" aria-hidden="true" style:top="{drag.y + 14}px" style:left={end ? undefined : `${drag.x + 10}px`} style:right={end ? `${window.innerWidth - drag.x + 6}px` : undefined}>
    <span class="doc-quote" dir="auto">{drag.row.label}</span>
    {#if drag.into}<bdi class="muted">{placeName(drag.row.section!, drag.into)}</bdi>{/if}
  </div>
{/if}

{#snippet plus()}
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M7 2.5v9M2.5 7h9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" /></svg>
{/snippet}

<style>
  .lib-pane {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 0 0 260px;
    min-width: 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    --pane-text: 0.8rem;
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  .lib-pane.left { order: -2; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  header { display: flex; align-items: center; gap: 6px; padding-block: 6px; padding-inline: 10px 6px; border-bottom: 1px solid var(--color-border); }
  .title { flex: 1; min-width: 0; margin: 0; font-size: inherit; font-weight: 600; outline: none; }
  .close { border: 1px solid transparent; border-radius: var(--radius); background: none; color: var(--color-text-muted); padding: 2px 6px; font: inherit; cursor: pointer; }
  .close:hover { background: var(--color-btn-hover); color: var(--color-text); }
  .search { flex: none; margin: 6px 10px; height: 26px; border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text); padding: 0 6px; font: inherit; }
  .notice { margin: 0; padding: 0 10px 6px; color: var(--color-text-muted); }
  .notice:empty { display: none; }

  .body { flex: 1; min-height: 0; overflow-y: auto; overflow-anchor: none; border-top: 1px solid var(--color-border); font-size: var(--pane-text); }
  [role='tree'] { outline: none; }
  .row {
    display: flex;
    align-items: center;
    gap: 4px;
    box-sizing: border-box;
    height: var(--row);
    /* An entry's text stands under its group's, past the group's arrow. */
    padding-inline: calc(6px + 14px * var(--level) + 14px) 6px;
    cursor: pointer;
  }
  .row.group { padding-inline-start: calc(6px + 14px * var(--level)); font-weight: 600; }
  .row.root { background: var(--color-bg); }
  .row:hover { background: var(--color-btn-hover); }
  .row:focus-visible, .act:focus-visible, .close:focus-visible { outline: 2px solid var(--color-primary); outline-offset: -2px; }
  .row[aria-disabled] { cursor: default; }
  .row[aria-disabled] .label { opacity: 0.5; }
  .row.hint { height: auto; padding-block: 5px; color: var(--color-text-muted); cursor: default; }
  .row.hint:hover { background: none; }
  .label { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .hint .label { white-space: normal; }
  .row { user-select: none; -webkit-user-select: none; }
  .row.moving { opacity: 0.5; }
  .row.drop, .row.drop:hover { background: color-mix(in srgb, var(--color-primary) 15%, transparent); box-shadow: inset 0 0 0 1px var(--color-primary); }
  .path { max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .said { position: absolute; width: 1px; height: 1px; margin: 0; overflow: hidden; clip-path: inset(50%); }
  :global(html.lib-dragging), :global(html.lib-dragging *) { cursor: grabbing !important; }
  .ghost {
    position: fixed; z-index: 300; display: flex; flex-direction: column; max-width: 240px; padding: 4px 8px; pointer-events: none;
    border: 1px solid var(--color-border); border-radius: var(--radius); background: var(--color-surface); color: var(--color-text);
    font-family: var(--font-sans); font-size: 0.8rem; box-shadow: var(--w-menu-shadow);
  }
  .ghost > * { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .muted { flex: none; color: var(--color-text-muted); font-weight: 400; font-size: 0.92em; }
  .key { max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .twist { flex: none; color: var(--color-text-muted); }
  .twist.open { transform: rotate(90deg); }
  .twist.none { visibility: hidden; }
  .act { display: none; flex: none; align-items: center; border: 0; border-radius: var(--radius); background: none; color: var(--color-text-muted); padding: 3px; font: inherit; cursor: pointer; }
  .act.keep, .row:hover .act, .row:focus-within .act { display: inline-flex; }
  .act:hover:not(:disabled) { background: color-mix(in srgb, var(--color-text) 12%, transparent); color: var(--color-text); }
  .act:disabled { opacity: 0.4; cursor: default; }
  .row:is(:hover, :focus-within) .key { display: none; }
  @media (hover: none) { .act { display: inline-flex; } }
  .menu-layer { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .menu-layer :global(.cm-menu) { pointer-events: auto; }
</style>
