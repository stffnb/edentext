// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { Extension } from '@tiptap/core';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Plugin, PluginKey, type EditorState, type Transaction } from '@tiptap/pm/state';
import { Transform } from '@tiptap/pm/transform';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { asianLang, westLang } from '../../storage/documentLanguage';
import { DEFAULT_STYLE, headingOf, headingStyleName, resolveStyle, type ResolvedStyle, type StyleSheet } from '../../styles/styleSheet';
import { SHEET_CHANGED } from './listMarker';
import { shortcutKeymap } from '../shortcutKeymap';
import { inNote } from './notes';
import { UNFORMATTED_MARKS } from './trackChanges';
import { blockDecorations, type BlockDeco } from '../blockDecorations';
import { setEmptyMark } from '../emptyMark';
import { isUndoRedo } from '../undo';
import { keptNumLevel } from '../../styles/outlineNumbering';
import { keepEdgeSpacing } from '../edgeSpacing';
import { recordChanges } from '../../storage/trackChanges.svelte';

// The named paragraph style a block uses (LibreOffice's style:style / Word's w:pStyle).
// Rendered as data-style so the generated document stylesheet (styleCss) can target it;
// direct formatting (attrs/marks) still overrides it, as in Word/LibreOffice.

// Block attrs reset by clearDirectFormatting and kept by setParagraphStyle. Most are
// style-governed; the first-line and right indents never are, so they are always
// direct formatting.
const DIRECT_ATTRS = [
  'textAlign', 'lineHeight', 'spaceBefore', 'spaceAfter', 'fontSize', 'markRun',
  'indent', 'indentChars', 'indentRight', 'indentRightChars', 'indentFirst', 'indentFirstChars',
  'backgroundColor', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'borderPadding', 'borderJoin', 'contextualSpacing', 'dropCap', 'tabStops', 'docxParaRaw',
];

// A block in these renders by its level alone and carries no style name, so an outline
// level would change how it looks; notes and zones are no part of the outline.
const OUTLINE_FREE = new Set(['tableCell', 'tableHeader', 'listItem', 'note']);

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    paragraphStyle: {
      setParagraphStyle: (name: string) => ReturnType;
      clearDirectFormatting: () => ReturnType;
      clearCharacterFormatting: () => ReturnType;
      clearParagraphFormatting: () => ReturnType;
      applyNextStyle: (before: PMNode) => ReturnType;
      /** An outline level (1–10) for the selected blocks, null for body text; the style stays. */
      setOutlineLevel: (level: number | null) => ReturnType;
    };
  }
}

// Opens the paragraph dialog of whichever chrome is shown (the context menu's Paragraph…).
export const OPEN_PARAGRAPH_DIALOG_EVENT = 'odf-open-paragraph-dialog';

