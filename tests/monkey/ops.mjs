// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What the monkey runs share: the seeded generator, the table of random ops a body edit
// draws from, running one on a page, and Save As with the read-back of the saved file.
import { readFile } from 'node:fs/promises';
import { MOD, settle } from '../browser.mjs';

export const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';

// fuzzDoc.ts's generator, so a seed replays.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const pick = (r, arr) => arr[Math.floor(r() * arr.length)];
export const int = (r, min, max) => min + Math.floor(r() * (max - min + 1));

export const WORDS = ['lorem ', 'Ipsum', ' dolor sit ', 'äöü ', '42', '. ', 'A', ' — ', 'x'];
export const KEYS = ['Enter', 'Enter', 'Backspace', 'Backspace', 'Delete', 'Tab', 'Shift+Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Shift+ArrowLeft', 'Shift+ArrowRight', 'Shift+ArrowDown', 'Home', 'End', `${MOD}+b`, `${MOD}+i`, `${MOD}+u`, `${MOD}+Shift+7`, `${MOD}+Shift+8`,
  `${MOD}+Enter`, `${MOD}+z`, `${MOD}+Shift+z`];
// Word's outline keys: Alt+Shift+arrows, Ctrl+Shift on a Mac (editor/shortcuts.ts).
const OUTLINE = process.platform === 'darwin' ? 'Control' : 'Alt';
// The keys added since: moving blocks, overwrite, change case, repeat, the hyphens, clearing
// runs, a comment at the caret, the table's own keys, object selection and the window's
// region, go-to and spelling keys (a space separates keys pressed in turn).
export const NEW_KEYS = [`${OUTLINE}+Shift+ArrowUp`, `${OUTLINE}+Shift+ArrowDown`, `${OUTLINE}+Shift+ArrowLeft`, `${OUTLINE}+Shift+ArrowRight`,
  'Insert', 'Shift+F3', 'F4', 'F4', `${MOD}+Shift+Minus`, `${MOD}+Alt+Minus`, 'Control+Space', `${MOD}+Alt+m Escape`,
  `${MOD}+a`, process.platform === 'darwin' ? 'Alt+Tab' : 'Control+Tab', `${MOD}+Shift+Enter`, 'Shift+F4', 'Shift+F4 ArrowRight', 'Shift+F4 Shift+ArrowDown',
  'F6 Escape', 'F7 Escape', `${process.platform === 'darwin' ? `${MOD}+Alt` : MOD}+g Escape`, `${MOD}+Equal`, `${MOD}+0`];
export const STYLES = ['Standard', 'Heading 1', 'Heading 2', 'Heading 3', 'Title', 'Quotations'];
export const WRAPS = ['inline', 'left', 'right', 'topBottom', 'through'];
// MONKEY_STORES raises the weight of sorting, AutoText and the clipboard's history.
const STORES = +(process.env.MONKEY_STORES ?? 1);
// Each entry: a weight and a draw of the op — a key, typed text, or an editor command.
export const OPS_TABLE = [
  [20, (r) => ({ type: pick(r, WORDS) + (r() < 0.3 ? pick(r, WORDS) : '') })],
  [17, (r) => ({ key: pick(r, KEYS) })],
  [9, (r) => ({ key: pick(r, NEW_KEYS) })],
  [10, (r, size) => ({ cmd: 'focus', args: [int(r, 1, Math.max(1, size - 2))] })],
  [6, (r, size) => { const a = int(r, 1, Math.max(1, size - 2)), b = int(r, 1, Math.max(1, size - 2)); return { cmd: 'setTextSelection', args: [{ from: Math.min(a, b), to: Math.max(a, b) }] }; }],
  [8, (r) => pick(r, [
    { cmd: 'toggleBold' }, { cmd: 'toggleItalic' }, { cmd: 'toggleUnderline' }, { cmd: 'toggleStrike' },
    { cmd: 'toggleSubscript' }, { cmd: 'toggleSuperscript' }, { cmd: 'setColor', args: ['#c00000'] },
    { cmd: 'setFontSize', args: ['14pt'] }, { cmd: 'setFontFamily', args: ['Liberation Sans'] }, { cmd: 'unsetAllMarks' },
  ])],
  [10, (r) => pick(r, [
    { cmd: 'setParagraphStyle', args: [pick(r, STYLES)] }, { cmd: 'setTextAlign', args: [pick(r, ['left', 'center', 'right', 'justify'])] },
    { cmd: 'indentMore' }, { cmd: 'indentLess' }, { cmd: 'setLineHeight', args: ['1.5'] }, { cmd: 'setSpaceBefore', args: [6] },
    { cmd: 'toggleBulletList' }, { cmd: 'toggleOrderedList' }, { cmd: 'sinkListItem', args: ['listItem'] }, { cmd: 'liftListItem', args: ['listItem'] },
    { cmd: 'insertPageBreak' }, { cmd: 'setColumns', args: [2] }, { cmd: 'setColumns', args: [1] }, { cmd: 'clearDirectFormatting' },
  ])],
  // Blocks: breaks, a blank page, hidden text, drop caps, numbering, checklists, picture
  // bullets, outline level, direction; the sentence a Ctrl+click selects.
  [8, (r) => pick(r, [
    { cmd: 'insertColumnBreak' }, { cmd: 'insertBlankPage' }, { section: pick(r, ['continuous', 'nextPage']) },
    { cmd: 'toggleHiddenText' }, { cmd: 'setDropCap', args: [pick(r, [{ lines: int(r, 2, 4), length: int(r, 1, 3) }, null])] },
    { fn: 'numberingValue', args: [int(r, 0, 12)] }, { cmd: 'toggleChecklist' }, { cmd: 'setBulletImage', args: [{ src: PNG, width: 9, height: 9 }] },
    { cmd: 'setOutlineLevel', args: [pick(r, [1, 3, null])] }, { cmd: 'setTextDirection', args: [pick(r, ['rtl', 'ltr', null])] },
    { fn: 'changeCase', args: [pick(r, ['upper', 'lower', 'title', 'cycle'])] }, { fn: 'repeat' }, { ctrlClick: r() },
  ])],
  // Tables: split, join (Backspace/Delete beside them), convert, header rows, rows cut, copied
  // and pasted as rows.
  [7, (r) => pick(r, [
    { cmd: 'splitTable' }, { cmd: 'tableToText', args: [pick(r, ['tab', 'semicolon'])] }, { cmd: 'textToTable', args: [pick(r, ['tab', 'paragraph']), int(r, 1, 3)] },
    { fn: 'repeatHeader' }, { rows: [r(), r(), r()], cut: r() < 0.5 }, { cmd: 'moveBlock', args: [pick(r, [-1, 1])] },
  ])],
  // Frames: select by keyboard, nudge, flip, turn, crop mode, a shared caption frame; comments:
  // single replies edited and deleted, bulk resolve and delete.
  [6, (r) => pick(r, [
    { fn: 'selectFrame', args: [pick(r, [1, -1])] }, { cmd: 'setImageAttrs', args: [pick(r, [{ flipH: true }, { flipV: true }, { rotation: 90 }, { rotation: 0 }])] },
    { cmd: 'toggleCropMode' }, { fn: 'caption' },
    { fn: 'comments', args: [pick(r, ['reply', 'editReply', 'removeReply', 'resolve', 'remove'])] },
  ])],
  [8, (r) => pick(r, [
    { cmd: 'insertTable', args: [{ rows: int(r, 2, 3), cols: int(r, 2, 3), withHeaderRow: r() < 0.5 }] },
    { cmd: 'addRowAfter' }, { cmd: 'addColumnAfter' }, { cmd: 'deleteRow' }, { cmd: 'deleteColumn' },
    { cmd: 'mergeCells' }, { cmd: 'splitCell' }, { cmd: 'deleteTable' }, { cmd: 'goToNextCell' },
  ])],
  [8, (r) => pick(r, [
    { cmd: 'insertNote', args: ['footnote'] }, { cmd: 'insertNote', args: ['endnote'] },
    { cmd: 'insertFormula', args: [{ latex: 'x^{2}+1', display: false }] }, { cmd: 'insertTextBox' },
    { cmd: 'setImage', args: [{ src: PNG, width: 80, height: 60 }] }, { cmd: 'setHardBreak' },
    { cmd: 'addComment', args: [{ author: 'Monkey', text: 'hm' }] }, { cmd: 'insertContent', args: ['—'] },
  ])],
  [8, (r) => pick(r, [
    { cmd: 'setImage', args: [{ src: PNG, width: int(r, 40, 220), height: int(r, 30, 160), wrap: pick(r, WRAPS) }] },
    { cmd: 'setImageWrap', args: [pick(r, WRAPS)] }, { cmd: 'insertTextBox' },
    { cmd: 'setTextBoxAttrs', args: [{ width: int(r, 60, 280), height: int(r, 40, 200) }] },
    { cmd: 'setTextBoxAttrs', args: [{ wrap: pick(r, WRAPS), wrapDist: pick(r, [0, 0.2]) }] },
    { cmd: 'setTextBoxAlign', args: [pick(r, ['left', 'center', 'right', null])] },
    { cmd: 'setColumns', args: [int(r, 2, 3)] }, { cmd: 'setColumnGap', args: [pick(r, [0.5, 1.5])] },
  ])],
  // Drawing objects: a chart inserted or edited, WordArt and its warp, frames grouped
  // (Shift+click's selection) and ungrouped.
  [4, (r) => pick(r, [
    { fn: 'chart', args: [pick(r, ['column', 'bar', 'line', 'area', 'pie']), false] }, { fn: 'chart', args: [pick(r, ['line', 'pie']), true] },
    { fn: 'wordArt', args: [int(r, 0, 7)] }, { cmd: 'setTextBoxAttrs', args: [{ textWarp: pick(r, ['textArchUp', 'textWave1', null]) }] },
    { fn: 'group' }, { cmd: 'ungroupFrames' },
  ])],
  [3, (r) => ({ cmd: pick(r, ['undo', 'redo']) })],
  // Document assembly: merge fields and their preview, user variables, conditional text, a
  // paragraph a condition hides, a cover page in, replaced and out.
  [4, (r) => pick(r, [
    { cmd: 'insertMergeField', args: [pick(r, ['Name', 'City'])] }, { cmd: 'insertVariableField', args: ['firma'] },
    // `rest` is never declared: a save declares it empty, and the field stays the editor's.
    { cmd: 'insertConditionalText', args: [{ condition: pick(r, ['firma == "ACME"', 'n > 2', 'rest == ""']), then: 'ja', else: 'nein' }] },
    { cmd: 'setHiddenParagraph', args: [pick(r, ['n > 2', 'rest > 2', null])] }, { fn: 'variables', args: [int(r, 0, 5)] },
    { fn: 'mergePreview', args: [int(r, -1, 2)] }, { fn: 'cover', args: [pick(r, ['classic', 'sidebar', 'minimal', null])] },
  ])],
  // Sorting blocks, a list or a table's rows: mostly somewhere it changes the order, else
  // from any text block on, whatever stands there.
  [4 * STORES, (r) => ({ fn: 'sort', args: [r(), r(), r() < 0.3 ? null : int(r, 1, 8), { descending: r() < 0.5, type: pick(r, ['auto', 'text', 'number']), header: r() < 0.2 }, r() < 0.25] })],
  // The reader's own stores: a selection kept as AutoText and put in elsewhere, copies pasted
  // from the clipboard's history, one or all of them.
  [4 * STORES, (r) => (r() < 0.4 ? { fn: 'autoTextSave', args: [r(), r()] } : { fn: 'autoTextInsert', args: [r(), r()] })],
  [4 * STORES, (r) => { const x = r(); return x < 0.4 ? { fn: 'clipCopy', args: [r(), r()] } : x < 0.75 ? { fn: 'clipPaste', args: [r(), r()] } : { fn: 'clipPasteAll', args: [r()] }; }],
];
// How often each of those ran and how often it did something, as `name: did/ran`.
const STORE_OPS = ['sort', 'autoTextSave', 'autoTextInsert', 'clipCopy', 'clipPaste', 'clipPasteAll'];
const ran = Object.fromEntries(STORE_OPS.map((k) => [k, [0, 0]]));
export const storeOpCounts = () => STORE_OPS.map((k) => `${k}: ${ran[k][0]}/${ran[k][1]}`).join(', ');
// One op, drawn by weight; the monkey run and the collaboration soak both draw here.
export const drawOp = (r, size) => {
  let x = r() * OPS_TABLE.reduce((n, [w]) => n + w, 0);
  for (const [w, draw] of OPS_TABLE) { if ((x -= w) < 0) return draw(r, size); }
  return { key: 'ArrowRight' };
};

