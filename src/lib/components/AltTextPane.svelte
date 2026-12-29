<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import { tick as settled, untrack } from 'svelte';
  import type { Editor } from '@tiptap/core';
  import { NodeSelection, type Transaction } from '@tiptap/pm/state';
  import type { Node as PmNode } from '@tiptap/pm/model';
  import { altTextTarget } from './frameCommands';
  import { altTextRequest } from './altTextState.svelte';
  import { objectOf } from '../utils/accessibility';
  import { closeGroup } from '../editor/undo';
  import { reading } from '../collab/reading.svelte';
  import { restrictionMode } from '../storage/editRestriction.svelte';
  import ReadGate from './ReadGate.svelte';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { clampPaneWidth, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout, dockSide } from '../storage/panes.svelte';
  import { focusInPlace } from '../editor/extensions/overlay';

  // The alternative text of the selected picture, text box or shape, beside the page so the
  // frame stays in sight. It follows the selection and writes without an OK: on blur, on a
  // switch, on closing and after a typing pause, each write one undo step.
  let { editor, tick, onClose }: { editor: Editor | null; tick: number; onClose: () => void } = $props();

  const MIN_WIDTH = 200;
  const PAUSE_MS = 700;
  const layout = $derived(paneLayout('altText'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('altText', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  let target = $state<{ ed: Editor; pos: number } | null>(null);
  let preview = $state<{ label: string; src: string; excerpt: string } | null>(null);
  let text = $state('');
  let areaEl = $state<HTMLTextAreaElement | null>(null);
  // The alt text as the document had it when last read or written: a differing one came from elsewhere (undo, a peer).
  let written = '';
  let timer: ReturnType<typeof setTimeout> | undefined;

  const locked = $derived.by(() => {
    void tick;
    return reading() || !!restrictionMode() || !editor?.isEditable;
  });

  const altOf = (node: PmNode | null | undefined) => String(node?.attrs.alt ?? '');

  function describe(ed: Editor, pos: number, node: PmNode) {
    const dom = ed.view.nodeDOM(pos) as HTMLElement | null;
    const img = dom instanceof HTMLImageElement ? dom : dom?.querySelector?.('img');
    const words = node.type.name === 'textBox' ? node.textContent.trim() : '';
    preview = {
      label: t().accessibility.objects[objectOf(node)],
      src: img?.currentSrc || img?.src || '',
      excerpt: words.length > 80 ? `${words.slice(0, 77).trimEnd()}…` : words,
    };
  }

  /** Writes what was typed onto the frame described, if it differs from what the frame has.
   *  Nothing typed, nothing written: the frame may have taken an alt text from elsewhere. */
  function flush() {
    clearTimeout(timer);
    timer = undefined;
    const tg = target;
    if (!tg || tg.ed.isDestroyed || locked || text === written) return;
    const node = tg.ed.state.doc.nodeAt(tg.pos);
    const value = text.trim();
    if (!node || !('alt' in node.attrs) || value === altOf(node)) return;
    const tr = tg.ed.state.tr.setNodeAttribute(tg.pos, 'alt', value);
    closeGroup(tr);
    written = value;
    tg.ed.view.dispatch(tr);
  }

  /** Takes up the selected frame, or keeps the current one and picks up a change from elsewhere. */
  function follow() {
    const ed = editor;
    const pos = ed ? altTextTarget(ed) : null;
    const node = ed && pos != null ? ed.state.doc.nodeAt(pos) : null;
    const frame = !!node && 'alt' in node.attrs;
    if (target && ed && target.ed === ed && target.pos === pos && frame) {
      if (altOf(node) !== written) {
        clearTimeout(timer);
        timer = undefined;
        written = text = altOf(node);
      }
      describe(ed, pos, node);
      return;
    }
    flush();
    target = ed && frame && pos != null ? { ed, pos } : null;
    written = text = frame ? altOf(node) : '';
    if (ed && frame && pos != null) describe(ed, pos, node);
    else preview = null;
  }

  $effect(() => {
    void tick;
    void editor;
    untrack(follow);
  });

  // The frame's place moves with edits before it (another client's too).
  $effect(() => {
    const ed = editor;
    if (!ed) return;
    const onTr = ({ transaction }: { transaction: Transaction }) => {
      if (target?.ed !== ed || !transaction.docChanged) return;
      // A frame deleted takes its target along, so no text meant for it lands on the next one.
      const at = transaction.mapping.mapResult(target.pos, 1);
      target = at.deletedAfter ? null : { ed, pos: at.pos };
    };
    ed.on('transaction', onTr);
    return () => { ed.off('transaction', onTr); };
  });

  // A request (`openAltText`) selects its frame, brings it into view and focuses the text.
  let answered = 0;
  $effect(() => {
    const r = altTextRequest();
    if (r.n === answered) return;
    answered = r.n;
    untrack(() => void answer(r.pos));
  });

  async function answer(pos: number | null) {
    const ed = editor;
    if (!ed) return;
    const node = pos == null ? null : ed.state.doc.nodeAt(pos);
    if (pos != null && node && 'alt' in node.attrs && altTextTarget(ed) !== pos) {
      ed.view.dispatch(ed.state.tr.setSelection(NodeSelection.create(ed.state.doc, pos)));
    }
    follow();
    reveal();
    await settled();
    if (!areaEl?.disabled) areaEl?.focus();
  }

  /** Scrolls the frame into view where it is not, a third of the way down. */
  function reveal() {
    const tg = target;
    const dom = tg ? (tg.ed.view.nodeDOM(tg.pos) as HTMLElement | null) : null;
    const scroller = dom?.closest?.('.editor');
    if (!dom || !scroller) return;
    const r = dom.getBoundingClientRect(), box = scroller.getBoundingClientRect();
    if (r.top >= box.top && r.bottom <= box.bottom) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scroller.scrollBy({ top: r.top - (box.top + box.height / 3), behavior: reduce ? 'auto' : 'smooth' });
  }

  function typed() {
    clearTimeout(timer);
    timer = setTimeout(flush, PAUSE_MS);
  }

  function key(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    flush();
    if (target) focusInPlace(target.ed.view);
  }

  function close() {
    flush();
    onClose();
  }

  $effect(() => () => flush());

  // A phone may never bring a hidden page back: written before the autosave, which listens on
  // the document, stores the text.
  $effect(() => {
    addEventListener('visibilitychange', flush, true);
    addEventListener('pagehide', flush, true);
    return () => { removeEventListener('visibilitychange', flush, true); removeEventListener('pagehide', flush, true); };
  });
</script>

<aside class="alt-text-pane ui-zoom size-{layout.size}" class:left aria-label={t().ribbon.altText} style:flex-basis="{width}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={t().ribbon.altTextPaneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <span class="title">{t().ribbon.altText}</span>
    <PaneOptions label={t().ribbon.altTextOptions} {left} items={() => layoutItems(layout, setLayout)} />
    <button class="close" onclick={close} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>

  <div class="body">
    {#if preview}
      <div class="frame">
        {#if preview.src}<img class="thumb" src={preview.src} alt="" />{/if}
        <div class="what">
          <span class="kind">{preview.label}</span>
          {#if preview.excerpt}<span class="quote doc-quote" dir="auto">{preview.excerpt}</span>{/if}
        </div>
      </div>
    {:else}
      <p class="none">{t().ribbon.altTextNoFrame}</p>
    {/if}
    <p class="guide" id="alt-text-guide">{t().ribbon.altTextGuide}</p>
    <ReadGate>
      <textarea
        bind:this={areaEl}
        bind:value={text}
        rows="6"
        dir="auto"
        disabled={!target || locked}
        aria-label={t().ribbon.altText}
        aria-describedby="alt-text-guide"
        oninput={typed}
        onblur={flush}
        onkeydown={key}
      ></textarea>
    </ReadGate>
  </div>
</aside>

<style>
  .alt-text-pane {
    display: flex;
    flex-direction: column;
    position: relative;
    flex: 0 0 260px;
    min-width: 0;
    border-left: 1px solid var(--color-border);
    background: var(--color-surface);
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.8rem;
    --pane-text: 0.8rem;
    margin-top: calc(var(--toolbar-overlay-h, 0px) / var(--zoomed, 1));
  }
  /* Docked left it sits beside the navigator, the reviewing panes stay nearest the page. */
  .alt-text-pane.left { order: -2; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block: 6px;
    padding-inline: 10px 6px;
    border-bottom: 1px solid var(--color-border);
  }
  .title { flex: 1; font-weight: 600; }
  .close {
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: none;
    color: var(--color-text-muted);
    padding: 2px 6px;
    font: inherit;
    cursor: pointer;
  }
  .close:hover { background: var(--color-btn-hover); color: var(--color-text); }

  .body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px;
    font-size: var(--pane-text);
  }
  p { margin: 0; line-height: 1.4; }
  .none, .guide { color: var(--color-text-muted); }
  .frame { display: flex; align-items: center; gap: 10px; min-width: 0; }
  .thumb {
    flex: none;
    max-width: 64px;
    max-height: 64px;
    border: 1px solid var(--color-border);
    border-radius: 3px;
    object-fit: contain;
    background: #fff;
  }
  .what { display: grid; gap: 2px; min-width: 0; }
  .kind { font-weight: 600; }
  .quote { color: var(--color-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  textarea {
    width: 100%;
    box-sizing: border-box;
    min-height: 7em;
    resize: vertical;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: var(--color-surface);
    color: var(--color-text);
    padding: 6px 8px;
    font: inherit;
    line-height: 1.4;
  }
  textarea:focus { outline: none; border-color: var(--color-primary); }
  textarea:disabled { opacity: 0.55; }
</style>