export const ParagraphStyle = Extension.create<{ types: string[]; sheet: () => StyleSheet }>({
  name: 'paragraphStyle',

  addOptions() {
    return { types: ['paragraph', 'heading'], sheet: () => ({ paragraph: {}, character: {}, table: {}, list: {} }) };
  },

  addGlobalAttributes() {
    const styleName = {
      default: null,
      parseHTML: (element: HTMLElement) => element.getAttribute('data-style') || null,
      renderHTML: (attributes: Record<string, unknown>) =>
        attributes.styleName ? { 'data-style': String(attributes.styleName) } : {},
    };
    return [
      { types: this.options.types.filter((t) => t !== 'heading'), attributes: { styleName } },
      // Enter at the end of a heading starts a body paragraph, as in both word
      // processors — carrying the name over would leave a paragraph that looks like a
      // heading and is none (no outline entry, no text:h on export).
      { types: ['heading'], attributes: { styleName: { ...styleName, keepOnSplit: false } } },
      { types: ['heading'], attributes: {
        // The numbering level it counts on where not its own: 0 = no number, uncounted; past
        // the chapters' ten one of a further list (OutlineNumbering).
        numLevel: {
          default: null,
          parseHTML: (el: HTMLElement) => {
            const n = el.getAttribute('data-num-level');
            return n && /^([0-9]|[1-9][0-9])$/.test(n) ? Number(n) : null;
          },
          renderHTML: (a: Record<string, unknown>) => (typeof a.numLevel === 'number' ? { 'data-num-level': String(a.numLevel) } : {}),
        },
      } },
    ];
  },

  addCommands() {
    return {
      // A heading style also switches the node type (its outline level); any other
      // style turns a heading back into a paragraph.
      // The name rides along with the type switch: setNode copies the block's own attrs,
      // and a later updateAttributes looks for the *new* type in the pre-chain state,
      // where the block still has the old one — leaving the previous name in place.
      setParagraphStyle: (name: string) => ({ editor, chain }) => {
        const made = headingOf(this.options.sheet(), name);
        const heading = !!made && !!editor.schema.nodes.heading;
        // A note is its own text block, so it takes the style itself: setNode would fit
        // the note into a paragraph and drop its text.
        if (inNote(editor.state)) return chain().focus().updateAttributes('note', { styleName: name }).run();
        return chain()
          .focus()
          .setNode(heading ? 'heading' : 'paragraph', heading ? { ...made, styleName: name } : { styleName: name })
          .run();
      },

      // After Enter at the end of `before`: the new block takes the style `before`'s names
      // as its next one (none: its own), as both word processors do; a heading style makes
      // it a heading. A split mid-block keeps the style and never gets here.
      applyNextStyle: (before: PMNode) => ({ tr, dispatch }) => {
        if (!this.options.types.includes(before.type.name)) return false;
        const own = blockStyleName(before);
        const styles = this.options.sheet().paragraph;
        const named = styles[own]?.next ?? own;
        const target = named === own || styles[named] ? named : DEFAULT_STYLE;
        const $pos = tr.selection.$from;
        const block = $pos.parent;
        if (!this.options.types.includes(block.type.name) || blockStyleName(block) === target) return false;
        const made = headingOf(this.options.sheet(), target);
        const type = tr.doc.type.schema.nodes[made ? 'heading' : 'paragraph'];
        if (!type || !$pos.node(-1).canReplaceWith($pos.index(-1), $pos.index(-1) + 1, type)) return false;
        const styleName = target === DEFAULT_STYLE && !made ? null : target;
        // A caption's indents, and its centring between two, only place it under its picture.
        const { indent, indentRight } = before.attrs;
        const placed = own === 'Caption' && (indent || indentRight)
          ? { indent: null, indentRight: null, ...(indent && indentRight && { textAlign: null }) } : null;
        if (dispatch) tr.setNodeMarkup($pos.before(), type, { ...block.attrs, ...placed, styleName, ...made });
        return true;
      },

      // A block with an outline level is a heading, whatever its style; it keeps the
      // style it shows (a heading without one shows its level's), and keep with next,
      // a heading's default, stays what it was.
      setOutlineLevel: (level: number | null) => ({ tr, dispatch, state }) => {
        const { heading, paragraph } = state.schema.nodes;
        if (!heading || !paragraph) return false;
        const { from, to } = state.selection;
        let changed = false;
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (node.type !== heading && node.type !== paragraph) return true;
          const $pos = state.doc.resolve(pos);
          for (let d = $pos.depth; d > 0; d--) if (OUTLINE_FREE.has($pos.node(d).type.name)) return false;
          const a = node.attrs;
          const was = node.type === heading ? Number(a.level) || 1 : null;
          if (was === level) return false;
          const named = a.styleName ?? (was != null ? headingStyleName(was) : DEFAULT_STYLE);
          const styleName = level == null && named === DEFAULT_STYLE ? null : named;
          const attrs = level == null
            ? { ...a, styleName, keepNext: a.keepNext === false ? null : true }
            : was == null ? { ...a, styleName, level, keepNext: a.keepNext === true ? null : false } : { ...a, styleName, level, numLevel: keptNumLevel(a, level - was, this.options.sheet().outline) };
          tr.setNodeMarkup(pos, level == null ? paragraph : heading, attrs);
          changed = true;
          return false;
        });
        if (changed && dispatch) dispatch(tr);
        return changed;
      },

      // Word/LibreOffice Ctrl+M: drop hard formatting, keep the style assignment.
      clearDirectFormatting: () => ({ chain }) => chain().clearCharacterFormatting().clearParagraphFormatting().run(),
      // Word's Ctrl+Space: the runs' own formatting goes. A selection clears its own text;
      // a bare cursor the whole block (LibreOffice), as marks need a range, and the caret
      // is restored afterwards. Links survive: they carry the URL.
      clearCharacterFormatting: () => ({ editor, state, chain }) => {
        const { from, to, empty, $from } = state.selection;
        const start = empty ? state.selection.$from.start() : from;
        const end = empty ? state.selection.$to.end() : to;
        const run = chain().focus().setTextSelection({ from: start, to: end });
        // Formatting only: a link, a bookmark, a comment and a tracked change are content,
        // not formatting, and neither word processor drops them here.
        for (const mark of Object.keys(editor.schema.marks)) {
          if (!UNFORMATTED_MARKS.has(mark)) run.unsetMark(mark);
        }
        if (start !== end) run.setTextSelection({ from, to });
        // A block without text is its paragraph mark, font attrs and all (emptyMark.ts).
        else run.command(({ tr }) => { if ($from.depth) setEmptyMark(tr, $from.before(), []); return true; });
        return run.run();
      },
      // Word's Ctrl+Q: the paragraphs' own formatting goes, their text keeps its own.
      clearParagraphFormatting: () => ({ chain }) => {
        const run = chain().focus();
        for (const type of this.options.types) run.resetAttributes(type, DIRECT_ATTRS);
        return run.run();
      },
    };
  },

  // "No space between paragraphs of the same style": the block's own setting, else its
  // style's, drops its space above under a like neighbour and below over one.
  addProseMirrorPlugins() {
    const types = new Set(this.options.types);
    const sheet = this.options.sheet;
    activeSheet = sheet;
    const key = new PluginKey<DecorationSet>('contextualSpacing');
    const spaced = new Set([...types, 'note']);
    return [shortcutKeymap(this.editor, { clearFormatting: (e) => e.commands.clearDirectFormatting() }), new Plugin<DecorationSet>({
      key,
      state: {
        init: (_, state) => contextualDecorations(state.doc, spaced, sheet()),
        apply: (tr, old) => (tr.docChanged || tr.getMeta(SHEET_CHANGED) ? contextualDecorations(tr.doc, spaced, sheet()) : old),
      },
      props: { decorations: (state) => key.getState(state) },
      appendTransaction: (trs, old, state) => leftLists(trs, old, state),
    }), flowPlugin(types, sheet)];
  },
});