/** The ops that act on `page`'s body editor, and its saved file read back. */
export function monkeyOn(page) {
  const ed = (fn, arg) => page.evaluate(fn, arg);
  const runCmd = async (op) => {
    const res = await runOp(op);
    const n = ran[op.fn];
    if (n) { n[1]++; if (res.ok) n[0]++; }
    return res;
  };
  const runOp = (op) => op.section ? sectionBreak(op.section) : op.ctrlClick != null ? ctrlClick(op.ctrlClick)
    : op.rows ? rowClip(op.rows, op.cut) : ed(async ({ cmd, fn, args, preset }) => {
    const editor = document.querySelector('.tiptap-host .tiptap').editor;
    // What the app runs outside a command: helpers taking the editor or its state.
    const FNS = {
      numberingValue: async (ed, v) => {
        const tr = (await import('/src/lib/editor/extensions/listStyle.ts')).setNumberingValue(ed.state, v);
        if (tr) ed.view.dispatch(tr);
        return !!tr;
      },
      changeCase: async (ed, mode) => (await import('/src/lib/editor/changeCase.ts')).applyCase(ed, mode),
      repeat: async (ed) => (await import('/src/lib/editor/repeat.ts')).repeatLast(ed),
      selectFrame: async (ed, dir) => (await import('/src/lib/editor/frameSelect.ts')).selectFrame(ed, dir),
      repeatHeader: async (ed) => (await import('/src/lib/components/tableCells.ts')).toggleRepeatHeader(ed.chain(), ed.state).run(),
      // Through the Variables dialog: the document's properties hold the variables a save
      // declares; setVariables alone only shows them.
      variables: async (ed, n) => {
        const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
        (await import('/src/lib/editor/extensions/userFields.ts')).openUserFieldDialog('variables');
        await frame(); await frame();
        const dlg = [...document.querySelectorAll('dialog[open]')].find((d) => d.querySelector('.add'));
        if (!dlg) return false;
        for (const b of dlg.querySelectorAll('.remove')) b.click();
        await frame();
        for (const [name, value] of [['firma', n % 2 ? 'ACME' : 'X & <Y>'], ['n', String(n)]]) {
          dlg.querySelector('.add').click();
          await frame();
          const [a, b] = [...dlg.querySelectorAll('.grid input')].slice(-2);
          a.value = name; a.dispatchEvent(new Event('input', { bubbles: true }));
          b.value = value; b.dispatchEvent(new Event('input', { bubbles: true }));
        }
        await frame();
        dlg.querySelector('.actions .primary').click();
        await frame();
        return true;
      },
      mergePreview: async (ed, at) => {
        const mm = await import('/src/lib/storage/mailMerge.svelte.ts');
        if (!mm.mailMerge.source) mm.setMergeSource({ name: 'src', fields: ['Name', 'City'], records: [{ Name: 'Ada', City: 'Köln\nOst' }, { Name: 'Zoë', City: '' }] }, ed);
        if (at < 0) mm.setMergePreview(!mm.mailMerge.preview, ed); else mm.goToRecord(at, ed);
        return true;
      },
      cover: async (ed, design) => {
        const c = await import('/src/lib/editor/coverPage.ts');
        return design ? c.insertCoverPage(ed, design) : c.removeCoverPage(ed);
      },
      chart: async (ed, kind, edit) => {
        const { applyChart } = await import('/src/lib/editor/chart.ts');
        const { sampleChart } = await import('/src/lib/utils/chartData.ts');
        let at = null;
        if (edit) ed.state.doc.descendants((n, pos) => { if (at == null && n.attrs?.chart) at = pos; });
        return applyChart(ed, { ...sampleChart({ category: 'C', series: 'S' }), kind, title: kind }, edit ? at : null);
      },
      wordArt: async (ed, i) => {
        const { pickWordArt, WORDART_STYLES } = await import('/src/lib/editor/wordArt.ts');
        return pickWordArt(ed, WORDART_STYLES[i], 'WordArt');
      },
      group: async (ed) => {
        const { FrameSelection } = await import('/src/lib/editor/frameSelection.ts');
        const at = [];
        ed.state.doc.descendants((n, pos) => { if (['image', 'textBox'].includes(n.type.name) && n.attrs.wrap === 'through' && !n.attrs.chart) at.push(pos); return n.type.name !== 'frameGroup'; });
        const sel = at.length > 1 && FrameSelection.of(ed.state.doc, at.slice(0, 3));
        if (!sel) return false;
        ed.view.dispatch(ed.state.tr.setSelection(sel));
        return ed.commands.groupFrames();
      },
      caption: (ed) => ed.commands.insertCaption({ category: 'figure', label: 'Figure', separator: ': ', text: 'cap', above: false }),
      comments: (ed, how) => {
        const ids = [];
        ed.state.doc.descendants((n) => { for (const m of n.marks) if (m.type.name === 'comment' && !ids.includes(m.attrs.id)) ids.push(m.attrs.id); });
        if (!ids.length) return false;
        const id = ids[0], c = ed.chain();
        if (how === 'reply') return c.replyToComment(id, { author: 'Monkey', text: 're' }).run();
        if (how === 'editReply') return c.editCommentReply(id, 0, 'edited').run();
        if (how === 'removeReply') return c.removeCommentReply(id, 0).run();
        if (how === 'resolve') return c.resolveComments(ids, true).run();
        return c.removeComments(ids.slice(0, 2)).run();
      },
      // Each of these answers whether it did something: a changed document, a stored item.
      sort: async (ed, kind, at, count, options, blind) => {
        const sort = (opts) => changes(ed, () => ed.chain().focus().sortParagraphs(opts).run());
        if (!blind) {
          // Where nothing changes under the options drawn (no numbers, all in order), by others.
          for (const opts of [options, { descending: options.descending }, { descending: !options.descending }]) {
            const place = sortPlace(ed, kind, at, count, opts);
            if (!place) continue;
            ed.commands.setTextSelection(place);
            return sort(opts);
          }
          return false;
        }
        const blocks = textBlocks(ed), i = Math.floor(at * blocks.length), to = blocks[Math.min(blocks.length - 1, i + (count ?? 0))];
        ed.commands.setTextSelection(count ? { from: blocks[i].start, to: to.end } : blocks[i].start);
        return sort(options);
      },
      autoTextSave: async (ed, a, b) => {
        const { autoTextFromSelection } = await import('/src/lib/editor/autoTextContent.ts');
        const lib = await import('/src/lib/storage/autoText.svelte.ts');
        await lib.autoTextLoaded();
        selectSpan(ed, a, b);
        const got = await autoTextFromSelection(ed);
        if (!got || got.missing) return false;
        return await lib.addAutoText([{ name: `m${lib.autoTextEntries().length}`, shortcut: '', category: '', content: got.content }]) === 'stored';
      },
      autoTextInsert: async (ed, i, at) => {
        const { insertAutoTextEntry } = await import('/src/lib/editor/autoTextContent.ts');
        const { autoTextEntries } = await import('/src/lib/storage/autoText.svelte.ts');
        if (!autoTextEntries().length) await FNS.autoTextSave(ed, at, i);
        const list = [...autoTextEntries()].sort((x, y) => x.name.localeCompare(y.name, 'en', { numeric: true }));
        if (!list.length) return false;
        caretAt(ed, at);
        return changes(ed, () => insertAutoTextEntry(ed, list[Math.floor(i * list.length)]));
      },
      clipCopy: async (ed, a, b) => {
        const { clipboardHistory } = await import('/src/lib/storage/clips.svelte.ts');
        const before = clipboardHistory()[0]?.id;
        selectSpan(ed, a, b);
        ed.view.dom.dispatchEvent(new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }));
        return clipboardHistory()[0]?.id !== before;
      },
      clipPaste: (ed, i, at) => pasteFrom(ed, at, (items) => [items[Math.floor(i * items.length)]]),
      clipPasteAll: (ed, at) => pasteFrom(ed, at, (items) => [...items].reverse()),
    };
    // A selection whose sort changes the document: the caret in a list, nested ones too, or in a
    // table's cell, or neighbours selected under one parent. Tried on a state beside the editor's.
    const sortPlace = (ed, kind, at, count, options) => {
      const { doc } = ed.state, kinds = { list: [], table: [], blocks: [] };
      doc.descendants((n, pos) => {
        if (n.isTextblock) return false;
        if (/List$/.test(n.type.name)) kinds.list.push([n, pos]);
        if (n.type.spec.tableRole === 'table') kinds.table.push([n, pos]);
        else if (!n.type.spec.tableRole || /cell/.test(n.type.spec.tableRole)) kinds.blocks.push([n, pos]);
        return true;
      });
      kinds.blocks.push([doc, -1]);
      const textsIn = (from, to) => textBlocks(ed).filter((b) => b.start > from && b.end < to);
      const Text = ed.state.selection.constructor.near(doc.resolve(textBlocks(ed)[0].start)).constructor;
      const sorts = (from, to) => {
        const state = ed.state.constructor.create({ doc, selection: Text.create(doc, from, to) }), { tr } = state;
        ed.extensionManager.commands.sortParagraphs(options)(new ed.commandManager.constructor({ editor: ed, state }).buildProps(tr, true));
        return !tr.doc.eq(doc) && { from, to };
      };
      const names = Object.keys(kinds), turn = (list, x) => { const i = Math.floor(x * list.length); return [...list.slice(i), ...list.slice(0, i)]; };
      for (const name of turn(names, kind)) for (const [n, pos] of turn(kinds[name], at)) {
        const texts = textsIn(pos, pos + n.nodeSize);
        if (n.childCount < 2 || !texts.length) continue;
        if (name !== 'blocks') { const caret = turn(texts, (at * 97) % 1)[0].start, hit = sorts(caret, caret); if (hit) return hit; continue; }
        const starts = [];
        n.forEach((child, offset) => starts.push([pos + 1 + offset, pos + 1 + offset + child.nodeSize]));
        for (const first of turn(starts.slice(0, -1).map((_s, i) => i), (at * 97) % 1).slice(0, 30)) {
          const last = Math.min(starts.length - 1, first + (count ?? 4)), held = textsIn(starts[first][0] - 1, starts[last][1] + 1);
          const hit = held.length > 1 && sorts(held[0].start, held[held.length - 1].end);
          if (hit) return hit;
        }
      }
      return null;
    };
    const textBlocks = (ed) => {
      const out = [];
      ed.state.doc.descendants((n, pos) => { if (n.isTextblock) out.push({ start: pos + 1, end: pos + 1 + n.content.size }); });
      return out;
    };
    const caretAt = (ed, at) => { const all = textBlocks(ed), b = all[Math.floor(at * all.length)]; ed.commands.setTextSelection(b.start + Math.floor(((at * all.length) % 1) * (b.end - b.start + 1))); };
    // From a place in one text block to one in it or the few after it.
    const selectSpan = (ed, a, b) => {
      caretAt(ed, a);
      const all = textBlocks(ed), from = ed.state.selection.from, last = all[Math.min(all.length - 1, Math.floor(a * all.length) + Math.floor(b * 5))];
      const to = last.start + Math.floor(((b * 5) % 1) * (last.end - last.start + 1));
      ed.commands.setTextSelection({ from: Math.min(from, to), to: Math.max(from, to) });
    };
    const changes = async (ed, run) => { const before = ed.state.doc; await run(); return !ed.state.doc.eq(before); };
    const pasteFrom = async (ed, at, choose) => {
      const { pasteClips } = await import('/src/lib/editor/clipboardHistory.svelte.ts');
      const { clipboardHistory } = await import('/src/lib/storage/clips.svelte.ts');
      if (!clipboardHistory().length) await FNS.clipCopy(ed, at, 0.5);
      if (!clipboardHistory().length) return false;
      caretAt(ed, at);
      return changes(ed, () => pasteClips(ed.view, choose(clipboardHistory())));
    };
    if (preset != null) args = [(await import('/src/lib/editor/extensions/textEffects.ts')).TEXT_EFFECT_PRESETS[preset]];
    // A caret only ever sits in a text block — the view puts it nowhere else — but
    // focus(pos) makes the selection wherever it is told, and Enter on one between two
    // list items throws out of prosemirror. Snap to the next text position instead.
    if (cmd === 'focus' && typeof args?.[0] === 'number') {
      const doc = editor.state.doc;
      let at = Math.max(0, Math.min(args[0], doc.content.size));
      for (let n = at; n <= doc.content.size; n++) if (doc.resolve(n).parent.isTextblock) { at = n; break; }
      args = [at];
    }
    try {
      if (fn) return { ok: await FNS[fn](editor, ...(args ?? [])) };
      return { ok: editor.commands[cmd](...(args ?? [])) };
    } catch (e) { return { threw: String(e?.stack ?? e) }; }
  }, op);
  // Layout ▸ Breaks ▸ a section break, as the app keeps its sections' header sets beside it.
  const sectionBreak = async (start) => {
    try {
      await page.locator('.ribbon-tab', { hasText: 'Layout' }).first().click({ timeout: 4000 });
      await page.locator('button[data-cmd="breaks"]').first().click({ timeout: 4000 });
      const entry = page.locator(`.breaks-menu button[data-cmd="sectionBreak-${start}"]`);
      if (await entry.isEnabled({ timeout: 2000 })) await entry.click({ timeout: 4000 });
      else await page.keyboard.press('Escape');
      return { ok: true };
    } catch (e) { await page.keyboard.press('Escape'); return { ok: false }; }
  };
  // Ctrl+click (Cmd on a Mac) at a fraction of the document, snapped to text: the sentence.
  const ctrlClick = async (f) => {
    const at = await ed((f) => {
      const { view } = document.querySelector('.tiptap-host .tiptap').editor, doc = view.state.doc;
      for (let n = Math.floor(f * doc.content.size); n <= doc.content.size; n++) {
        if (!doc.resolve(n).parent.inlineContent) continue;
        const el = view.domAtPos(n).node;
        (el.nodeType === 1 ? el : el.parentElement)?.scrollIntoView({ block: 'center' });
        const { left, top, bottom } = view.coordsAtPos(n);
        return { x: left + 1, y: (top + bottom) / 2 };
      }
      return null;
    }, f);
    if (at) await page.mouse.click(at.x, at.y, { modifiers: [MOD] });
    return { ok: !!at };
  };
  // A table's rows selected whole, copied or cut and pasted at another cell: cut takes the
  // rows out, a copy pastes as new rows (tableClipboard.ts).
  const rowClip = ([a, b, c], cut) => ed(async ([a, b, c, cut]) => {
    const editor = document.querySelector('.tiptap-host .tiptap').editor, { view } = editor;
    const { cells: pickCells } = await import('/tests/trackChangesCases.ts');
    const cells = [];
    view.state.doc.descendants((n, pos) => { if (n.type.spec.tableRole === 'cell') cells.push(pos); });
    if (cells.length < 2) return { ok: false };
    const i = Math.floor(a * cells.length), j = Math.min(cells.length - 1, i + Math.floor(b * 4));
    try {
      pickCells(i, j)(editor);
      const sel = view.state.selection;
      if (!sel.isRowSelection()) view.dispatch(view.state.tr.setSelection(sel.constructor.rowSelection(sel.$anchorCell, sel.$headCell)));
    } catch { return { ok: false }; }
    const clipboardData = new DataTransfer();
    view.dom.dispatchEvent(new ClipboardEvent(cut ? 'cut' : 'copy', { bubbles: true, cancelable: true, clipboardData }));
    // No hand pastes in the cut's own frame.
    await new Promise(requestAnimationFrame);
    const now = [];
    view.state.doc.descendants((n, pos) => { if (n.type.spec.tableRole === 'cell') now.push(pos); });
    if (!now.length) return { ok: true };
    editor.commands.setTextSelection(now[Math.floor(c * now.length)] + 2);
    view.dom.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    return { ok: true };
  }, [a, b, c, cut]);
  // An empty AutoText library and clipboard history, so that a seed replays.
  const emptyStores = () => ed(async () => {
    const lib = await import('/src/lib/storage/autoText.svelte.ts');
    await lib.autoTextLoaded();
    await lib.removeAutoText(lib.autoTextEntries().map((e) => e.id));
    (await import('/src/lib/storage/clips.svelte.ts')).clearClips();
  });
  // The schema's own check of the document after every op — a command may leave a node
  // with content its spec rejects, which nothing else reports.
  const docCheck = () => ed(() => {
    const { doc } = document.querySelector('.tiptap-host .tiptap').editor.state;
    try { doc.check(); } catch (e) { return String(e); }
    // Neighbouring text with the same marks is one node: every later edit there would join it.
    let split = null;
    doc.descendants((n) => { n.forEach((c, _o, i) => { if (i && c.isText && n.child(i - 1).sameMarkup(c)) split ??= `"${n.child(i - 1).text}" and "${c.text}"`; }); });
    return split && `one run in two text nodes: ${split}`;
  });

  const saveAs = async (ext, retry = true) => {
    try {
      // A layout still moving swallows the click on the tab as well as the one in the menu,
      // so both are retried; a shorter timeout leaves room for the second go. The retry
      // forces the tab: on a settled document the ribbon no longer moves, and Playwright's
      // own stability sampling is what misses on a busy main thread.
      await page.click('.ribbon-tab-file', { timeout: 15_000, force: !retry });
      // Without a save picker the app asks for the name first; its dialog offers the document's.
      const [dl] = await Promise.all([
        page.waitForEvent('download', { timeout: 30_000 }),
        page.locator('.ribbon-menu [data-cmd="saveAs"]').click()
          .then(() => page.locator(`dialog[open] [data-format="${ext}"]`).click({ timeout: 15_000 }).then(() => page.locator('dialog[open] [data-save]').click({ timeout: 15_000 }))),
      ]);
      await page.keyboard.press('Escape');
      return new Uint8Array(await readFile(await dl.path()));
    } catch (err) {
      // One more go once the document stopped moving; a second miss is a finding — and so
      // is a document that never stops, which is what the app would be doing wrong here.
      if (!retry) throw err;
      await page.keyboard.press('Escape');
      await settle(page, true).catch(() => {
        throw new Error(`the document never stopped moving before Save As (.${ext})`);
      });
      return saveAs(ext, false);
    }
  };
  // The file the app saved, read back by the app's importer against the editor's document
  // (its paragraphs joined across a column or page merged, as the export merges them).
  const roundTrip = (bytes, ext) => ed(async ({ b64, ext }) => {
    const [{ importOdt, setsStrut }, { importDocx }, { mergeJoinedParagraphsJson }, { normalize, firstDiff, smallestStrut, stripFontHoist, unhoist, stripBoxGrowth, odtEffectFallback }, hfStore, { effectiveListLevel, defaultLevelBullet }, { withRenderedBoxHeights }, { withFloatOffsets }, { NOTE_HANG_CM, ownNoteIndent }, { inMarkOrder }] = await Promise.all([
      import('/src/lib/import/odt.ts'), import('/src/lib/import/docx.ts'), import('/src/lib/export/odt.ts'), import('/tests/normalize.ts'),
      import('/src/lib/storage/headerFooter.ts'), import('/src/lib/styles/listStyles.ts'), import('/src/lib/editor/extensions/textBox.ts'),
      import('/src/lib/editor/extensions/image.ts'), import('/src/lib/utils/noteParagraph.ts'), import('/src/lib/utils/markRun.ts')]);
    const bin = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const res = ext === 'odt' ? importOdt(bin) : importDocx(bin);
    const editor = document.querySelector('.tiptap-host .tiptap').editor;
    // A .docx carries each box as tall as it renders (stripBoxGrowth); an .odt keeps its
    // minimum, the rendered height being only a drawing hint for LibreOffice.
    // Both carry a float standing below its paragraph's top with that distance, as a save does.
    const json = withFloatOffsets(editor.view, ext === 'docx' ? withRenderedBoxHeights(editor.view) : editor.getJSON());
    // What the importer suppresses as the style's own: a block attribute equal to what its
    // named style resolves to, and bold in a header cell.
    const { resolveStyle, screenFontName } = await import('/src/lib/styles/styleSheet.ts');
    const { dropCapChars, letters, normalizeDropCap } = await import('/src/lib/editor/extensions/dropCap.ts');
    const { variableText, conditionalResult } = await import('/src/lib/editor/extensions/userFields.ts');
    const pageRtl = (await import('/src/lib/storage/writingMode.ts')).loadPageRtl();
    const sheet = editor.extensionManager.extensions.find((e) => e.name === 'paragraphStyle')?.options.sheet();
    const plainText = (n) => n.text ?? (n.content ?? []).map(plainText).join('');
    const nameless = new Set();
    const lookless = (n) => {
      if ((n.type === 'paragraph' || n.type === 'heading') && nameless.has(plainText(n))) { n.attrs = n.type === 'heading' ? { level: n.attrs?.level } : {}; for (const c of n.content ?? []) delete c.marks; }
      (n.content ?? []).forEach(lookless);
      return n;
    };
    // A note in a named style without an indent goes out with the hang the editor draws it
    // in (drawnNoteHang).
    const hungNotes = (n) => {
      const para = n.type === 'note' && sheet && n.attrs?.styleName ? resolveStyle(sheet, n.attrs.styleName, 'paragraph').para ?? {} : null;
      if (para && !para.indent && !para.indentFirst) {
        if (!ownNoteIndent(n.attrs)) n.attrs = { ...n.attrs, indent: NOTE_HANG_CM, indentFirst: -NOTE_HANG_CM };
      }
      (n.content ?? []).forEach(hungNotes);
      return n;
    };
    // The editor spells an unset attribute as null, which a file leaves absent: the block's
    // own font fills it in (unhoist).
    const setOnly = (attrs) => Object.fromEntries(Object.entries(attrs).filter(([, v]) => v != null));
    const blockFont = new WeakMap();
    const styled = (n, header = false, framed = false, text = {}, nested = false, boxed = false) => {
      // getJSON hands out the nodes' and marks' own attrs, which blocks can share.
      if (n.attrs) n.attrs = { ...n.attrs };
      n.marks = n.marks?.map((m) => (m.attrs ? { ...m, attrs: { ...m.attrs } } : m));
      // A heading's level already names its style, so neither importer writes one out —
      // and the style it resolves to is the one whose values are suppressed.
      const style = n.attrs?.styleName ?? (n.type === 'heading' ? `Heading ${n.attrs?.level ?? 1}` : null);
      if (style && sheet) {
        const own = resolveStyle(sheet, style, 'paragraph');
        for (const [k, v] of Object.entries(n.attrs)) if (k !== 'styleName' && (own.para?.[k] === v
          || (v === false && (k === 'keepNext' || k === 'keepLines') && !own.para?.[k]))) delete n.attrs[k];
        text = own.text ?? {};
        // A block in a list or a cell loses the name to its effect (import/CLAUDE.md), which
        // both files compare without, by the block's text. A heading in its level's own style has none to lose.
        if (nested && (n.type === 'paragraph' || n.type === 'heading') && n.attrs?.styleName && n.attrs.styleName !== `Heading ${n.attrs.level}`) nameless.add(plainText(n));
      }
      if (header && n.type === 'text' && n.marks) n.marks = n.marks.filter((m) => m.type !== 'bold');
      // A formula alone in its block (beside no text, only breaks or white space) is a display
      // formula to both files; a note holds its inline content without a paragraph.
      const kids = ['paragraph', 'heading', 'note'].includes(n.type) ? n.content ?? [] : [];
      const lone = kids.filter((c) => c.type === 'formula');
      // One held inline keeps its small look there, which the ODT states.
      if (lone.length === 1 && kids.every((c) => c.type === 'formula' || c.type === 'hardBreak' || (c.type === 'text' && !c.text.trim()))) {
        const f = lone[0].attrs;
        lone[0].attrs = { ...f, display: true, displayStyle: ext === 'odt' && !f.display ? f.displayStyle ?? false : f.displayStyle };
      }
      // A box with no size of its own is saved at the size the exporter falls back to, and
      // Word's table grid always carries widths, so a merged cell reads back with them.
      if (n.type === 'textBox') n.attrs = { ...n.attrs, width: n.attrs?.width ?? 280, height: n.attrs?.height ?? 96 };
      if (n.attrs?.colwidth) delete n.attrs.colwidth;
      // Right is where a right-to-left block starts anyway, unless its style says otherwise.
      if (n.attrs?.dir === 'rtl' && n.attrs.textAlign === 'right' && !(style && sheet && resolveStyle(sheet, style, 'paragraph').para?.textAlign)) delete n.attrs.textAlign;
      // A block running the page's own way inherits it, which is what both files say.
      if (n.attrs?.dir && n.attrs.dir === (pageRtl ? 'rtl' : 'ltr')) n.attrs.dir = null;
      // Word's drop cap is a paragraph of the letters themselves: one over no leading text
      // (an empty block, a picture first) has nothing to go out as, and a text box takes none
      // (formatLosses.ts, boxDropCaps, which a save says).
      if (ext === 'docx' && n.attrs?.dropCap) {
        let lead = '';
        for (const c of n.content ?? []) { if (c.type !== 'text') break; lead += c.text; }
        if (boxed || !dropCapChars(lead, normalizeDropCap(n.attrs.dropCap) ?? {})) delete n.attrs.dropCap;
        // The file holds the letters drawn, never the length asked for: several up to a space
        // are the whole word (mergeDropCaps, import/docx.ts).
        else {
          const cap = dropCapChars(lead, normalizeDropCap(n.attrs.dropCap)), drawn = letters(lead.slice(0, cap)).length;
          n.attrs.dropCap = { ...n.attrs.dropCap, length: drawn > 1 && /^\s/.test(lead.slice(cap)) ? 0 : drawn };
        }
      }
      // A header cell reads back as a plain one; its row repeats only where the table says so.
      const headerCell = n.type === 'tableHeader';
      if (headerCell) n.type = 'tableCell';
      // A mark at its style's own size says so only beside a block size of another (ownMarkRun).
      if (n.attrs?.markRun && n.attrs.fontSize) n.attrs.markRun = n.attrs.markRun.map((m) =>
        (m.type === 'textStyle' && parseFloat(m.attrs?.fontSize) === (text.fontSizePt ?? 12) ? { ...m, attrs: { ...m.attrs, fontSize: null } } : m))
        .filter((m) => m.type !== 'textStyle' || Object.values(m.attrs ?? {}).some((v) => v != null));
      if (n.attrs?.styleName === style || n.attrs?.styleName === 'Standard') delete n.attrs.styleName;
      // Same for bold and italic: a heading is already both where its style says so, and
      // a mark repeating that is what the importers drop.
      const beyondStyle = (m) => !((m.type === 'bold' && text.bold) || (m.type === 'italic' && text.italic));
      if (n.type === 'text' && n.marks) n.marks = n.marks.filter(beyondStyle);
      if (n.attrs?.markRun) n.attrs.markRun = n.attrs.markRun.filter(beyondStyle);
      // A run repeating what its own style says is direct formatting both importers
      // suppress — they cannot tell it from a style that failed to resolve. A field's run too.
      // It is left unset, not absent: its block's own (unhoist) must not fill in for it.
      for (const m of n.marks ?? []) {
        if (m.type !== 'textStyle' || !m.attrs) continue;
        m.attrs = setOnly(m.attrs);
        // The bundled default font goes into both files as its metric twin (directFontName, odt.ts).
        if (m.attrs.fontFamily === 'Times New Roman') m.attrs.fontFamily = 'Liberation Serif';
        const hoist = blockFont.get(n), against = (k) => hoist?.[k] && hoist[k].replace('Times New Roman', 'Liberation Serif') !== m.attrs[k];
        if (!against('fontFamily') && m.attrs.fontFamily === (text.fontFamily ?? 'Liberation Serif')) m.attrs.fontFamily = null;
        if (!against('fontSize') && parseFloat(m.attrs.fontSize) === (text.fontSizePt ?? 12)) m.attrs.fontSize = null;
        // An upright or regular weight set over a style that is neither slanted nor bold; a
        // cell's table style can be either.
        if (m.attrs.shadow === false && !text.shadow && !text.textShadow) m.attrs.shadow = null;
        if (!framed && m.attrs.fontWeight === 'normal' && !text.bold) m.attrs.fontWeight = null;
        if (!framed && m.attrs.fontStyle === 'normal' && !text.italic) m.attrs.fontStyle = null;
        // A shadow or glow seen through entirely is none, which is how the DOCX import takes one.
        for (const k of ['textShadow', 'textGlow']) if (m.attrs[k]?.alpha === 0) m.attrs[k] = text[k] ? false : null;
        // An automatic style colour draws black, and both importers take an explicit black for it.
        if (String(m.attrs.color).toUpperCase() === (!text.color || text.color === 'auto' ? '#000000' : text.color).toUpperCase()) delete m.attrs.color;
      }
      // The importers keep a frame's distance to a tenth of a millimetre.
      if (n.type === 'image' || n.type === 'textBox') for (const k of ['wrapOffset', 'wrapOffsetY']) if (typeof n.attrs?.[k] === 'number') n.attrs[k] = Math.round(n.attrs[k] * 100) / 100;
      // Read back, a side float leads its paragraph, where an offset of 0 and none are one place.
      if ((n.type === 'image' || n.type === 'textBox') && /^(left|right)$/.test(n.attrs?.wrap ?? '') && n.attrs.wrapOffsetY === 0 && !n.attrs.wrapFromPage && !n.attrs.wrapFromBody) delete n.attrs.wrapOffsetY;
      // Word has no anchored drawing inside a text box, so a frame in one goes out inline.
      if (boxed && ext === 'docx' && (n.type === 'image' || n.type === 'textBox') && n.attrs) n.attrs = { ...n.attrs, wrap: null, inFront: null };
      // A block in a box or a cell carries no style name (import/CLAUDE.md), so its chain
      // is baked in and a heading there reads back bold instead of styled.
      if (framed && n.type === 'heading') for (const c of n.content ?? []) if (c.marks) c.marks = c.marks.filter((m) => m.type !== 'bold');
      // Where the style is regular, the look read back says so on each run.
      if (framed && n.type === 'heading') for (const c of n.content ?? []) for (const m of c.marks ?? []) if (m.type === 'textStyle') m.attrs = { ...m.attrs,
        ...(m.attrs?.fontWeight === 'normal' && !text.bold ? { fontWeight: null } : {}), ...(m.attrs?.fontStyle === 'normal' && !text.italic ? { fontStyle: null } : {}) };
      if (n.type === 'image' && n.attrs?.src?.startsWith('data:image/svg+xml;charset=utf-8,')) n.attrs.src = `data:image/svg+xml;base64,${btoa(unescape(n.attrs.src.split(',', 2)[1]))}`;
      // An atom holding the style's font against its block's says so (stripFontHoist).
      for (const c of n.content ?? []) if (c.type !== 'text') blockFont.set(c, n.attrs);
      const inFrame = framed || n.type === 'textBox' || n.type === 'tableCell';
      for (const c of n.content ?? []) styled(c, header || headerCell, inFrame, text, nested || inFrame || n.type === 'listItem', boxed || n.type === 'textBox');
      return n;
    };
    const { opensSectionJson, mapFirstBlockJson } = await import('/src/lib/utils/sectionOpener.ts');
    // The exporter folds a columns section's page-split chain back into one node, up to where
    // another section opens, and merges the paragraphs the flow split (replaceColumns, odt.ts); so must the held side.
    const foldColumns = (blocks) => {
      const out = [];
      for (const b of mergeJoinedParagraphsJson(blocks)) {
        const prev = out[out.length - 1];
        if (b.type !== 'columns') { out.push(b); continue; }
        if (prev?.type === 'columns' && !opensSectionJson(b) && JSON.stringify(prev.attrs) === JSON.stringify(b.attrs)) {
          prev.content = mergeJoinedParagraphsJson([...(prev.content ?? []), ...(b.content ?? [])]);
        } else out.push({ ...b, content: mergeJoinedParagraphsJson(b.content ?? []) });
      }
      return out;
    };
    // A list's type is only what its marker draws: where the document's own list style
    // governs the depth, that level's kind decides it (listStyles.ts) and neither file
    // carries a node type beside it. Both sides compare the drawn kind.
    // A numbering that is its depth's default is read back unset; the two draw the same.
    const { childCycle, orderedTypeAttrAt, ROOT_ORDERED_CYCLE } = await import('/src/lib/utils/orderedListTypes.ts');
    const effListKinds = (n, style = null, depth = 0, cycle = ROOT_ORDERED_CYCLE) => {
      const list = n.type === 'bulletList' || n.type === 'orderedList';
      const own = list && depth === 0 ? sheet?.list?.[n.attrs?.listStyleName] ?? null : style;
      if (list) {
        const eff = effectiveListLevel(n.attrs ?? {}, n.type === 'orderedList', own, depth + 1);
        n.type = eff.kind === 'number' ? 'orderedList' : 'bulletList';
        // The name is not always written: direct formatting on a marker makes the list keep
        // its resolved automatic clone instead (odt.ts), and a nested list's own name is only
        // the memory for a later lift out. corpus.test.ts holds the plain round trip.
        // Its marker then reads back as the direct char the style drew, so both sides carry
        // the drawn one — the same model the kind above compares by.
        // A list drawn with bullets counts nothing, so no file keeps its start.
        // A sub-list counts nothing on by its attr (listStarts): no file keeps it there.
        const count = eff.kind === 'bullet' ? { start: null, continueNumbering: null } : depth > 0 ? { continueNumbering: null } : {};
        n.attrs = { ...(n.attrs ?? {}), ...count, listStyleName: null, indent: eff.indent || null, hanging: eff.hanging,
          // A picture is the whole marker: the character it was set over draws nowhere and no file keeps it.
          bulletChar: eff.kind === 'bullet' && !n.attrs?.bulletImage ? eff.bulletChar ?? defaultLevelBullet(depth + 1) : null };
      }
      const key = n.attrs?.listStyleType;
      const inner = list ? childCycle(cycle, key, n.type === 'orderedList') : n.type === 'listItem' ? cycle : ROOT_ORDERED_CYCLE;
      if (n.type === 'orderedList' && key) n.attrs.listStyleType = orderedTypeAttrAt(key, cycle);
      for (const c of n.content ?? []) effListKinds(c, own, depth + (list ? 1 : 0), inner);
      return n;
    };
    // A label as drawn: first portion over the block's paragraph style (listMarker.ts).
    const { listMarkerFormat, charStyleProps } = await import('/src/lib/editor/extensions/listMarker.ts');
    // A variable or conditional text keeps the value it was inserted with; it draws, and a save
    // writes, the one its variables give. For the editor's side only: the file's text must match.
    const drawnFields = (n) => ({ ...n,
      ...(n.type === 'variableField' ? { attrs: { ...n.attrs, text: variableText(n.attrs) } } : {}),
      ...(n.type === 'conditionalText' ? { attrs: { ...n.attrs, text: conditionalResult(n.attrs) } } : {}),
      ...(n.content ? { content: n.content.map(drawnFields) } : {}) });
    // By what each field draws: a font's metric twin is the font, a stated normal or automatic what its absence is.
    const drawnMarker = (f) => f && { ...f, fontFamily: f.fontFamily && screenFontName(f.fontFamily),
      ...Object.fromEntries(['fontWeight', 'fontStyle', 'color'].map((k) => [k, f[k] === 'normal' || f[k] === 'auto' ? null : f[k]])) };
    const drawnMarkers = (n) => {
      if (n.type === 'bulletList' || n.type === 'orderedList') n.attrs = { ...(n.attrs ?? {}), markerFormat: sheet ? drawnMarker(listMarkerFormat(n, charStyleProps(sheet), null, sheet)) : n.attrs?.markerFormat ?? null };
      (n.content ?? []).forEach(drawnMarkers);
      return n;
    };
    // A heading of several run sizes reads back with their smallest as its strut, its
    // other runs and fields at the style's size (smallestRunStrut); the held one the same.
    const headingSize = (b) => (b.type !== 'heading' || !sheet ? null
      : b.attrs?.fontSize ?? `${resolveStyle(sheet, b.attrs?.styleName ?? `Heading ${b.attrs?.level ?? 1}`, 'paragraph').text?.fontSizePt ?? 12}pt`);
    const strutted = foldColumns(json.content ?? []).map((b) => (b.type === 'heading' ? smallestStrut(structuredClone(b), headingSize) : b));
    const drawn = drawnFields({ ...json, content: strutted });
    const held = effListKinds(styled(drawnMarkers(hungNotes(drawn))));
    // Word's list model is flat — an item's further blocks are unnumbered paragraphs at its
    // indent, and nesting is the numbering's — so the DOCX leg compares a list's content
    // flat, without its structure or the indent Word writes on a block it does not number.
    const flatLists = (n) => {
      if (!n.content) return n;
      const out = [];
      let inList = false;
      const bare = (b) => (b.attrs ? { ...b, attrs: { ...b.attrs, indent: null } } : b);
      for (const kid of n.content.map(flatLists)) {
        if (kid.type === 'bulletList' || kid.type === 'orderedList') {
          for (const item of kid.content ?? []) for (const b of item.content ?? []) out.push(bare(b));
          inList = true;
          continue;
        }
        // A block following the list carries the same indent: it is a continuation of the
        // item, which is the one shape Word has for a block it does not number.
        const cont = kid.type === 'paragraph' || kid.type === 'heading';
        out.push(inList && cont ? bare(kid) : kid);
        inList = inList && cont;
      }
      return { ...n, content: out };
    };
    // A DOCX cell or text box ends in a paragraph, so one follows a table that ends it.
    const cellTail = (n) => {
      const kids = n.content ?? [], last = kids[kids.length - 1];
      if (/^(tableCell|tableHeader|textBox)$/.test(n.type) && last?.type === 'paragraph' && !last.content?.length && kids[kids.length - 2]?.type === 'table') kids.pop();
      kids.forEach(cellTail);
      return n;
    };
    // A paragraph mark formatted just as the last text before it reads back as none of its own
    // (utils/markRun.ts ownMarkRun); one naming a font, or anything that text lacks, is compared.
    // At the block's own size it says nothing more, which is how a file's mark is read.
    const ownMarks = (n) => {
      const sizeless = (m) => {
        if (m.type !== 'textStyle' || !n.attrs.fontSize || parseFloat(m.attrs?.fontSize) !== parseFloat(n.attrs.fontSize)) return [m];
        const { fontSize: _size, ...rest } = m.attrs;
        return Object.values(rest).some((v) => v != null) ? [{ ...m, attrs: rest }] : [];
      };
      const run = n.attrs?.markRun?.flatMap(sizeless), last = run && (n.content ?? []).findLast((c) => c.type === 'text')?.marks;
      const set = (a) => Object.entries(a ?? {}).filter(([, v]) => v != null);
      const worn = (m) => (last ?? []).some((l) => l.type === m.type && set(m.attrs).every(([k, v]) =>
        !['fontSize', 'fontFamily', 'fontFamilyAsian'].includes(k) && JSON.stringify(l.attrs?.[k]) === JSON.stringify(v)));
      // An attribute at null says what its absence does.
      const said = (m) => (set(m.attrs).length ? { ...m, attrs: Object.fromEntries(set(m.attrs)) } : { type: m.type });
      if (run) n.attrs = { ...n.attrs, markRun: run.every(worn) ? null : run.map(said) };
      (n.content ?? []).forEach(ownMarks);
      return n;
    };
    // Text in its block's own size carries a mark or none, by the format and by how it was typed
    // (runDefaults, import/odt.ts): one look, compared with the block's font spelled out on
    // its runs (unhoist).
    // A caption's counter by the name a save gives it: a field without one takes the first
    // caption's name or label, which reads back spelled out where its own label differs.
    const { stampSeqNames, seqCategoryOf, odfSeqName, docxSeqName } = await import('/src/lib/editor/extensions/caption.ts');
    const counted = (doc) => {
      const walk = (n, saved) => {
        if (n.type === 'sequenceField') n.attrs = { ...n.attrs, name: (ext === 'docx' ? docxSeqName : odfSeqName)(seqCategoryOf(n.attrs.category), n.attrs.name || saved.attrs.seqName) };
        n.content?.forEach((c, i) => walk(c, saved.content[i]));
        return n;
      };
      return walk(structuredClone(doc), stampSeqNames(doc));
    };
    // A note's anchor holds no font (notes.ts) but draws in its block's, which a save gives a
    // block whose runs share one: the anchor's own change of size there is a known gap.
    const bareAnchors = (n) => {
      if (n.type === 'noteRef' && n.marks) {
        n.marks = n.marks.filter((m) => m.type !== 'textStyle');
        if (!n.marks.length) delete n.marks;
      }
      (n.content ?? []).forEach(bareAnchors);
      return n;
    };
    const flat = (n) => bareAnchors(stripFontHoist(normalize(lookless(ownMarks(unhoist(ext === 'docx' ? cellTail(stripBoxGrowth(flatLists(counted(n)))) : counted(n)))))));
    // The zones the app holds (its own storage is what it exports from) against the ones
    // the file gives back — a zone is no part of the document compared above.
    const { loadHfDoc, loadExtraHfSections, loadDifferentFirstPage, loadDifferentOddEven, hfIsEmpty, EMPTY_HF_SET } = hfStore;
    const heldSets = [{ ...EMPTY_HF_SET,
      header: loadHfDoc('header'), footer: loadHfDoc('footer'),
      headerFirst: loadHfDoc('header', 'first'), footerFirst: loadHfDoc('footer', 'first'),
      headerEven: loadHfDoc('header', 'even'), footerEven: loadHfDoc('footer', 'even'),
      differentFirstPage: loadDifferentFirstPage(), differentOddEven: loadDifferentOddEven() }, ...loadExtraHfSections()];
    // A held zone paragraph of several run sizes reads back as the importers read one
    // (smallestStrut): its unsized runs state the size they rendered at.
    const ownSize = (b) => (b.type === 'heading' ? null : b.attrs?.fontSize ?? `${resolveStyle(sheet, b.attrs?.styleName).text.fontSizePt ?? 12}pt`);
    // Text and fields all sized apart from the style give the read block its size, beside which the
    // paragraph mark's own (`markRun`), still the style's, is stated (ownMarkRun).
    const markSized = (n) => {
      const own = n.type === 'paragraph' && n.attrs?.markRun?.length && !n.attrs.fontSize ? ownSize(n) : null;
      const size = (marks) => marks?.find((m) => m.type === 'textStyle')?.attrs?.fontSize;
      const pts = own && n.content?.some((c) => c.type === 'text') ? n.content.filter(setsStrut).map((c) => parseFloat(size(c.marks) ?? own)) : [];
      if (pts.length && !size(n.attrs.markRun) && Math.abs(Math.min(...pts) - parseFloat(own)) > 0.05) {
        const ts = n.attrs.markRun.find((m) => m.type === 'textStyle');
        n.attrs = { ...n.attrs, markRun: inMarkOrder([...n.attrs.markRun.filter((m) => m !== ts), { type: 'textStyle', attrs: { ...ts?.attrs, fontSize: own } }]) };
      }
      (n.content ?? []).forEach(markSized);
      return n;
    };
    const zoneOfAs = (d, held) => (hfIsEmpty(d) ? null
      : stripFontHoist(normalize(hoisted(ownMarks(held ? smallestStrut(markSized(structuredClone(drawnFields(d))), ownSize) : structuredClone(d))))));
    // A size all of a block's text shares stands on the block (the ODT export, a zone edited
    // here), and a run without one renders it: spelled out on the runs, as in the body.
    const bareMarks = (n) => ({ ...n, ...(n.marks ? { marks: n.marks.map((m) => (m.attrs ? { ...m, attrs: setOnly(m.attrs) } : m)) } : {}),
      ...(n.content ? { content: n.content.map(bareMarks) } : {}) });
    const hoisted = (d) => unhoist(bareMarks(d));
    // Only the variants a set's flags put in play: the file carries them nowhere else.
    const zonesOf = (s, held = false) => {
      const zoneOf = (d) => zoneOfAs(d, held);
      // ODF says left pages differ on a zone alone: with every zone blank there is no flag to compare.
      const facing = !!s.differentOddEven && (ext === 'docx' || ['header', 'footer', 'headerEven', 'footerEven'].some((k) => !hfIsEmpty(s[k])));
      const out = { header: zoneOf(s.header), footer: zoneOf(s.footer),
        differentFirstPage: !!s.differentFirstPage, differentOddEven: facing };
      if (out.differentFirstPage) { out.headerFirst = zoneOf(s.headerFirst); out.footerFirst = zoneOf(s.footerFirst); }
      if (out.differentOddEven) { out.headerEven = zoneOf(s.headerEven); out.footerEven = zoneOf(s.footerEven); }
      return out;
    };
    // A section without a set of its own shows the running zones of the one before, no first
    // page of its own (sectionSetup.ts). DOCX writes it out as that copy, ODT where it breaks the page
    // and page starts keep their space above at sections alone; else ODT has no master for it and drops the marker.
    const { loadSpacingAtPageStart } = await import('/src/lib/storage/spacingModel.ts');
    const odtCopies = loadSpacingAtPageStart() === 'sections';
    // In DOCX every change of columns is a continuous section, so one that only opens there, with
    // no zones of its own and the setup of the section before, reads back as part of that one.
    const { sameColumns } = await import('/src/lib/utils/columnWidths.ts');
    const colsOf = (b) => (b?.type === 'columns' ? b.attrs : {});
    const ownSetup = ({ headerLinked: _h, footerLinked: _f, docxSect: _d, uid: _u, ...set }) => JSON.stringify(Object.entries(set).filter(([k, v]) => v != null && v !== false && !/^(header|footer)/.test(k)).sort());
    const goesOn = (i) => {
      const set = heldSets[i], stored = !!set, before = heldSets[i - 1];
      const blank = (kind) => heldSets.slice(0, i + 1).every((s) => ['', 'First', 'Even'].every((v) => hfIsEmpty(s[kind + v])));
      return ['header', 'footer'].every((kind) => blank(kind) || (stored && set[`${kind}Linked`]))
        && (!stored || (!set.differentFirstPage && ownSetup(set) === ownSetup({ ...before, differentFirstPage: false })));
    };
    let opened = 0;
    held.content = (held.content ?? []).map((b, i, all) => !opensSectionJson(b) ? b : mapFirstBlockJson(b, (c) => {
      opened++;
      if (ext === 'docx' && c.attrs?.breakBefore !== 'page' && !sameColumns(colsOf(all[i - 1]), colsOf(b)) && goesOn(opened)) {
        heldSets.splice(opened--, 1);
        return { ...c, attrs: { ...c.attrs, sectionBreak: null } };
      }
      if (opened < heldSets.length) return c;
      if (ext === 'docx' || (odtCopies && c.attrs?.breakBefore === 'page')) {
        const last = heldSets[heldSets.length - 1];
        heldSets.push({ ...last, differentFirstPage: false, pageNumberStart: null, startsOn: null });
        return c;
      }
      return { ...c, attrs: { ...c.attrs, sectionBreak: null } };
    }));
    // ODF keeps a parametrised shadow as the plain one and drops outline and glow (by design).
    // DOCX keeps a table with the next block as every paragraph in it kept, so a table of
    // only such paragraphs (headings by their style) reads back kept itself.
    const cellBlocks = (b) => (b.type === 'paragraph' || b.type === 'heading' ? [b] : b.type === 'table' ? [] : (b.content ?? []).flatMap(cellBlocks));
    const keptTables = (n) => {
      if (n.type === 'table') {
        const blocks = (n.content ?? []).flatMap((r) => r.content ?? []).flatMap((c) => c.content ?? []).flatMap(cellBlocks);
        // styled() has already dropped a keep its style states, so an unset one is the style's.
        const keeps = (b) => b.attrs?.keepNext ?? (b.type === 'heading'
          ? (sheet ? resolveStyle(sheet, b.attrs?.styleName ?? `Heading ${b.attrs?.level ?? 1}`, 'paragraph').para?.keepNext !== false : true)
          : !!(sheet && b.attrs?.styleName && resolveStyle(sheet, b.attrs.styleName, 'paragraph').para?.keepNext));
        if (blocks.length && blocks.every(keeps)) n.attrs = { ...n.attrs, keepNext: true };
      }
      (n.content ?? []).forEach(keptTables);
    };
    // DOCX has no paragraph a condition hides: the marker is a declared format loss (formatLosses.ts).
    const unhidden = (n) => { if (n.content) n.content = n.content.filter((c) => c.type !== 'hiddenParagraph').map(unhidden); return n; };
    if (ext === 'docx') keptTables(unhidden(held));
    const heldFlat = flat(ext === 'odt' ? odtEffectFallback(held) : held);
    const hfDiff = firstDiff(heldSets.map((s) => zonesOf(s, true)), (res.hfSections ?? []).map((s) => zonesOf(s)));
    return { diff: firstDiff(heldFlat, flat(effListKinds(styled(drawnMarkers(res.content))))), hfDiff, warnings: res.warnings,
      held: JSON.stringify(held), read: JSON.stringify(res.content),
      hfHeld: JSON.stringify(heldSets.map((s) => zonesOf(s, true))), hfRead: JSON.stringify((res.hfSections ?? []).map((s) => zonesOf(s))) };
  }, { b64: Buffer.from(bytes).toString('base64'), ext });
  return { runCmd, emptyStores, docCheck, saveAs, roundTrip };
}
