// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import type { Mark, ResolvedPos } from '@tiptap/pm/model';
import type { EditorView } from '@tiptap/pm/view';
import { closeHistory } from '@tiptap/pm/history';
import { ONE_STEP } from '../undo';
import { RECORDING, typedText } from './trackChanges';
import { changedRanges } from '../changedRanges';
import { autoCorrect, autoCorrectEntries, autoCorrectLists } from '../../storage/autoCorrect.svelte';
import { BUILTIN_REPLACEMENTS, DEFAULT_AUTOCORRECT_LISTS, type AutoCorrectEntry, type AutoCorrectLists, type AutoCorrectOptions } from '../../storage/autoCorrect';
import { spellController } from '../../spell/controller';
import { asianLang, documentLangs, isAsianTag, loadDocumentLanguageOther, tagForLanguage, westLang } from '../../storage/documentLanguage';
import { ASIAN_SCRIPT_RE } from '../../utils/script';
import { blockLangs, runLangs } from './paragraphStyle';

// AutoCorrect while typing, as LibreOffice does it. Every rule is decided from the
// block's text up to and including the character just typed, so `autoCorrectFix` is
// pure and `tests/unit/autocorrect.test.ts` covers the whole table.

// A replacement inside the examined text: `length` characters at `offset` become `text`.
export type AutoFix = { offset: number; length: number; text: string };

type Rule = {
  find: RegExp;
  // Which capture group the fix replaces; 0 is the whole match.
  group: number;
  text: string | ((m: RegExpExecArray) => string);
  // Which option switches it on.
  option: keyof AutoCorrectOptions;
  // The replacement-table entry it applies, which the user may change or remove.
  entry?: string;
};

// LibreOffice's quotes per language (its locale data): German opens low, English high,
// Russian and Ukrainian guillemets outside and the German pair inside, Persian guillemets
// throughout; Arabic and Hebrew keep the straight double quote. Japanese and Traditional
// Chinese take the corner brackets; Simplified and Korean use the English pair, so no entry.
const QUOTES: Record<string, { open: string; close: string; openOne: string; closeOne: string }> = {
  de: { open: '„', close: '“', openOne: '‚', closeOne: '‘' },
  en: { open: '“', close: '”', openOne: '‘', closeOne: '’' },
  fr: { open: '«\u00A0', close: '\u00A0»', openOne: '‘', closeOne: '’' },
  ru: { open: '«', close: '»', openOne: '„', closeOne: '“' },
  uk: { open: '«', close: '»', openOne: '„', closeOne: '“' },
  pl: { open: '„', close: '”', openOne: '‘', closeOne: '’' },
  ar: { open: '"', close: '"', openOne: '‘', closeOne: '’' },
  he: { open: '"', close: '"', openOne: '‘', closeOne: '’' },
  fa: { open: '«', close: '»', openOne: '«', closeOne: '»' },
  ja: { open: '「', close: '」', openOne: '『', closeOne: '』' },
  'zh-Hant': { open: '「', close: '」', openOne: '『', closeOne: '』' },
};

// Traditional Chinese is a region or a script away from Simplified, never a language of
// its own, so the whole tag decides — two characters would not tell them apart.
const ZH_TRADITIONAL = /^zh-(hant|tw|hk|mo)\b/i;

function quotesFor(lang: string) {
  if (ZH_TRADITIONAL.test(lang)) return QUOTES['zh-Hant'];
  return QUOTES[lang.slice(0, 2)] ?? QUOTES.en;
}

// After a letter, a single quote that closes no open one is an apostrophe (geht’s, м’ясо):
// LibreOffice's rule for the languages whose closing single quote is not ’ itself.
const APOSTROPHE_LANGS = /^(de|ru|uk)\b/i;

function isApostrophe(head: string, q: ReturnType<typeof quotesFor>): boolean {
  return /\p{L}$/u.test(head) && head.lastIndexOf(q.openOne) <= head.lastIndexOf(q.closeOne);
}