// The sheet of the editor last set up, for code that meets a block without its editor:
// the tab layout, spell check and the page break commands ask it for the block's style.
let activeSheet: () => StyleSheet = () => ({ paragraph: {}, character: {}, table: {}, list: {} });
// A sheet is replaced, never changed, so each keeps its resolved styles: a selection over a
// long document asks for them once per run and ribbon button.
const resolved = new WeakMap<StyleSheet, Map<string, ResolvedStyle>>();
function styleIn(sheet: StyleSheet, name: string | null | undefined, family: 'paragraph' | 'character'): ResolvedStyle {
  let own = resolved.get(sheet);
  if (!own) resolved.set(sheet, own = new Map());
  const key = `${family}:${name ?? ''}`;
  let style = own.get(key);
  if (!style) own.set(key, style = resolveStyle(sheet, name, family));
  return style;
}
export function blockStyleOf(node: PMNode): ResolvedStyle {
  return styleIn(activeSheet(), blockStyleName(node), 'paragraph');
}
// The sheet the editors draw from.
export const currentSheet = (): StyleSheet => activeSheet();
// A character style's resolved text properties, from the same sheet.
export function charStyleText(name: string): ResolvedStyle['text'] {
  return styleIn(activeSheet(), name, 'character').text;
}

// The languages a run is in, per slot: its own, else its character style's (null: its block's).
export function runLangs(marks: readonly { type: { name: string }; attrs: Record<string, unknown> }[]): { lang: string | null; langAsian: string | null } {
  const own = marks.find((m) => m.type.name === 'textStyle')?.attrs;
  const cs = marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
  const char = typeof cs === 'string' && cs ? charStyleText(cs) : undefined;
  const asian = (a: { lang?: unknown; langAsian?: unknown } | undefined) => (typeof a?.langAsian === 'string' && a.langAsian) || asianLang(a?.lang);
  return { lang: westLang(own?.lang) ?? westLang(char?.lang), langAsian: asian(own) || asian(char) || null };
}

