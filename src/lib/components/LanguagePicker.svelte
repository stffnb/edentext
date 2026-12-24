<!-- SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md -->

<script lang="ts">
  import type { Editor } from '@tiptap/core';
  import { LANGUAGES, NO_LANGUAGE, tagForLanguage, codeForTag, documentLangs, findLanguage, type DocumentLanguage, type LanguageDef } from '../storage/documentLanguage';
  import { autoLanguage, detectLanguage, setAutoLanguage } from '../spell/detect.svelte';
  import { uniformLanguage } from '../utils/selectionFormat';
  import { t, uiRtl } from '../i18n/i18n.svelte';
  import type { MenuEntry } from '../editor/contextMenuItems';
  import { borrowAnchor, pickerAnchor } from './ribbon/menu.svelte';
  import ContextMenu from './ContextMenu.svelte';
  import { focusInPlace } from '../editor/extensions/overlay';

  let {
    value,
    other = null,
    onChange,
    editor = null,
    tick = -1,
  }: {
    value: DocumentLanguage;
    other?: string | null;
    onChange: (code: DocumentLanguage) => void;
    editor?: Editor | null;
    tick?: number;
  } = $props();

  // The header/footer editor has no Language extension — there the box only sets the
  // document's language.
  let canSet = $derived(!!editor && typeof editor.commands.setBlockLanguage === 'function');

  // The language in force at the cursor: the run's own, else its paragraph's, else the
  // document's, each the asian one on East Asian text. '' where the selection spans two
  // — the box then shows nothing, as the font and size boxes do.
  let atCursor = $derived.by(() => {
    if (tick < 0 || !editor || !canSet) return tagForLanguage(value);
    const tag = uniformLanguage(editor.state, documentLangs(value, other));
    return tag === '' ? '' : tag ?? tagForLanguage(value);
  });
  let selected = $derived(atCursor === '' ? '' : `sel:${codeForTag(atCursor ?? '') ?? atCursor}`);

  // A language without a bundled dictionary still names the document's language; the
  // suffix says that checking stays off, as the grammar switch says for its engine.
  function label(l: LanguageDef): string {
    return l.noDict ? `${l.label} ${t().spellPicker.noDictionary}` : l.label;
  }

  function apply(raw: string) {
    const [scope, code] = raw.split(':');
    if (scope === 'doc') {
      onChange(code);
      // The document's language is the one everything without an opinion follows, so the
      // overrides go with it — LibreOffice's "For all text" clears them too. The caret stays
      // where it was, so the view does too: a caret left above would pull it back up.
      if (!canSet) return;
      editor!.chain().selectAll().setBlockLanguage(null).setRunLanguage(null).setTextSelection(editor!.state.selection.from).run();
      focusInPlace(editor!.view);
      return;
    }
    const tag = tagForLanguage(code) ?? code;
    if (!canSet) return;
    // LibreOffice splits the same way: a selection takes a run, a bare cursor the paragraph.
    // The tag's script picks the slot (language.ts).
    if (editor!.state.selection.empty) editor!.chain().focus().setBlockLanguage(tag).run();
    else editor!.chain().focus().setRunLanguage(tag).run();
  }

  // The language the cursor's paragraph is checked in when detection, not the file, says
  // so: the paragraph names none and the cursor's run follows it.
  let detected = $derived.by(() => {
    if (tick < 0 || !editor || !canSet || !autoLanguage()) return undefined;
    const { $from: from, $to: to } = editor.state.selection;
    if (from.parent !== to.parent || from.parent.attrs.lang || atCursor !== tagForLanguage(value)) return undefined;
    const code = detectLanguage(from.parent);
    return code && code !== value ? findLanguage(code) : undefined;
  });

  // The box's text: the detected language, several languages, one we have no dictionary for (still named, so it
  // is not silently lost), a listed one, or checking off.
  let shown = $derived.by(() => {
    if (detected) return `${label(detected)} ${t().spellPicker.detected}`;
    if (atCursor === '') return t().spellPicker.mixed;
    const def = LANGUAGES.find((l) => `sel:${l.code}` === selected);
    if (def) return label(def);
    return atCursor || t().spellPicker.noSpellCheck;
  });

  function entries(): MenuEntry[] {
    const p = t().spellPicker;
    const det = detected;
    return [
      // Writes what the check already uses into the paragraph, so the file carries it.
      ...(det ? [
        { kind: 'item', label: p.applyDetected(det.label), run: () => editor!.chain().focus().setBlockLanguage(tagForLanguage(det.code) ?? det.code).run() },
        { kind: 'sep' },
      ] satisfies MenuEntry[] : []),
      { kind: 'item', label: p.noSpellCheck, checked: value === NO_LANGUAGE && !atCursor, run: () => apply(`doc:${NO_LANGUAGE}`) },
      { kind: 'sep' },
      { kind: 'item', label: editor?.state.selection.empty === false ? p.forSelection : p.forParagraph, disabled: true, run: () => {} },
      ...LANGUAGES.map((l): MenuEntry => ({ kind: 'item', label: label(l), checked: `sel:${l.code}` === selected, run: () => apply(`sel:${l.code}`) })),
      { kind: 'sep' },
      { kind: 'sub', label: p.forAllText, items: LANGUAGES.map((l): MenuEntry => ({ kind: 'item', label: label(l), run: () => apply(`doc:${l.code}`) })) },
      { kind: 'sep' },
      { kind: 'item', label: p.autoDetect, checked: autoLanguage(), run: () => setAutoLanguage(!autoLanguage()) },
    ];
  }

  // A menu of our own rather than a native list: macOS centres that on the chosen entry,
  // which in the status bar leaves it a sliver that has to be scrolled.
  let menu = $state<{ items: MenuEntry[]; x: number; y: number } | null>(null);
  let button: HTMLButtonElement | undefined = $state();
  let closedAt = 0;

  function close() {
    // A press on the button closes the menu ahead of its own click, which must not reopen it.
    if (button?.matches(':hover')) closedAt = performance.now();
    menu = null;
    queueMicrotask(() => { if (!document.activeElement || document.activeElement === document.body) button?.focus(); });
  }

  function toggle() {
    if (menu || performance.now() - closedAt < 300 || !button) { menu = null; return; }
    const at = pickerAnchor(button);
    if (!at) return;
    const { box, bottom } = at;
    // In the lower half the menu opens upward: placed at the top edge, it flips above it.
    const up = box.top > window.innerHeight / 2;
    menu = { items: entries(), x: uiRtl() ? box.right : box.left, y: up ? box.top - 2 : bottom + 2 };
  }