// A quote opens after nothing, whitespace, an opening bracket or a dash.
// The CJK punctuation is here for the same reason the western brackets are: Chinese
// puts no space before a quote, so without them every one after a word would close.
const BEFORE_OPEN = '(?:^|[\\s([{<„“‚‘«»\\u2013\\u2014\\u3000-\\u3002\\u300c\\u300e\\u3010\\uff08\\uff0c\\uff1a-])';
// What ends a word for the capitalization rules.
const WORD_END = '[\\s.,;:!?]';
// A full stop or colon may still be inside an address (anna.berger@…, www.…, https://…).
const FIRST_WORD_END = '(?:[.:]?\\s|[,;!?])';

// An abbreviation as the exception list is matched: without case, spaces and final stop,
// so "z. B.", "z.B." and "Z.B" are one entry.
export const abbreviationKey = (s: string) => s.replace(/\s+/g, '').replace(/\.$/, '').toLowerCase();

// The rules, most specific first — the first that matches wins.
const RULES: Rule[] = [
  // Replacement table (LibreOffice's default entries), applied on the closing character.
  // `entry` names the entry in BUILTIN_REPLACEMENTS the user can change or remove.
  { find: /<==>$/d, group: 0, text: '⇔', option: 'replacements', entry: '<==>' },
  { find: /<-->$/d, group: 0, text: '↔', option: 'replacements', entry: '<-->' },
  { find: /-->$/d, group: 0, text: '→', option: 'replacements', entry: '-->' },
  { find: /<--$/d, group: 0, text: '←', option: 'replacements', entry: '<--' },
  { find: /==>$/d, group: 0, text: '⇒', option: 'replacements', entry: '==>' },
  { find: /<==$/d, group: 0, text: '⇐', option: 'replacements', entry: '<==' },
  { find: /\(C\)$/di, group: 0, text: '©', option: 'replacements', entry: '(C)' },
  { find: /\(R\)$/di, group: 0, text: '®', option: 'replacements', entry: '(R)' },
  { find: /\(TM\)$/di, group: 0, text: '™', option: 'replacements', entry: '(TM)' },
  { find: /\+\/-$/d, group: 0, text: '±', option: 'replacements', entry: '+/-' },
  { find: /(?<![.…])\.\.\.$/d, group: 0, text: '…', option: 'replacements', entry: '...' },
  { find: /(?<![-<])->$/d, group: 0, text: '→', option: 'replacements', entry: '->' },
  // Fractions once the number is finished, so 1/25 stays.
  { find: /(?:^|[\s(])(1\/2)[\s.,;:!?)]$/d, group: 1, text: '½', option: 'replacements', entry: '1/2' },
  { find: /(?:^|[\s(])(1\/4)[\s.,;:!?)]$/d, group: 1, text: '¼', option: 'replacements', entry: '1/4' },
  { find: /(?:^|[\s(])(3\/4)[\s.,;:!?)]$/d, group: 1, text: '¾', option: 'replacements', entry: '3/4' },

  // Dashes, applied once the word after the dash is finished (LibreOffice's matrix).
  { find: /\S\s(--)\s\S+\s$/d, group: 1, text: '–', option: 'dashes' },
  { find: /\S\s(-)\s\S+\s$/d, group: 1, text: '–', option: 'dashes' },
  { find: /[^\s-](--)[^\s-]\S*\s$/d, group: 1, text: '—', option: 'dashes' },

  // Typographic quotes. The opening forms are tried first, so anything else closes.
  { find: new RegExp(`${BEFORE_OPEN}(")$`, 'd'), group: 1, text: '\0open', option: 'quotes' },
  { find: /(")$/d, group: 1, text: '\0close', option: 'quotes' },
  { find: new RegExp(`${BEFORE_OPEN}(')$`, 'd'), group: 1, text: '\0openOne', option: 'quotes' },
  { find: /(')$/d, group: 1, text: '\0closeOne', option: 'quotes' },

  // TWo INitial CApitals → Two Initial Capitals.
  {
    find: new RegExp(`(?:^|[\\s([{"'„“‚‘«])(\\p{Lu}(\\p{Lu})\\p{Ll}+)${WORD_END}$`, 'du'),
    group: 2, text: (m) => m[2].toLowerCase(), option: 'twoInitials',
  },

  // First letter of a sentence, once its first word is finished.
  {
    find: new RegExp(`^(\\p{Ll})\\p{L}*${FIRST_WORD_END}$`, 'du'),
    group: 1, text: (m) => m[1].toUpperCase(), option: 'capitalize',
  },
  {
    find: new RegExp(`[.!?]["'’“”»)\\]]?\\s+(\\p{Ll})\\p{L}*${FIRST_WORD_END}$`, 'du'),
    group: 1, text: (m) => m[1].toUpperCase(), option: 'capitalize',
  },
];

// The word carrying the full stop an "after a sentence end" match relied on —
// "z.B. der" must stay lowercase. `stop` indexes that punctuation in `before`.
const ABBREV_BEFORE = /([\p{L}.]+)[.!?]$/u;

function afterAbbreviation(before: string, stop: number, abbreviations: string[]): boolean {
  const m = ABBREV_BEFORE.exec(before.slice(0, stop + 1));
  if (!m) return false;
  // A lone initial ("A. Muster") is never a sentence end either.
  if (m[1].length === 1) return true;
  const word = abbreviationKey(m[1]);
  return abbreviations.some((a) => abbreviationKey(a) === word);
}

const BUILTIN_FROM = new Set(BUILTIN_REPLACEMENTS.map((e) => e.from));

// The word a word-end character just finished, for the user's own entries.
const OWN_WORD = /(?:^|[\s([{"'„“‚‘«])([^\s([{"'„“‚‘«]+?)[\s.,;:!?)\]}"'”“’»]$/du;

/**
 * The correction the just-typed character triggers, or null.
 * `before` is the block's text from its start up to and including that character;
 * `offset` is an index into it.
 */
// A web or mail address or a file path is typed as it must stand: a dash or symbol
// put into one would no longer lead anywhere.
const ADDRESS = /^[(<"'“‘]?(?:[a-z][\w+.-]*:\/\/|www\.|mailto:|[^\s@]+@[^\s@]+\.|[a-z]:\\)/i;
function inAddress(before: string, at: number): boolean {
  const start = Math.max(before.lastIndexOf(' ', at - 1), before.lastIndexOf('\t', at - 1), before.lastIndexOf('\n', at - 1)) + 1;
  return ADDRESS.test(before.slice(start));
}

export function autoCorrectFix(
  before: string, opts: AutoCorrectOptions, lang = 'en', entries: AutoCorrectEntry[] = [],
  lists: AutoCorrectLists = DEFAULT_AUTOCORRECT_LISTS, startsSentence = true,
): AutoFix | null {
  // The user's own entries, on the character that finishes the word. One that changes a
  // built-in entry fires where that one does, below.
  const word = opts.replacements && entries.length ? OWN_WORD.exec(before) : null;
  const own = word?.indices && entries.find((e) => e.from && e.from === word[1] && !BUILTIN_FROM.has(e.from));
  if (own && word?.indices) return { offset: word.indices[1]![0], length: own.from.length, text: own.to };
  for (const rule of RULES) {
    if (!opts[rule.option]) continue;
    if (rule.entry && lists.removed.includes(rule.entry)) continue;
    const m = rule.find.exec(before);
    if (!m?.indices) continue;
    const span = m.indices[rule.group];
    if (!span) continue;
    // A word on the exception list keeps its TWo INitials.
    if (rule.option === 'twoInitials' && lists.twoInitials.includes(m[1])) continue;
    let text = typeof rule.text === 'function' ? rule.text(m) : rule.text;
    if (rule.entry) text = entries.find((e) => e.from === rule.entry)?.to ?? text;
    if (text.startsWith('\0')) text = quotesFor(lang)[text.slice(1) as keyof ReturnType<typeof quotesFor>];
    if (rule.text === '\0closeOne' && APOSTROPHE_LANGS.test(lang) && isApostrophe(before.slice(0, span[0]), quotesFor(lang))) text = '’';
    if (rule.option === 'capitalize' && !startsSentence && span[0] === 0) continue;
    if (rule.option === 'capitalize' && afterAbbreviation(before, m.indices[0]![0], lists.abbreviations)) continue;
    if (!(typeof rule.text === 'string' && rule.text.startsWith('\0')) && inAddress(before, span[0])) continue;
    if (text === before.slice(span[0], span[1])) continue;
    return { offset: span[0], length: span[1] - span[0], text };
  }
  return null;
}

type LangAttrs = Record<string, unknown> | undefined;

// The language a typed quote follows, as LibreOffice takes the one at the caret: the last
// character before it picks the asian or western slot, each from the run or its character
// style, else the block or its paragraph style, else the document. With none before, the
// block's text decides, else its language.
export function quoteLang(before: string, after: string, run: LangAttrs, block: LangAttrs, doc: { main: string | null; west: string | null; asian: string | null }): string {
  const prev = before.slice(0, -1).trimEnd().slice(-1);
  const text = (prev || after).trim();
  const asian = text
    ? ASIAN_SCRIPT_RE.test(prev || text)
    : block?.lang ? isAsianTag(String(block.lang)) : block?.langAsian ? true : isAsianTag(doc.main ?? '');
  const tag = asian
    ? (run?.langAsian as string | null) || asianLang(run?.lang) || (block?.langAsian as string | null) || asianLang(block?.lang) || doc.asian
    : westLang(run?.lang) ?? westLang(block?.lang) ?? doc.west;
  return tag ?? 'en';
}

// The text of a paragraph the column flow cut at a page before the part the caret is in
// (`joinPrev`, columnsFlow.ts): one paragraph to the rules, so a word typed at the cut is
// no sentence start.
function joinedLead($from: ResolvedPos): string {
  let lead = '';
  let block = $from.parent;
  let pos = $from.before();
  const doc = $from.doc;
  while (block.attrs.joinPrev) {
    let $at = doc.resolve(pos);
    let prev = $at.nodeBefore;
    // The part's fragment begins with it: the part before ends the fragment above.
    if (!prev && $at.depth > 0) {
      $at = doc.resolve($at.before());
      prev = $at.nodeBefore?.lastChild ?? null;
      pos = $at.pos - 1;
    }
    if (!prev || prev.type !== block.type) break;
    lead = typedText(doc.resolve(pos - 1)) + lead;
    block = prev;
    pos -= prev.nodeSize;
  }
  return lead;
}

// The language of what is typed after `before` at `$from`.
function typedLang($from: ResolvedPos, before: string, stored?: readonly Mark[] | null): string {
  const main = tagForLanguage(spellController.getLanguage());
  const run = runLangs(stored ?? $from.marks());
  const after = $from.doc.textBetween($from.pos, $from.end(), undefined, ' ');
  return quoteLang(before, after, run, blockLangs($from.parent), { main, ...documentLangs(spellController.getLanguage(), loadDocumentLanguageOther()) });
}

// Whether the paragraph starts a sentence. German writes on small after the comma of a
// salutation, empty paragraphs between them or not.
function startsSentence($from: ResolvedPos, before: string, stored?: readonly Mark[] | null): boolean {
  if (!$from.depth) return true;
  const siblings = $from.node(-1);
  let i = $from.index(-1) - 1;
  while (i >= 0 && siblings.child(i).isTextblock && !siblings.child(i).content.size) i--;
  const prev = i >= 0 ? siblings.child(i) : null;
  return !prev?.isTextblock || !/,\s*$/.test(prev.textContent) || !/^de\b/i.test(typedLang($from, before, stored));
}

// The correction `typed` brings after `$from`, its offset counted from the block's start.
function fixFor($from: ResolvedPos, typed: string, stored?: readonly Mark[] | null): AutoFix | null {
  const lead = joinedLead($from);
  const before = lead + typedText($from) + typed;
  const lang = /["']/.test(typed) ? typedLang($from, before, stored) : 'en';
  const fix = autoCorrectFix(before, autoCorrect(), lang, autoCorrectEntries(), autoCorrectLists(), startsSentence($from, before, stored));
  // A fix in the part before the cut is not this keystroke's.
  return fix && fix.offset >= lead.length ? { ...fix, offset: fix.offset - lead.length } : null;
}

export const AutoCorrect = Extension.create({
  name: 'autoCorrect',

  addProseMirrorPlugins() {
    // Where a composition (each word of a phone's keyboard is one) wrote, until it is corrected.
    let composed: { from: number; to: number } | null = null;
    // Corrected once it has ended: changed under way, the keyboard writes its text a second time.
    const settle = (view: EditorView) => {
      if (!composed || view.composing || view.isDestroyed) return;
      const { tr } = view.state;
      let { from, to } = composed;
      composed = null;
      const fixAt = (pos: number, typed: string) => {
        const $pos = tr.doc.resolve(pos);
        const fix = $pos.parent.isTextblock ? fixFor($pos, typed) : null;
        if (!fix) return 0;
        const start = $pos.start() + fix.offset;
        tr.insertText(fix.text, start, start + fix.length);
        return fix.text.length - fix.length;
      };
      for (let pos = from; pos <= to; pos++) {
        const $pos = tr.doc.resolve(pos);
        const typed = pos < to ? tr.doc.textBetween(pos, Math.min(pos + 1, $pos.end())) : '';
        // An Enter that came while the word was still composed ends it too.
        const entered = pos > from && $pos.parent.isTextblock && pos === $pos.end() && tr.selection.from > pos;
        const by = typed || entered ? fixAt(pos, typed || '\n') : 0;
        pos += by;
        to += by;
      }
      if (tr.docChanged) view.dispatch(closeHistory(tr).scrollIntoView());
    };
    return [
      new Plugin({
        appendTransaction(trs) {
          for (const tr of trs) {
            if (composed) {
              const from = tr.mapping.map(composed.from, 1), to = tr.mapping.map(composed.to, -1);
              composed = from < to ? { from, to } : null;
            }
            if (tr.getMeta('composition') == null || tr.getMeta(ONE_STEP) || tr.getMeta(RECORDING)) continue;
            for (const { from, to } of changedRanges(tr)) composed = composed ? { from: Math.min(composed.from, from), to: Math.max(composed.to, to) } : { from, to };
          }
          return null;
        },
        props: {
          handleDOMEvents: {
            // After ProseMirror has read the composition's last change (a microtask).
            compositionend(view) { setTimeout(() => settle(view)); return false; },
          },
          // handleTextInput, not an input rule: the rules need the whole line before
          // the caret, and consuming the keystroke here keeps this last in the chain
          // (the list and rule-line input rules still fire first).
          handleTextInput(view, from, to, text) {
            // One typed character only: a paste is left alone, a composition corrected above.
            if (from !== to || text.length !== 1 || view.composing) return false;
            const $from = view.state.doc.resolve(from);
            if (!$from.parent.isTextblock) return false;
            const start = $from.start();
            const fix = fixFor($from, text, view.state.storedMarks);
            if (!fix) return false;
            // The typed character first, so `before` and the block's text agree; every
            // offset is then start + index, since an inline atom counts one either way.
            // The fix is a step of its own, so an undo takes back only the correction.
            view.dispatch(view.state.tr.insertText(text, from, to));
            const tr = view.state.tr.insertText(fix.text, start + fix.offset, start + fix.offset + fix.length);
            view.dispatch(closeHistory(tr).scrollIntoView());
            return true;
          },
        },
      }),
    ];
  },
});

// Whether an edit left the caret where it is: a key pressed at the end of a word that was
// there already (a file's, a cell only visited) finishes no typed word.
const typingKey = new PluginKey<number | null>('autoCorrectKeys');

type Pending = { from: number; to: number; end: number; was: string; text: string };

function pendingFix(state: EditorState): Pending | null {
  const { $from, empty } = state.selection;
  if (!empty || !$from.parent.isTextblock || typingKey.getState(state) !== $from.pos) return null;
  const lead = joinedLead($from);
  // The key stands for the character that ends the word, which only the rules waiting for
  // a finished word take: a quote or an arrow was corrected as it was typed.
  const before = `${lead}${typedText($from)}\n`;
  const fix = autoCorrectFix(before, autoCorrect(), 'en', autoCorrectEntries(), autoCorrectLists(), startsSentence($from, before));
  if (!fix || fix.offset < lead.length) return null;
  const from = $from.start() + fix.offset - lead.length;
  const to = from + fix.length;
  return { from, to, end: $from.pos, was: state.doc.textBetween(from, to), text: fix.text };
}

/**
 * The corrections of a word ended by Enter (Shift, Ctrl: a line, page or column break) or
 * Tab (a tab, the next cell), which arrive as keys and not as text. First of the key
 * handlers: it runs the others itself and corrects the word they left behind.
 */
export const AutoCorrectKeys = Extension.create({
  name: 'autoCorrectKeys',
  priority: 1200,

  addProseMirrorPlugins() {
    let pending: Pending | null = null;
    const plugin: Plugin<number | null> = new Plugin<number | null>({
      key: typingKey,
      state: {
        init: () => null,
        apply(tr, old) {
          const { empty, head } = tr.selection;
          if (!empty) return null;
          if (!tr.docChanged) return old === head ? old : null;
          let typed = false;
          tr.mapping.maps.forEach((map, i) => map.forEach((_a, _b, _c, end) => {
            typed ||= tr.mapping.slice(i + 1).map(end) === head;
          }));
          return typed || (old != null && tr.mapping.map(old) === head) ? head : null;
        },
      },
      // The word's place through whatever the key does.
      appendTransaction(trs) {
        if (!pending) return null;
        for (const { mapping } of trs) {
          pending.from = mapping.map(pending.from, 1);
          pending.to = mapping.map(pending.to, -1);
          pending.end = mapping.map(pending.end, -1);
        }
        return null;
      },
      props: {
        handleKeyDown(view, event) {
          if (event.altKey || (event.key !== 'Enter' && (event.key !== 'Tab' || event.shiftKey))) return false;
          if (view.composing || event.isComposing || event.keyCode === 229) return false;
          pending = pendingFix(view.state);
          if (!pending) return false;
          let handled = false;
          let fix: Pending | null;
          try {
            let behind = false;
            handled = !!view.someProp('handleKeyDown', (f) => {
              if (f === plugin.props.handleKeyDown) { behind = true; return false; }
              return behind && f(view, event);
            });
          } finally {
            fix = pending;
            pending = null;
          }
          const { state } = view;
          // Still at the word (a list item moved in, a completion taken, an edit refused).
          if (!handled || state.selection.head === fix.end) return handled;
          const next = state.doc.resolve(fix.end).nodeAfter;
          if (next?.isText && !/^\s/.test(next.text!)) return true;
          if (fix.from >= fix.to || state.doc.textBetween(fix.from, fix.to) !== fix.was) return true;
          // A step of its own after the key's, so an undo takes back only the correction;
          // the format waiting at the new caret stays.
          const marks = state.doc.resolve(fix.from).marksAcross(state.doc.resolve(fix.to)) ?? [];
          const tr = state.tr.replaceWith(fix.from, fix.to, state.schema.text(fix.text, marks));
          view.dispatch(closeHistory(tr.setStoredMarks(state.storedMarks)));
          return true;
        },
      },
    });
    return [plugin];
  },
});