// The paragraph and character styles' languages as one string, so a check that reads them knows when
// the sheet changed them.
export function styleLangsKey(): string {
  const s = activeSheet();
  return [...Object.values(s.paragraph), ...Object.values(s.character)].map((st) => `${st.name}\0${st.text.lang ?? ''}\0${st.text.langAsian ?? ''}`).join('\n');
}

// The languages a block is in: its own where it names one, else its paragraph style's.
export function blockLangs(node: PMNode): Record<string, unknown> {
  if (node.attrs.lang || node.attrs.langAsian || !node.isTextblock) return node.attrs;
  const { lang, langAsian } = blockStyleOf(node).text;
  return { lang: lang ?? null, langAsian: langAsian ?? null };
}

// Whether a page break stands before the block: its own 'page'/'column', else its style's
// unless it says 'none'.
export function breaksBefore(node: PMNode): boolean {
  const own = node.attrs.breakBefore;
  if (own === 'page' || own === 'column') return true;
  return own !== 'none' && blockStyleOf(node).para.pageBreakBefore === true;
}

// What a block of the style takes from it beyond CSS: text flow (keep with next, keep
// together, widow control) and page break before reach pagination as the same data attrs a
// block's own setting renders, the tab stops the tab layout as `data-tab-stops`, the
// language spell check and hyphenation as `lang`; each lent to every block of the style
// that has none of its own.
type Flow = Record<string, string>;
const LENT: (keyof ResolvedStyle['para'])[] = ['keepNext', 'keepLines', 'widowControl', 'pageBreakBefore', 'tabStops'];
function styleFlow(sheet: StyleSheet, name: string, heading: boolean): Flow {
  const { para: p, text } = resolveStyle(sheet, name);
  const out: Flow = {};
  if (p.keepNext === !heading) out['data-keep-next'] = String(p.keepNext);
  if (p.keepLines === true) out['data-keep-lines'] = 'true';
  if (p.widowControl === false) out['data-widow-control'] = 'false';
  if (p.pageBreakBefore === true) out['data-page-break-before'] = 'page';
  if (typeof p.tabStops === 'string' && p.tabStops) out['data-tab-stops'] = p.tabStops;
  const lang = text.lang || text.langAsian;
  if (typeof lang === 'string' && /^[A-Za-z0-9-]{1,35}$/.test(lang)) out.lang = lang;
  return out;
}

