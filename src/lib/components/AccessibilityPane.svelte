<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import type { Node as PmNode } from '@tiptap/pm/model';
  import { checkAccessibility, fixTransaction, SEVERITY_ORDER, type A11yFinding } from '../utils/accessibility';
  import { selectRange } from './reviewItems';
  import { openAltText } from './frameCommands';
  import PaneResize from './PaneResize.svelte';
  import PaneOptions, { layoutItems } from './PaneOptions.svelte';
  import { styleSheet } from '../styles/sheet.svelte';
  import { editsHeld } from '../collab/reading.svelte';
  import { t } from '../i18n/i18n.svelte';
  import { clampPaneWidth, paneLayout, setPaneLayout, REVIEW_PANE_WIDTH, type PaneLayout, dockSide } from '../storage/panes.svelte';

  // The accessibility check's findings beside the page, as LibreOffice's sidebar deck and
  // Word's pane list them: grouped by severity, a click selects the place, a button fixes
  // what needs no more than one step. It rechecks a beat after the document changes.
  let { editor, tick, title, language, onProperties, onClose }: {
    editor: Editor | null;
    tick: number;
    title: string;
    language: string;
    onProperties: () => void;
    onClose: () => void;
  } = $props();

  const MIN_WIDTH = 200;
  const layout = $derived(paneLayout('accessibility'));
  const left = $derived(dockSide(layout.side) === 'left');
  const width = $derived(clampPaneWidth(layout.width, MIN_WIDTH));
  const setLayout = (patch: Partial<PaneLayout>) => setPaneLayout('accessibility', patch);
  const setWidth = (w: number) => setLayout({ width: clampPaneWidth(w, MIN_WIDTH) });

  let findings = $state<A11yFinding[]>([]);
  let checked: { doc: PmNode; key: string } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = () => {
    if (!editor) return;
    const doc = editor.state.doc, sheet = styleSheet();
    checked = { doc, key: `${title}\n${language}` };
    findings = checkAccessibility(doc, { title, language, sheet });
  };
  $effect(() => {
    if (tick < 0 || !editor) return;
    const doc = editor.state.doc, key = `${title}\n${language}`;
    void styleSheet();
    if (!checked) { run(); return; }
    if (checked.doc === doc && checked.key === key) return;
    timer ??= setTimeout(() => { timer = undefined; run(); }, 400);
  });
  $effect(() => () => clearTimeout(timer));

  let groups = $derived(SEVERITY_ORDER.map((s) => ({ severity: s, items: findings.filter((f) => f.severity === s) })).filter((g) => g.items.length));

  const a = () => t().accessibility;
  function label(f: A11yFinding): string {
    const m = a(), obj = f.object ? m.objects[f.object] : '';
    switch (f.kind) {
      case 'altText': return m.altText(obj);
      case 'floating': return m.floating(obj);
      case 'headingSkip': return m.headingSkip(f.levels![0], f.levels![1]);
      case 'lowContrast': return m.lowContrast(t().status.dec(f.ratio!));
      case 'smallText': return m.smallText(t().status.dec(f.sizePt!));
      case 'blankParagraphs': return m.blankParagraphs(f.count!);
      case 'noTitle': case 'noLanguage': case 'emptyHeading': case 'noHeadings':
      case 'tableNoHeader': case 'mergedCells': case 'urlLinkText': return m[f.kind];
    }
  }

  function jump(f: A11yFinding) {
    if (editor && f.to > f.from) selectRange(editor, f.from, f.to);
  }

  function fix(f: A11yFinding) {
    if (!editor) return;
    if (f.fix === 'title') { onProperties(); return; }
    if (f.fix === 'altText') { openAltText(f.from); return; }
    const tr = fixTransaction(editor.state, f);
    if (tr) editor.view.dispatch(tr);
    run();
  }
</script>

