// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The spell-check language and the grammar check as the status bar's picker and switch, the
// island and the Review tab's Spelling menu offer them.
import type { Editor } from '@tiptap/core';
import { LANGUAGES, NO_LANGUAGE, codeForTag, documentLangs, findLanguage, tagForLanguage, westernCode, type DocumentLanguage, type LanguageDef } from '../storage/documentLanguage';
import { autoLanguage, detectLanguage, setAutoLanguage } from '../spell/detect.svelte';
import { grammarEnabled, grammarEngine, grammarServerHost, setGrammarEnabled } from '../spell/grammar.svelte';
import { uniformLanguage } from '../utils/selectionFormat';
import { focusInPlace } from '../editor/extensions/overlay';
import type { MenuEntry } from '../editor/contextMenuItems';
import { t } from '../i18n/i18n.svelte';

type Item = Extract<MenuEntry, { kind: 'item' }>;
export type LanguageContext = {
  value: DocumentLanguage;
  other: string | null;
  editor: Editor | null;
  tick: number;
  /** Sets the whole document's language, clearing what paragraphs and runs name. */
  onChange: (code: DocumentLanguage) => void;
};

// A language without a bundled dictionary still names the document's language; the
// suffix says that checking stays off, as the grammar switch says for its engine.
function label(l: LanguageDef): string {
  return l.noDict ? `${l.label} ${t().spellPicker.noDictionary}` : l.label;
}

/** The language at the cursor and the entries that set one; call it while a component initialises. */
export function languageChoice(context: () => LanguageContext) {
  const { value, other, editor, tick } = $derived(context());

  // The language in force at the cursor: the run's own, else its paragraph's, else the
  // document's, each the asian one on East Asian text. '' where the selection spans two
  // — the box then shows nothing, as the font and size boxes do.
  const atCursor = $derived.by(() => {
    if (tick < 0 || !editor) return tagForLanguage(value);
    const tag = uniformLanguage(editor.state, documentLangs(value, other));
    return tag === '' ? '' : tag ?? tagForLanguage(value);
  });
  const selected = $derived(atCursor ? codeForTag(atCursor) ?? atCursor : '');

  // The language the cursor's paragraph is checked in when detection, not the file, says
  // so: the paragraph names none and the cursor's run follows it.
  const detected = $derived.by(() => {
    if (tick < 0 || !editor || !autoLanguage()) return undefined;
    const { $from: from, $to: to } = editor.state.selection;
    if (from.parent !== to.parent || from.parent.attrs.lang || atCursor !== tagForLanguage(value)) return undefined;
    const code = detectLanguage(from.parent);
    return code && code !== value ? findLanguage(code) : undefined;
  });

  // The box's text: the detected language, several languages, one we have no dictionary for (still named, so it
  // is not silently lost), a listed one, or checking off.
  const shown = $derived.by(() => {
    if (detected) return `${label(detected)} ${t().spellPicker.detected}`;
    if (atCursor === '') return t().spellPicker.mixed;
    const def = LANGUAGES.find((l) => l.code === selected);
    if (def) return label(def);
    return atCursor || t().spellPicker.noSpellCheck;
  });

  // The caret stays where it was, so the view does too: a caret left above would pull it
  // back up.
  function applyToDocument(code: DocumentLanguage) {
    context().onChange(code);
    if (editor) focusInPlace(editor.view);
  }

  // LibreOffice splits the same way: a selection takes a run, a bare cursor the paragraph.
  // The tag's script picks the slot (language.ts).
  function applyHere(code: DocumentLanguage) {
    const tag = tagForLanguage(code) ?? code;
    if (editor!.state.selection.empty) editor!.chain().focus().setBlockLanguage(tag).run();
    else editor!.chain().focus().setRunLanguage(tag).run();
  }

  return {
    get shown() { return shown; },
    /** Checking off for the whole document. */
    none: (): Item => ({ kind: 'item', label: t().spellPicker.noSpellCheck, checked: value === NO_LANGUAGE, run: () => applyToDocument(NO_LANGUAGE) }),
    forDocument: (): Item[] => LANGUAGES.map((l) => ({ kind: 'item', label: label(l), checked: l.code === value, run: () => applyToDocument(l.code) })),
    /** The paragraph at a caret, or the selection; null without an editor. */
    here: (): { label: string; items: Item[] } | null => (tick >= 0 && editor ? {
      label: editor.state.selection.empty ? t().spellPicker.forParagraph : t().spellPicker.forSelection,
      items: LANGUAGES.map((l) => ({ kind: 'item', label: label(l), checked: l.code === selected, run: () => applyHere(l.code) })),
    } : null),
    /** Writes what the check already uses into the paragraph, so the file carries it. */
    applyDetected: (): Item | null => {
      const det = detected;
      return det ? { kind: 'item', label: t().spellPicker.applyDetected(det.label), run: () => editor!.chain().focus().setBlockLanguage(tagForLanguage(det.code) ?? det.code).run() } : null;
    },
    auto: (): Item => ({ kind: 'item', label: t().spellPicker.autoDetect, checked: autoLanguage(), run: () => setAutoLanguage(!autoLanguage()) }),
  };
}

/** The grammar switch for the text at the cursor; `available` false greys it, `title` says why. */
export function grammarChoice({ value, other, editor, tick }: Omit<LanguageContext, 'onChange'>) {
  const tag = tick < 0 || !editor ? null : uniformLanguage(editor.state, documentLangs(value, other));
  const engine = grammarEngine(tag === null ? westernCode(value, other) : tag === '' ? NO_LANGUAGE : codeForTag(tag) ?? NO_LANGUAGE);
  return {
    available: engine !== null,
    on: engine !== null && grammarEnabled(),
    title: engine === null ? t().grammar.unavailable : engine === 'harper' ? t().grammar.hint : t().grammar.hintServer(grammarServerHost()),
    set: setGrammarEnabled,
  };
}