function flowPlugin(types: Set<string>, sheet: () => StyleSheet): Plugin<DecorationSet> {
  const key = new PluginKey<DecorationSet>('styleFlow');
  let cache = new WeakMap<PMNode, BlockDeco[]>();
  const build = (doc: PMNode, fresh: boolean): DecorationSet => {
    const s = sheet();
    if (fresh) cache = new WeakMap();
    const byStyle = new Map<string, Flow>();
    const flowOf = (node: PMNode) => {
      const k = `${node.type.name === 'heading' ? 'h' : 'p'}:${blockStyleName(node)}`;
      let f = byStyle.get(k);
      if (!f) byStyle.set(k, (f = styleFlow(s, blockStyleName(node), node.type.name === 'heading')));
      return f;
    };
    const charLangs = Object.values(s.character).some((st) => st.text.lang || st.text.langAsian);
    if (!charLangs && !Object.values(s.paragraph).some((st) => LENT.some((k) => k in st.para) || st.text.lang || st.text.langAsian)) return DecorationSet.empty;
    const decos = blockDecorations(doc, cache, (block) => {
      const out: BlockDeco[] = [];
      const lend = (node: PMNode, from: number) => {
        const f = flowOf(node);
        const a = node.attrs;
        const attrs: Record<string, string> = {};
        if (f['data-keep-next'] && a.keepNext == null) attrs['data-keep-next'] = f['data-keep-next'];
        if (f['data-keep-lines'] && a.keepLines == null) attrs['data-keep-lines'] = 'true';
        if (f['data-widow-control'] && a.widowControl == null) attrs['data-widow-control'] = 'false';
        if (f['data-page-break-before'] && a.breakBefore == null && !a.joinPrev) attrs['data-page-break-before'] = 'page';
        if (f['data-tab-stops'] && !a.tabStops) attrs['data-tab-stops'] = f['data-tab-stops'];
        if (f.lang && !a.lang && !a.langAsian) attrs.lang = f.lang;
        if (Object.keys(attrs).length) out.push({ from, to: from + node.nodeSize, attrs });
        // A character style's language reaches its runs that name none of their own.
        if (charLangs) node.forEach((child, offset) => {
          const own = child.marks.find((m) => m.type.name === 'textStyle')?.attrs;
          if (!child.isText || own?.lang || own?.langAsian) return;
          const cs = child.marks.find((m) => m.type.name === 'charStyle')?.attrs.name;
          const text = typeof cs === 'string' && cs ? resolveStyle(s, cs, 'character').text : undefined;
          const tag = text?.lang || text?.langAsian;
          if (tag && /^[A-Za-z0-9-]{1,35}$/.test(tag)) out.push({ from: from + 1 + offset, to: from + 1 + offset + child.nodeSize, attrs: { lang: tag }, inline: true });
        });
      };
      // A note takes how its lines part at a page end; it opens no page and keeps with nothing.
      if (block.type.name === 'noteSection') block.forEach((note, offset) => {
        const f = flowOf(note), attrs: Record<string, string> = {};
        if (f['data-keep-lines'] && note.attrs.keepLines == null) attrs['data-keep-lines'] = 'true';
        if (f['data-widow-control'] && note.attrs.widowControl == null) attrs['data-widow-control'] = 'false';
        if (Object.keys(attrs).length) out.push({ from: offset + 1, to: offset + 1 + note.nodeSize, attrs });
      });
      else if (types.has(block.type.name)) lend(block, 0);
      else block.descendants((node, pos) => {
        if (!types.has(node.type.name)) return true;
        lend(node, pos + 1);
        return false;
      });
      return out;
    });
    return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
  };
  return new Plugin<DecorationSet>({
    key,
    state: {
      init: (_, state) => build(state.doc, true),
      apply: (tr, old) => (tr.getMeta(SHEET_CHANGED) ? build(tr.doc, true) : tr.docChanged ? build(tr.doc, false) : old),
    },
    props: { decorations: (state) => key.getState(state) },
  });
}

// How many items the outermost list around the list at `pos` holds, whatever their level.
function itemsAround(doc: PMNode, pos: number): number {
  const $pos = doc.resolve(pos);
  let d = $pos.depth, count = 0;
  while (d && /^listItem$|List$/.test($pos.node(d).type.name)) d--;
  (d < $pos.depth ? $pos.node(d + 1) : $pos.nodeAfter)?.descendants((n) => { if (n.type.name === 'listItem') count++; return !n.isTextblock; });
  return count;
}