<aside class="a11y-pane ui-zoom size-{layout.size}" class:left aria-label={a().pane} style:flex-basis="{width}px">
  <PaneResize {width} min={MIN_WIDTH} {left} label={a().paneWidth} onWidth={setWidth} onReset={() => setWidth(REVIEW_PANE_WIDTH)} />
  <header>
    <span class="title">{a().pane}</span>
    <span class="count">{findings.length}</span>
    <PaneOptions label={a().options} {left} items={() => layoutItems(layout, setLayout)} />
    <button class="close" onclick={onClose} aria-label={t().common.close} title={t().common.close}>
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" aria-hidden="true"><path d="M2.5 2.5l7 7M9.5 2.5l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>
    </button>
  </header>

  <div class="body">
    {#if !findings.length}
      <p class="empty">{a().empty}</p>
    {/if}
    {#each groups as g (g.severity)}
      <h3 class="group sev-{g.severity}">{a().severity[g.severity]} <span class="count">{g.items.length}</span></h3>
      <ul>
        {#each g.items as f, i (`${f.kind}-${f.from}-${i}`)}
          <li class="sev-{f.severity}">
            <button class="finding" disabled={f.to <= f.from} onclick={() => jump(f)}>
              <span class="what">{label(f)}</span>
              {#if f.excerpt}<span class="quote doc-quote" dir="auto">{f.excerpt}</span>{/if}
              <span class="why">{a().why[f.kind]}</span>
            </button>
            {#if f.fix}
              <button class="fix" data-fix={f.fix} disabled={editsHeld() || (f.fix !== 'title' && !editor?.isEditable)} onclick={() => void fix(f)}>{a().fix[f.fix]}</button>
            {/if}
          </li>
        {/each}
      </ul>
    {/each}
  </div>
</aside>

<style>
  .a11y-pane {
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
  /* Docked left it sits beside the navigator, the reviewing panes stay nearest the page. */
  .a11y-pane.left { order: -2; border-left: none; border-right: 1px solid var(--color-border); }
  .size-small { --pane-text: 0.72rem; }
  .size-large { --pane-text: 1rem; }

  .body { flex: 1; min-height: 0; overflow-y: auto; font-size: var(--pane-text); }

  header {
    display: flex;
    align-items: center;
    gap: 6px;
    padding-block: 6px;
    padding-inline: 10px 6px;
    border-bottom: 1px solid var(--color-border);
  }
  .title { flex: 1; font-weight: 600; }
  .count { color: var(--color-text-muted); font-weight: normal; }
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

  .empty { padding: 12px 10px; color: var(--color-text-muted); }
  .group {
    margin: 0;
    padding: 8px 10px 4px;
    font-size: inherit;
    font-weight: 600;
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .group::before { content: ''; width: 8px; height: 8px; border-radius: 50%; background: var(--sev); }
  .sev-error { --sev: #c62828; }
  .sev-warning { --sev: #e09000; }
  .sev-hint { --sev: #1e6fd9; }

  ul { list-style: none; margin: 0; padding: 0; }
  li {
    padding: 6px 10px 8px;
    border-bottom: 1px solid var(--color-border);
    box-shadow: inset 3px 0 0 var(--sev);
  }
  .left li { box-shadow: inset -3px 0 0 var(--sev); }
  .finding {
    display: grid;
    gap: 2px;
    width: 100%;
    border: none;
    background: none;
    color: inherit;
    text-align: start;
    font: inherit;
    padding: 0;
    cursor: pointer;
  }
  .finding:disabled { cursor: default; color: inherit; }
  .finding:not(:disabled):hover .what { text-decoration: underline; }
  .what { font-weight: 600; }
  .quote { color: var(--color-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .why { color: var(--color-text-muted); font-size: 0.92em; }
  .fix {
    margin-top: 6px;
    border: 1px solid var(--color-border);
    border-radius: var(--radius);
    background: none;
    color: inherit;
    padding: 2px 8px;
    font: inherit;
    cursor: pointer;
  }
  .fix:hover:not(:disabled) { background: var(--color-btn-hover); }
  .fix:disabled { opacity: 0.5; cursor: default; }
</style>