</script>

<button class="lang-picker" class:open={!!menu} bind:this={button} onclick={toggle}
  aria-haspopup="menu" aria-expanded={!!menu} aria-label={t().spellPicker.label} title={t().spellPicker.label}>
  <svg width="13" height="13" viewBox="0 0 18 18" fill="none" aria-hidden="true">
    <path d="M2 13l3-8 3 8M3.2 10.5h3.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M11 14.5l1.6-1.6 1.6 1.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
  </svg>
  <span>{shown}</span>
</button>
{#if menu}
  <div class="menu-layer" use:borrowAnchor>
    <ContextMenu top={menu.y} left={menu.x} items={menu.items} onClose={close} heading={t().spellPicker.label} />
  </div>
{/if}

<style>
  .lang-picker {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    border: none;
    background: transparent;
    color: var(--color-text);
    font-family: var(--font-sans);
    font-size: 0.75rem;
    padding: 1px 2px;
    border-radius: 2px;
    cursor: pointer;
    white-space: nowrap;
  }

  .lang-picker svg {
    flex: none;
    opacity: 0.8;
  }

  .lang-picker:hover:not(:disabled), .lang-picker.open {
    background: var(--color-btn-hover);
  }

  .lang-picker:disabled { opacity: 0.4; cursor: default; }

  .menu-layer { position: fixed; inset: 0; z-index: 300; pointer-events: none; }
  .menu-layer :global(.cm-menu) { pointer-events: auto; }
</style>