// A list that lost its first or last item keeps the space it had there. One split in two, or
// losing items elsewhere, has both ends as they were; an item changing its level alone takes
// its space along.
function keepShortened(tr: Transaction, trs: readonly Transaction[], old: PMNode, was: PMNode, start: number): void {
  const at = trs.reduce((p, t) => ({ pos: t.mapping.map(p.pos, 1), gone: p.gone || t.mapping.mapResult(p.pos, 1).deletedAfter }), { pos: start, gone: false });
  const { pos } = at, now = pos <= tr.doc.content.size ? tr.doc.nodeAt(pos) : null;
  if (now?.type !== was.type || now.childCount >= was.childCount || recordChanges()) return;
  if (now.firstChild === was.firstChild && now.lastChild === was.lastChild) return;
  if (at.gone && !now.children.some((n) => was.children.includes(n))) return; // the next list
  const $pos = tr.doc.resolve(pos);
  if ($pos.parent.children.slice($pos.index() + 1).some((n) => n.lastChild === was.lastChild)) return;
  if (itemsAround(old, start) === itemsAround(tr.doc, pos)) return;
  keepEdgeSpacing(tr, was.children, pos + 1, now.childCount);
}

// An item taken out of its list is plain text: the list's rule would close the gaps between
// it and the text it joins.
function leftLists(trs: readonly Transaction[], old: EditorState, state: EditorState): Transaction | null {
  if (!trs.some((t) => t.docChanged) || trs.some((t) => isUndoRedo(t) || t.getMeta('y-sync$'))) return null;
  const tr = state.tr;
  old.doc.nodesBetween(old.selection.from, old.selection.to, (node, pos, parent) => {
    if (/List$/.test(node.type.name)) keepShortened(tr, trs, old.doc, node, pos);
    if (!node.isTextblock) return true;
    if (parent?.type.name !== 'listItem' || node.attrs.contextualSpacing !== true) return false;
    const at = trs.reduce((p, t) => t.mapping.map(p, 1), pos), $at = state.doc.resolve(at), now = $at.nodeAfter;
    if (now?.isTextblock && now.attrs.contextualSpacing === true && !now.attrs.styleName && $at.parent.type.name !== 'listItem') tr.setNodeAttribute(at, 'contextualSpacing', null);
    return false;
  });
  return tr.docChanged ? tr : null;
}

type Box = Record<string, unknown>;
const RULES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'];
const BOX_KEYS = [...RULES, 'backgroundColor', 'borderJoin', 'spaceBefore', 'spaceAfter'];
const drawn = (v: unknown) => !!v && v !== 'none' && v !== 'transparent';
// Whether a block's look would reach into its space above, were that padding: shading or a
// rule other than the one below (editor.css .pm-box-space).
const drawsBox = (box: object) => ['backgroundColor', 'borderTop', 'borderRight', 'borderLeft'].some((k) => drawn((box as Box)[k]));

function lastTextblock(node: PMNode): PMNode | null {
  let at: PMNode | null = node;
  while (at && !at.isTextblock) at = at.lastChild;
  return at;
}

// The text boxes of a paragraph, each with its place in it.
function framesIn(node: PMNode): [PMNode, number][] {
  const out: [PMNode, number][] = [];
  node.forEach((n, at) => { if (!n.isText && !n.isLeaf) out.push([n, at]); });
  return out;
}

// Siblings in one parent (the doc, a columns section, a cell or a frame), and the paragraphs
// of lists standing one after the other, whatever their level. Text beside a list is no
// neighbour: an item carries no style name, so the importers settle that side.
function contextualDecorations(doc: PMNode, types: Set<string>, sheet: StyleSheet): DecorationSet {
  const byStyle = new Map<string, boolean>();
  const styled = (name: string) => {
    let on = byStyle.get(name);
    if (on === undefined) byStyle.set(name, (on = resolveStyle(sheet, name).para.contextualSpacing === true));
    return on;
  };
  let any = Object.keys(sheet.paragraph).some((name) => styled(name) || drawsBox(resolveStyle(sheet, name).para));
  if (!any) doc.descendants((n) => {
    if (types.has(n.type.name) && (n.attrs.contextualSpacing === true || drawsBox(n.attrs))) any = true;
    return !any && (!n.isTextblock || framesIn(n).length > 0);
  });
  if (!any) return DecorationSet.empty;
  const decos: Decoration[] = [];
  const looks = new Map<string, Box>();
  const look = (node: PMNode, name: string): Box => {
    let style = looks.get(name);
    if (!style) looks.set(name, (style = resolveStyle(sheet, name).para as Box));
    return Object.fromEntries(BOX_KEYS.map((k) => [k, node.attrs[k] ?? style[k]]));
  };
  type Placed = { node: PMNode; style: string; pos: number };
  const on = ({ node, style }: Placed) => (node.attrs.contextualSpacing as boolean | null) ?? styled(style);
  const tighten = (above: Placed | null, own: Placed) => {
    if (above?.style !== own.style) return;
    for (const [at, side] of [[own, 'before'], [above, 'after']] as const) {
      if (on(at)) decos.push(Decoration.node(at.pos, at.pos + at.node.nodeSize, { class: `pm-ctx-${side}` }, { side }));
    }
  };
  const walkList = (list: PMNode, start: number, above: Placed | null): Placed | null => {
    list.forEach((item, at) => item.forEach((node, offset) => {
      const pos = start + at + 1 + offset;
      if (/List$/.test(node.type.name)) { above = walkList(node, pos + 1, above); return; }
      const own = types.has(node.type.name) ? { node, style: blockStyleName(node), pos } : null;
      if (own) tighten(above, own);
      above = own;
    }));
    return above;
  };
  const walk = (parent: PMNode, start: number) => {
    let prev: Placed | null = null;
    let listed: Placed | null = null; // the last paragraph of a list right above
    let below = 0; // the space the block above leaves, in pt
    parent.forEach((node, offset) => {
      const pos = start + offset;
      if (!types.has(node.type.name)) {
        prev = null;
        const last = /List$/.test(node.type.name) ? lastTextblock(node) : null;
        below = last ? Number(look(last, blockStyleName(last)).spaceAfter) || 0 : 0;
        if (/List$/.test(node.type.name)) { listed = walkList(node, pos + 1, listed); return; }
        listed = null;
        if (!node.isTextblock && !node.isLeaf) walk(node, pos + 1);
        return;
      }
      listed = null;
      const style = blockStyleName(node), own = { node, style, pos };
      tighten(prev, own);
      if (prev?.style === style && on(prev)) below = 0;
      const box = look(node, style);
      // Blocks of one ruled style in a row are one box, the space between inside it (styleSheet.ts).
      const joined = prev?.style === style && box.borderJoin !== false && look(prev.node, style).borderJoin !== false && RULES.some((k) => drawn(looks.get(style)![k]));
      for (const [frame, at] of framesIn(node)) walk(frame, pos + 1 + at + 1);
      if (Number(box.spaceBefore) > 0 && drawsBox(box) && !joined) {
        decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'pm-box-space', style: `--after-above: ${below}pt` }));
      }
      below = Number(box.spaceAfter) || 0;
      prev = own;
    });
  };
  walk(doc, 0);
  decos.sort((a, b) => a.from - b.from);
  return decos.length ? DecorationSet.create(doc, decos) : DecorationSet.empty;
}

/** The document with the space the rule drops written as 0, for a file that cannot state it. */
export function withDroppedSpace(doc: PMNode, sheet: StyleSheet): PMNode {
  const sides = contextualDecorations(doc, new Set(['paragraph', 'heading']), sheet).find(undefined, undefined, (spec) => !!spec.side);
  if (!sides.length) return doc;
  const tr = new Transform(doc);
  for (const d of sides) tr.setNodeAttribute(d.from, d.spec.side === 'before' ? 'spaceBefore' : 'spaceAfter', 0);
  return tr.doc;
}

// The style a block renders with: its own, else the heading level's, else Standard.
export function blockStyleName(node: { type: { name: string }; attrs?: Record<string, unknown> } | null): string {
  const own = node?.attrs?.styleName;
  if (typeof own === 'string' && own) return own;
  if (node?.type.name === 'heading') return headingStyleName(Number(node.attrs?.level) || 1);
  return 'Standard';
}
