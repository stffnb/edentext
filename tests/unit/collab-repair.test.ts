// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, afterEach } from 'vitest';
import { Editor } from '@tiptap/core';
import { DOMSerializer } from '@tiptap/pm/model';
import * as Y from 'yjs';
import { unzipSync } from 'fflate';
import { extensions } from '../../src/lib/editor/extensions';
import { applyRemote, attachYjsUndo, type YjsUndo } from '../../src/lib/editor/undoYjs';
import { StateStep, addPending, pushState, removePending, shareZoneValues } from '../../src/lib/editor/extensions/stateHistory';
import { commentRanges, comments } from '../../src/lib/editor/extensions/comment';

// Concurrent edits that need the plugins' repairs (a ragged table, two note sections,
// notes out of anchor order), relayed in a random order: every client ends with the same
// shared doc and document, the repairs in it once, all written by the repairer.

// jsdom has no ResizeObserver; the text box's view only fits its frame with one.
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

type Client = { ed: Editor; undo: YjsUndo; ydoc: Y.Doc; out: Uint8Array[] };
const live: Client[] = [];
afterEach(() => { for (const c of live.splice(0)) { c.undo.detach(); c.ed.destroy(); } });

const P = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
const cell = (text: string) => ({ type: 'tableCell', content: [P(text)] });
const START = {
  type: 'doc', content: [
    P('Alpha beta.'), P('Gamma delta.'),
    { type: 'table', content: [{ type: 'tableRow', content: [cell('a1'), cell('b1')] }, { type: 'tableRow', content: [cell('a2'), cell('b2')] }] },
    P('Epsilon.'),
    { type: 'bulletList', content: [{ type: 'listItem', content: [P('Zeta.')] }] },
  ],
};

function clients(n: number, start: object = START, join?: object): Client[] {
  const first = new Editor({ extensions, content: start });
  const out: Client[] = [];
  for (let i = 0; i < n; i++) {
    const ed = i ? new Editor({ extensions, content: join ?? first.getJSON() }) : first;
    const ydoc = new Y.Doc();
    ydoc.clientID = 100 + i;
    if (i) Y.applyUpdate(ydoc, Y.encodeStateAsUpdate(out[0].ydoc), 'relay');
    const undo = attachYjsUndo(ed, ydoc);
    undo.setRepairer(() => i === 0);
    const c: Client = { ed, undo, ydoc, out: [] };
    ydoc.on('update', (u: Uint8Array, origin: unknown) => { if (origin !== 'relay') c.out.push(u); });
    out.push(c);
    live.push(c);
  }
  return out;
}

const posOf = (ed: Editor, text: string, after = 0) => {
  let pos = -1;
  ed.state.doc.descendants((n, p) => {
    if (pos < 0 && n.isText && n.text!.includes(text)) pos = p + n.text!.indexOf(text) + after;
    return pos < 0;
  });
  return pos;
};

// Each client's updates reach each other client in its own order, in random bites, until
// nothing more is sent; microtasks run between bites, as the repairer writes in one.
async function relay(cs: Client[], rnd: () => number) {
  const inbox = cs.map(() => [] as Uint8Array[]);
  for (let round = 0; round < 200; round++) {
    await Promise.resolve();
    cs.forEach((c, i) => { for (const u of c.out.splice(0)) cs.forEach((_d, j) => { if (j !== i) inbox[j].push(u); }); });
    const waiting = inbox.map((q, j) => (q.length ? j : -1)).filter((j) => j >= 0);
    if (!waiting.length) return;
    const j = waiting[Math.floor(rnd() * waiting.length)];
    for (const u of inbox[j].splice(0, 1 + Math.floor(rnd() * inbox[j].length))) applyRemote(cs[j].ydoc, u, 'relay');
  }
  throw new Error('the clients kept sending');
}

function shape(ed: Editor) {
  const rows: number[] = [];
  let sections = 0, notes = 0, refs = 0;
  ed.state.doc.descendants((n) => {
    if (n.type.name === 'tableRow') rows.push(n.childCount);
    if (n.type.name === 'noteSection') sections++;
    if (n.type.name === 'note') notes++;
    if (n.type.name === 'noteRef') refs++;
    return true;
  });
  return { rows, sections, notes, refs };
}

// What a row draws from its cells (tableRow.ts) follows a change of theirs here, undone and at the other person's.
describe('the look a table row takes from its cells', () => {
  const look = (dom: Element) => (dom as HTMLElement).style.cssText;
  const drawn = (ed: Editor) => Array.from(ed.view.dom.querySelectorAll('tr'), look);
  const due = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.descendants((n) => { if (n.type.name === 'tableRow') out.push(look(DOMSerializer.fromSchema(ed.schema).serializeNode(n) as Element)); });
    return out;
  };
  for (const [name, value] of [['borderTop', '6pt solid #000000'], ['cellPadding', '0.5 0.2 0.5 0.2']]) {
    it(name, async () => {
      const row = { type: 'tableRow', attrs: { rowHeight: 40 }, content: [cell('a1'), cell('b1')] };
      const cs = clients(2, { type: 'doc', content: [P('Alpha'), { type: 'table', content: [row] }, P('Omega')] });
      const plain = drawn(cs[0].ed);
      cs[0].ed.chain().setTextSelection(posOf(cs[0].ed, 'a1')).setCellAttribute(name, value).run();
      await relay(cs, () => 0.5);
      for (const { ed } of cs) expect(drawn(ed)).toEqual(due(ed));
      expect(drawn(cs[1].ed)).not.toEqual(plain);
      cs[0].undo.undoManager.undo();
      await relay(cs, () => 0.5);
      for (const { ed } of cs) expect(drawn(ed)).toEqual(plain);
    });
  }
});

// Every anchor behind a new note is renumbered with it; each keeps its block and its text.
describe('notes put into a shared doc by both, then undone', () => {
  const noted = (tag: string) => ({ type: 'doc', content: [
    ...[0, 1].map((n) => ({ type: 'paragraph', content: [{ type: 'text', text: `${tag}${n} ` }, { type: 'noteRef', attrs: { id: `x${n}`, kind: 'footnote', text: `${n + 1}` } }, { type: 'text', text: ' end' }] })),
    { type: 'noteSection', content: [0, 1].map((n) => ({ type: 'note', attrs: { id: `x${n}`, kind: 'footnote', text: `${n + 1}` }, content: [{ type: 'text', text: `${tag} note${n}` }] })) },
  ] });
  const copyOf = (blocks?: number) => {
    const src = new Editor({ extensions, content: noted('A') });
    const { doc } = src.state;
    const html = src.view.serializeForClipboard(doc.slice(0, blocks ? doc.child(0).nodeSize : doc.content.size)).dom.innerHTML;
    src.destroy();
    return html;
  };
  const paste = (html: string) => (ed: Editor) => { ed.commands.setTextSelection(1); ed.view.pasteHTML(html, new Event('paste') as ClipboardEvent); };
  const cases: [string, (ed: Editor) => void][] = [
    ['a new footnote', (ed) => { ed.chain().setTextSelection(2).insertNote('footnote').run(); }],
    ['a pasted paragraph with its note', paste(copyOf(1))],
    ['a pasted document with its notes', paste(copyOf())],
  ];
  for (const [name, edit] of cases) {
    it(`each takes back its own alone: ${name}`, async () => {
      const cs = clients(2, noted('B'));
      const [a, b] = cs;
      const start = a.ed.getJSON();
      edit(a.ed);
      await relay(cs, () => 0.5);
      const one = a.ed.getJSON();
      edit(b.ed);
      await relay(cs, () => 0.5);
      expect(b.ed.getJSON()).not.toEqual(one);
      b.undo.undoManager.undo();
      await relay(cs, () => 0.5);
      for (const c of cs) expect(c.ed.getJSON()).toEqual(one);
      a.undo.undoManager.undo();
      await relay(cs, () => 0.5);
      for (const c of cs) expect(c.ed.getJSON()).toEqual(start);
    });
  }

  const dropNote = (id: string) => (ed: Editor) => {
    ed.state.doc.descendants((n, pos) => { if (n.type.name === 'noteRef' && n.attrs.id === id) ed.commands.deleteRange({ from: pos, to: pos + 1 }); });
  };
  const addNote = (text: string) => (ed: Editor) => { ed.chain().setTextSelection(2).insertNote('footnote').run(); ed.commands.insertContent(text); };
  const notesOf = (ed: Editor) => {
    const out: string[] = [];
    ed.state.doc.descendants((n) => { if (n.type.name === 'note') out.push(n.textContent); });
    return out;
  };

  it('text typed in a note stays while another client deletes the one before it', async () => {
    const cs = clients(2, noted('B'));
    dropNote('x0')(cs[0].ed);
    cs[1].ed.view.dispatch(cs[1].ed.state.tr.insertText('typed ', posOf(cs[1].ed, 'B note1')));
    await relay(cs, () => 0.5);
    for (const c of cs) expect(notesOf(c.ed)).toEqual(['typed B note1']);
  });

  const dropAll = (ed: Editor) => { dropNote('x1')(ed); dropNote('x0')(ed); };
  for (const kind of ['footnote', 'endnote']) {
    const start = JSON.parse(JSON.stringify(noted('B')).replaceAll('footnote', kind));
    it(`${kind}s all deleted by one while another adds one: the new text stays, and undo brings the others back`, async () => {
      const cs = clients(2, start);
      const [a, b] = cs;
      a.ed.chain().setTextSelection(2).insertNote(kind as 'footnote').run();
      a.ed.commands.insertContent('Anna');
      dropAll(b.ed);
      await relay(cs, () => 0.5);
      for (const c of cs) expect(notesOf(c.ed)).toEqual(['Anna']);
      while (a.undo.undoManager.undoStack.length) a.undo.undoManager.undo();
      await relay(cs, () => 0.5);
      for (const c of cs) expect(notesOf(c.ed)).toEqual([]);
      while (a.undo.undoManager.redoStack.length) a.undo.undoManager.redo();
      await relay(cs, () => 0.5);
      while (b.undo.undoManager.undoStack.length) b.undo.undoManager.undo();
      await relay(cs, () => 0.5);
      for (const c of cs) expect(notesOf(c.ed)).toEqual(['Anna', 'B note0', 'B note1']);
      expect(a.ed.getJSON()).toEqual(b.ed.getJSON());
    });

    it(`${kind}s deleted by two who both undo it: anchor and text are back once`, async () => {
      const cs = clients(3, start);
      const [, b, c] = cs;
      dropNote('x0')(b.ed);
      dropNote('x0')(c.ed);
      await relay(cs, () => 0.5);
      for (const x of [b, c]) { x.undo.undoManager.undo(); await relay(cs, () => 0.5); }
      for (const x of cs) expect([notesOf(x.ed), JSON.stringify(x.ed.getJSON()).split('"noteRef"').length - 1]).toEqual([['B note0', 'B note1'], 2]);
    });
  }

  // The two deletions leave the shared note section empty; the third client's note is on its way.
  it('a note added while two others delete all the rest arrives with its text', async () => {
    const cs = clients(3, noted('B'));
    const [a, b, c] = cs;
    addNote('Cleo')(c.ed);
    const late = c.out.splice(0);
    dropNote('x0')(a.ed);
    dropNote('x1')(b.ed);
    await relay(cs, () => 0.5);
    expect([notesOf(a.ed), notesOf(b.ed)]).toEqual([[], []]);
    expect(a.ed.state.doc.lastChild!.type.name).toBe('paragraph');
    a.ed.view.dispatch(a.ed.state.tr.insertText('!', posOf(a.ed, 'B0')));
    await relay(cs, () => 0.5);
    // One who joins now is not stopped by the empty section, and gets the note as well.
    const joiner = new Y.Doc(), ed = new Editor({ extensions });
    Y.applyUpdate(joiner, Y.encodeStateAsUpdate(a.ydoc), 'relay');
    cs.push({ ed, undo: attachYjsUndo(ed, joiner), ydoc: joiner, out: [] });
    live.push(cs[3]);
    cs[3].undo.setRepairer(() => false);
    expect(ed.getJSON()).toEqual(a.ed.getJSON());
    for (const x of [a, b, cs[3]]) for (const u of late) applyRemote(x.ydoc, u, 'relay');
    await relay(cs, () => 0.5);
    for (const x of cs) expect(notesOf(x.ed)).toEqual(['Cleo']);
    dropNote(String(c.ed.state.doc.lastChild!.firstChild!.attrs.id))(c.ed);
    await relay(cs, () => 0.5);
    addNote('Anna')(b.ed);
    await relay(cs, () => 0.5);
    for (const x of cs) {
      expect(notesOf(x.ed)).toEqual(['Anna']);
      expect(x.ed.getJSON()).toEqual(a.ed.getJSON());
      x.ed.state.doc.check();
    }
  });
});

describe('repairs after concurrent edits in a shared doc', () => {
  for (let seed = 1; seed <= 6; seed++) {
    it(`converge without doubles, written by the repairer alone (order ${seed})`, async () => {
      let s = seed * 7919;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const cs = clients(3);
      const [a, b, c] = cs;
      // A adds a column and the first footnote; B a row and a first footnote before A's;
      // C types into a cell and into the text.
      a.ed.commands.setTextSelection(posOf(a.ed, 'b1', 1));
      a.ed.commands.addColumnAfter();
      a.ed.commands.setTextSelection(posOf(a.ed, 'Gamma delta.', 12));
      a.ed.commands.insertNote('footnote');
      b.ed.commands.setTextSelection(posOf(b.ed, 'a2', 1));
      b.ed.commands.addRowAfter();
      b.ed.commands.setTextSelection(posOf(b.ed, 'Alpha beta.', 11));
      b.ed.commands.insertNote('footnote');
      c.ed.commands.insertContentAt(posOf(c.ed, 'a1', 2), 'Z');
      c.ed.commands.insertContentAt(posOf(c.ed, 'Epsilon', 7), ' and more');

      const before = cs.map((x) => Y.encodeStateVector(x.ydoc));
      await relay(cs, rnd);

      const frag = a.ydoc.getXmlFragment('body').toString();
      for (const x of cs) {
        expect(x.ydoc.getXmlFragment('body').toString()).toBe(frag);
        expect(JSON.stringify(x.ed.getJSON())).toBe(JSON.stringify(a.ed.getJSON()));
        expect(() => x.ed.state.doc.check()).not.toThrow();
      }
      const got = shape(a.ed);
      expect(new Set(got.rows)).toEqual(new Set([3]));
      expect(got.rows.length).toBe(3);
      expect(got).toMatchObject({ sections: 1, notes: 2, refs: 2 });
      expect(a.ed.state.doc.textContent).toContain('a1Z');
      expect(a.ed.state.doc.textContent).toContain('Epsilon and more');
      // B and C wrote their own edits and nothing after: the repairs are A's.
      cs.slice(1).forEach((x, i) => {
        const was = Y.decodeStateVector(before[i + 1]).get(x.ydoc.clientID);
        expect(Y.getState(x.ydoc.store, x.ydoc.clientID)).toBe(was);
      });
    });
  }
});

// Concurrent deletions that leave a container empty where none fits: the repairer fills it
// with a minimal child, nobody pauses, and what a third client adds to it meanwhile stays.
const itemOf = (ed: Editor, text: string) => {
  const $p = ed.state.doc.resolve(posOf(ed, text, 1));
  return { from: $p.before($p.depth - 1), to: $p.after($p.depth - 1) };
};
const twoItems = (ed: Editor) => { ed.commands.setTextSelection(posOf(ed, 'Zeta.', 5)); ed.commands.splitListItem('listItem'); ed.commands.insertContent('Eta.'); };
const takeFirst = (ed: Editor) => { ed.commands.deleteRange(itemOf(ed, 'Zeta.')); };
const liftSecond = (ed: Editor) => { ed.commands.setTextSelection(posOf(ed, 'Eta.', 1)); ed.commands.liftListItem('listItem'); };
const deleteRowAt = (text: string) => (ed: Editor) => { ed.commands.setTextSelection(posOf(ed, text, 1)); ed.commands.deleteRow(); };
const lastRow = (ed: Editor) => {
  let at = -1;
  ed.state.doc.descendants((n, p) => { if (n.type.name === 'table') at = p + n.nodeSize - 1 - n.lastChild!.nodeSize + 3; return at < 0; });
  return at;
};
const boxed = (ed: Editor) => { ed.commands.insertContentAt(posOf(ed, 'Epsilon.', 8), { type: 'textBox', attrs: { width: 288, height: 96 }, content: [P('Kappa.'), P('Lambda.')] }); };
const takeBlock = (text: string) => (ed: Editor) => { const $p = ed.state.doc.resolve(posOf(ed, text, 1)); ed.commands.deleteRange({ from: $p.before(), to: $p.after() }); };
const EMPTIED: { name: string; pre?: (ed: Editor) => void; edits: ((ed: Editor) => void)[]; keep: string[]; lists: number; rows: number }[] = [
  { name: 'a list whose first item one client takes out while another lifts the second',
    pre: twoItems, edits: [takeFirst, liftSecond], keep: ['Eta.'], lists: 1, rows: 2 },
  { name: 'a table whose two rows two clients delete', edits: [deleteRowAt('a1'), deleteRowAt('a2')], keep: ['Epsilon.'], lists: 1, rows: 1 },
  { name: 'a list emptied while a third client adds an item', pre: twoItems,
    edits: [takeFirst, liftSecond, (ed) => { ed.commands.setTextSelection(posOf(ed, 'Eta.', 4)); ed.commands.splitListItem('listItem'); ed.commands.insertContent('Theta.'); }],
    keep: ['Eta.', 'Theta.'], lists: 1, rows: 2 },
  { name: 'a table emptied while a third client adds a row',
    edits: [deleteRowAt('a1'), deleteRowAt('a2'), (ed) => { ed.commands.setTextSelection(posOf(ed, 'b2', 1)); ed.commands.addRowAfter(); ed.commands.insertContentAt(lastRow(ed), 'c3'); }],
    keep: ['Epsilon.', 'c3'], lists: 1, rows: 2 },
  { name: 'a text box in a paragraph whose two paragraphs two clients delete', pre: boxed,
    edits: [takeBlock('Kappa.'), takeBlock('Lambda.')], keep: ['Epsilon.'], lists: 1, rows: 2 },
];

describe('a container concurrent deletions leave empty', () => {
  for (const c of EMPTIED) for (let seed = 1; seed <= 3; seed++) {
    it(`is filled, not paused: ${c.name} (order ${seed})`, async () => {
      let s = seed * 104729;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const cs = clients(c.edits.length);
      let paused = 0;
      for (const x of cs) x.undo.onPause((p) => { if (p) paused++; });
      if (c.pre) { c.pre(cs[0].ed); await relay(cs, rnd); }
      c.edits.forEach((edit, i) => edit(cs[i].ed));
      const before = cs.map((x) => Y.getState(x.ydoc.store, x.ydoc.clientID));
      await relay(cs, rnd);
      expect(paused).toBe(0);
      const a = cs[0];
      for (const x of cs) {
        expect(x.ydoc.getXmlFragment('body').toString()).toBe(a.ydoc.getXmlFragment('body').toString());
        expect(JSON.stringify(x.ed.getJSON())).toBe(JSON.stringify(a.ed.getJSON()));
        expect(() => x.ed.state.doc.check()).not.toThrow();
      }
      for (const t of c.keep) expect(a.ed.state.doc.textContent).toContain(t);
      let lists = 0;
      a.ed.state.doc.descendants((n) => { if (n.type.name === 'bulletList') lists++; return true; });
      expect(lists).toBe(c.lists);
      // One row more where the fill went in before the third client's row came.
      const rows = shape(a.ed).rows;
      expect(new Set(rows)).toEqual(new Set([2]));
      expect(rows.length).toBeLessThanOrEqual(c.rows);
      // The fill is the repairer's write alone.
      cs.slice(1).forEach((x, i) => expect(Y.getState(x.ydoc.store, x.ydoc.clientID)).toBe(before[i + 1]));
    });
  }
});

// One client's steps around another's typing, then that client undoes them all: the other
// client's text stays on every client, and the documents agree and stay valid.
const notePos = (ed: Editor) => {
  let pos = -1;
  ed.state.doc.descendants((n, p) => { if (pos < 0 && n.type.name === 'note') pos = p + 1; return pos < 0; });
  return pos;
};
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
// B types a paragraph, A cuts B's text (the part after the cut is A's copy), B undoes and
// redoes its typing, which makes the text it keeps a new element that only B can trace.
const typed = (ed: Editor) => { ed.commands.setTextSelection(posOf(ed, 'Epsilon.', 8)); ed.commands.splitBlock(); ed.commands.insertContent('Zed and more'); };
const cut = (f: (ed: Editor) => void) => (ed: Editor) => { ed.commands.setTextSelection(posOf(ed, 'Zed and more', 5)); f(ed); };
const UNDO_CASES: { name: string; a: ((ed: Editor) => void)[]; b: (ed: Editor) => void; gone?: string; first?: boolean; kept?: string }[] = [
  { name: 'a footnote another client wrote into',
    a: [(ed) => { ed.commands.setTextSelection(posOf(ed, 'Gamma delta.', 12)); ed.commands.insertNote('footnote'); }],
    b: (ed) => { ed.commands.insertContentAt(notePos(ed), 'Zed'); } },
  { name: 'a block another client wrote into, rebuilt later',
    a: [(ed) => { ed.commands.setTextSelection(posOf(ed, 'Alpha beta.', 6)); ed.commands.splitBlock(); },
      (ed) => { ed.commands.setTextSelection(posOf(ed, 'betaZed', 1)); ed.commands.setParagraphStyle('Heading 1'); }],
    b: (ed) => { ed.commands.insertContentAt(posOf(ed, 'beta.', 4), 'Zed'); } },
  { name: 'beside its own text, both restored by an undo',
    a: [(ed) => { ed.commands.insertContentAt(posOf(ed, 'Gamma'), '\t'); },
      (ed) => { ed.commands.setTextSelection(posOf(ed, 'Gamma')); ed.commands.setParagraphStyle('Heading 1'); }],
    b: (ed) => { ed.commands.insertContentAt(posOf(ed, 'Gamma'), 'Zed'); } },
  { name: 'and its own text before it goes, restored with it as one item',
    a: [(ed) => { ed.commands.insertContentAt(posOf(ed, 'Gamma'), 'Qq'); },
      (ed) => { ed.commands.setTextSelection(posOf(ed, 'Gamma')); ed.commands.setParagraphStyle('Heading 1'); }],
    b: (ed) => { ed.commands.insertContentAt(posOf(ed, 'Gamma'), 'Zed'); }, gone: 'Qq' },
  { name: 'and the list item it added, the only one left in the list',
    a: [(ed) => { ed.commands.setTextSelection(posOf(ed, 'Zeta.', 5)); ed.commands.splitListItem('listItem'); ed.commands.insertContent('Qq'); }],
    b: (ed) => { ed.commands.insertContentAt(posOf(ed, 'Zeta.'), 'Zed'); ed.commands.liftListItem('listItem'); }, gone: 'Qq' },
  ...([['a picture', (ed) => ed.commands.setImage({ src: PNG, width: 8, height: 6 } as never)], ['a footnote', (ed) => ed.commands.insertNote('footnote')],
    ['Enter', (ed) => ed.commands.splitBlock()]] as [string, (ed: Editor) => void][]).map(([what, f]) => (
    { name: `${what} cutting its text, which it undid and redid since`, first: true, kept: 'Zed and more', b: typed, a: [cut(f)] })),
];

describe('an undo in a shared doc', () => {
  for (const c of UNDO_CASES) {
    it(`keeps another client's text: ${c.name}`, async () => {
      let s = 7;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const cs = clients(2);
      const [a, b] = cs;
      let paused = 0;
      for (const x of cs) x.undo.onPause((p) => { if (p) paused++; });
      if (c.first) { c.b(b.ed); await relay(cs, rnd); }
      c.a[0](a.ed);
      await relay(cs, rnd);
      if (c.first) {
        const n = b.undo.undoManager.undoStack.length;
        for (let i = 0; i < n; i++) { b.undo.undoManager.undo(); await relay(cs, rnd); }
        for (let i = 0; i < n; i++) { b.undo.undoManager.redo(); await relay(cs, rnd); }
      } else c.b(b.ed);
      await relay(cs, rnd);
      for (const step of c.a.slice(1)) {
        a.undo.undoManager.lastChange = 0;
        step(a.ed);
        await relay(cs, rnd);
      }
      for (let i = 0; i < 10 && a.undo.undoManager.undoStack.length; i++) {
        a.undo.undoManager.undo();
        await relay(cs, rnd);
      }
      for (const x of cs) {
        expect(x.ed.state.doc.textContent).toContain(c.kept ?? 'Zed');
        if (c.gone) expect(x.ed.state.doc.textContent).not.toContain(c.gone);
        expect(JSON.stringify(x.ed.getJSON())).toBe(JSON.stringify(a.ed.getJSON()));
        expect(() => x.ed.state.doc.check()).not.toThrow();
      }
      const got = shape(a.ed);
      expect(got.notes).toBe(got.refs);
      expect(paused).toBe(0);
    });
  }
});

// A's last paragraph comes back behind the note B put in meanwhile; the notes go last again as
// a repair, not as an edit of A's, which would empty the redo stack.
describe('an undo that brings a paragraph back behind the notes', () => {
  it.each([0, 1])('can be redone (client %i)', async (who) => {
    const cs = clients(2, { type: 'doc', content: [P('Alpha.'), P('Gamma.'), P('Epsilon.')] }), a = cs[who], b = cs[1 - who], rnd = () => 0.4;
    const um = a.undo.undoManager, step = async (dir: 'undo' | 'redo') => { um[dir](); a.ed.view.dispatch(a.ed.state.tr.scrollIntoView()); await relay(cs, rnd); };
    a.ed.view.dispatch(a.ed.state.tr.delete(posOf(a.ed, 'Epsilon') - 1, a.ed.state.doc.content.size));
    await relay(cs, rnd);
    b.ed.chain().setTextSelection(posOf(b.ed, 'Gamma', 2)).insertNote('footnote').run();
    await relay(cs, rnd);
    const before = JSON.stringify(a.ed.getJSON());
    await step('undo');
    expect(a.ed.state.doc.textContent).toContain('Epsilon.');
    expect([um.undoStack.length, um.redoStack.length]).toEqual([0, 1]);
    await step('redo');
    for (const x of cs) {
      expect(JSON.stringify(x.ed.getJSON())).toBe(before);
      expect(x.ydoc.getXmlFragment('body').toArray().filter((t) => (t as Y.XmlElement).nodeName === 'noteSection')).toHaveLength(1);
    }
  });
});

// B types into the cell only its overlay pads, before the repairer's version comes: the
// text shows at once and goes out with the repair, written by the repairer or, once that
// one is gone, by B taking over; B's undo takes back its text and leaves the repair.
describe('an edit into a repair not yet shared', () => {
  const padded = (ed: Editor) => {
    let at = -1;
    ed.state.doc.descendants((n, p) => {
      if (n.type.name === 'table') { const row = n.child(2); at = p + 1 + n.child(0).nodeSize + n.child(1).nodeSize + 1 + row.child(0).nodeSize + row.child(1).nodeSize + 2; }
      return at < 0;
    });
    return at;
  };
  const deliver = (from: Client, to: Client) => { for (const u of from.out.splice(0)) applyRemote(to.ydoc, u, 'relay'); };

  for (const gone of [false, true]) {
    it(gone ? 'is written by the next repairer once the repairer is gone' : 'goes out once the repairer has written', async () => {
      const [a, b, c] = clients(3);
      a.ed.commands.setTextSelection(posOf(a.ed, 'b1', 1));
      a.ed.commands.addColumnAfter();
      b.ed.commands.setTextSelection(posOf(b.ed, 'a2', 1));
      b.ed.commands.addRowAfter();
      const aEdit = a.out.slice();
      deliver(a, b);
      await Promise.resolve();
      expect(shape(b.ed).rows).toEqual([3, 3, 3]);
      b.ed.chain().setTextSelection(padded(b.ed)).insertContent('Q').run();
      b.ed.commands.insertContent('R');
      await Promise.resolve();
      expect(b.ed.state.doc.textContent).toContain('QR');
      for (const u of aEdit) applyRemote(c.ydoc, u, 'relay');
      if (gone) {
        // A's column reached C too, never its repair: B takes over, as C would have.
        b.undo.setRepairer(() => true);
        await relay([b, c], () => 0.5);
      } else {
        await relay([a, b, c], () => 0.5);
      }
      const all = gone ? [b, c] : [a, b, c];
      for (const x of all) {
        expect(x.ydoc.getXmlFragment('body').toString()).toBe(b.ydoc.getXmlFragment('body').toString());
        expect(shape(x.ed).rows).toEqual([3, 3, 3]);
        expect(x.ed.state.doc.textContent.split('QR').length).toBe(2);
      }
      b.undo.undoManager.undo();
      await relay(all, () => 0.5);
      for (const x of all) {
        expect(x.ed.state.doc.textContent).not.toContain('Q');
        expect(shape(x.ed).rows).toEqual([3, 3, 3]);
      }
    });
  }

  it('is dropped and told when a change around it leaves it no place', async () => {
    const [a, b] = clients(2);
    let told = 0;
    b.undo.onDrop(() => { told++; });
    a.ed.commands.setTextSelection(posOf(a.ed, 'b1', 1));
    a.ed.commands.addColumnAfter();
    b.ed.commands.setTextSelection(posOf(b.ed, 'a2', 1));
    b.ed.commands.addRowAfter();
    const aEdit = a.out.splice(0);
    for (const u of aEdit) applyRemote(b.ydoc, u, 'relay');
    await Promise.resolve();
    b.ed.chain().setTextSelection(padded(b.ed)).insertContent('Q').run();
    await Promise.resolve();
    expect(b.ed.state.doc.textContent).toContain('Q');
    // A deletes the table before B's row reaches it.
    a.ed.commands.setTextSelection(posOf(a.ed, 'a1', 1));
    a.ed.commands.deleteTable();
    deliver(a, b);
    await Promise.resolve();
    await Promise.resolve();
    expect(b.ed.state.doc.textContent).not.toContain('Q');
    expect(told).toBe(1);
  });
});

// Marks on a node (a formula's or an image's font size) reach every client as text marks
// do, through an undo or a change both make at once, and from the client that brings the
// text; the clients end with the same shared doc and document.
const ATOMS = ['formula', 'image'];
const atomDoc = (size?: string) => {
  const marks = size ? [{ type: 'textStyle', attrs: { fontSize: size } }] : undefined;
  return { type: 'doc', content: [{ type: 'paragraph', content: [
    { type: 'text', text: 'Pre ' }, { type: 'formula', attrs: { latex: 'x^{2}' }, marks },
    { type: 'text', text: ' mid ' }, { type: 'image', attrs: { src: PNG }, marks }, { type: 'text', text: ' post.' },
  ] }] };
};
const sizes = (ed: Editor) => {
  const out: (string | null)[] = [];
  ed.state.doc.descendants((n) => { if (ATOMS.includes(n.type.name)) out.push(n.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize ?? null); });
  return out;
};
// One transaction over both nodes, so one undo step.
const size = (ed: Editor, pt: string | null) => {
  let c = ed.chain();
  ed.state.doc.descendants((n, p) => {
    if (!ATOMS.includes(n.type.name)) return;
    c = c.setTextSelection({ from: p, to: p + 1 });
    c = pt ? c.setFontSize(pt) : c.unsetFontSize();
  });
  c.run();
};
type Pair = { a: Client; b: Client; sync: () => Promise<void> };
const MARK_CASES: { name: string; run: (p: Pair) => void | Promise<void>; want: (string | null)[]; start?: string }[] = [
  { name: 'set by one client', run: ({ a }) => size(a.ed, '14pt'), want: ['14pt'] },
  { name: 'removed by the other client', run: async ({ a, b, sync }) => { size(a.ed, '14pt'); await sync(); size(b.ed, null); }, want: [null] },
  { name: 'taken back by an undo', run: async ({ a, sync }) => { size(a.ed, '14pt'); await sync(); a.undo.undoManager.undo(); }, want: [null] },
  { name: 'set again by a redo', run: async ({ a, sync }) => { size(a.ed, '14pt'); await sync(); a.undo.undoManager.undo(); await sync(); a.undo.undoManager.redo(); }, want: ['14pt'] },
  { name: "kept from the other client's later change by an undo",
    run: async ({ a, b, sync }) => { size(a.ed, '14pt'); await sync(); size(b.ed, '18pt'); await sync(); a.undo.undoManager.undo(); }, want: ['18pt'] },
  { name: 'set by both at once', run: ({ a, b }) => { size(a.ed, '14pt'); size(b.ed, '18pt'); }, want: ['14pt', '18pt'] },
  { name: 'brought by the client that starts the session', run: () => {}, want: ['14pt'], start: '14pt' },
];

describe('marks on a node in a shared doc', () => {
  for (const c of MARK_CASES) {
    it(`converge: ${c.name}`, async () => {
      let s = 11;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const cs = clients(2, atomDoc(c.start), atomDoc());
      const [a, b] = cs;
      await c.run({ a, b, sync: () => relay(cs, rnd) });
      await relay(cs, rnd);
      const got = sizes(a.ed);
      expect(got).toHaveLength(2);
      expect(got[0]).toBe(got[1]);
      expect(c.want).toContain(got[0]);
      expect(a.undo.undoManager.undoStack.length + a.undo.undoManager.redoStack.length).toBeLessThan(2);
      for (const x of cs) {
        expect(sizes(x.ed)).toEqual(got);
        expect(x.ydoc.getXmlFragment('body').toString()).toBe(a.ydoc.getXmlFragment('body').toString());
        expect(JSON.stringify(x.ed.getJSON())).toBe(JSON.stringify(a.ed.getJSON()));
      }
    });
  }
});

// Both clients change one comment at once: the shared doc holds a mark per version, which
// the comment plugin merges into one on every client, each answer of both kept.
const THREAD = { id: 'c1', author: 'Carl', date: '2026-11-01T00:00:00Z', text: 'Why?', resolved: false,
  replies: [{ author: 'Anna', date: '2026-11-02T00:00:00Z', text: 'One' }] };
const COMMENT_CASES: { name: string; a: (ed: Editor) => void; b: (ed: Editor) => void; replies: string[]; resolved?: boolean }[] = [
  { name: 'both answer', a: (ed) => ed.commands.replyToComment('c1', { author: 'A', text: 'From A' }),
    b: (ed) => ed.commands.replyToComment('c1', { author: 'B', text: 'From B' }), replies: ['One', 'From A', 'From B'] },
  { name: 'one resolves, one answers', a: (ed) => ed.commands.resolveComments(['c1'], true),
    b: (ed) => ed.commands.replyToComment('c1', { author: 'B', text: 'From B' }), replies: ['One', 'From B'], resolved: true },
  { name: 'one edits the answer, one deletes it', a: (ed) => ed.commands.editCommentReply('c1', 0, 'One more'),
    b: (ed) => ed.commands.removeCommentReply('c1', 0), replies: ['One more'] },
];

describe('one comment changed by two clients at once', () => {
  for (const c of COMMENT_CASES) {
    it(`merges: ${c.name}`, async () => {
      let s = 5;
      const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello ' }, { type: 'text', text: 'world', marks: [{ type: 'comment', attrs: THREAD }] }] }] };
      const cs = clients(2, doc);
      c.a(cs[0].ed);
      c.b(cs[1].ed);
      await relay(cs, rnd);
      for (const x of cs) {
        const list = comments(x.ed.state.doc);
        expect(commentRanges(x.ed.state.doc)).toHaveLength(1);
        expect(list[0].replies.map((r) => r.text).sort()).toEqual([...c.replies].sort());
        expect(list[0].resolved).toBe(c.resolved ?? false);
        expect(JSON.stringify(x.ed.getJSON())).toBe(JSON.stringify(cs[0].ed.getJSON()));
      }
    });
  }
});

// A paragraph and a store change in one Yjs transaction (a batch of edits, or the undo of a
// step holding both): the store's observer runs before the body's, and must not write the
// document as drawn before the update. Each client ends equal, the paragraph as the edit left it.
describe('text and a store changed together', () => {
  const both = (ed: Editor, text: string, n: number) => ed.view.dispatch(ed.state.tr
    .insert(ed.state.doc.content.size, ed.schema.nodes.paragraph.create(null, ed.schema.text(text)))
    .step(new StateStep('notes', null, { n })));
  it('arrive as one update, and the receiver writes nothing', () => {
    const [a, b] = clients(2);
    both(a.ed, 'Omega.', 1);
    applyRemote(b.ydoc, Y.mergeUpdates(a.out.splice(0)), 'relay');
    expect(b.out).toHaveLength(0);
    expect(b.ed.state.doc.textContent).toContain('Omega.');
    expect(b.ydoc.getXmlFragment('body').toString()).toBe(a.ydoc.getXmlFragment('body').toString());
  });
  it('go back in one undo, on both clients', async () => {
    const cs = clients(2);
    const [a, b] = cs;
    both(a.ed, 'Omega.', 1);
    await relay(cs, () => 0.5);
    a.undo.undoManager.undo();
    await relay(cs, () => 0.5);
    for (const x of cs) {
      expect(x.ed.state.doc.textContent).not.toContain('Omega.');
      expect(x.ydoc.getXmlFragment('body').toString()).toBe(a.ydoc.getXmlFragment('body').toString());
    }
  });
});

// A null whose attribute has another default: y-tiptap leaves it out, and the box would turn
// white with a black line on every client, the starter's too.
describe('a text box without fill or line in a shared doc', () => {
  it('stays so, and takes a fill and gives it back', async () => {
    const box = { type: 'textBox', attrs: { width: 200, height: 50, fillColor: null, strokeColor: null }, content: [P('In.')] };
    const cs = clients(2, { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Pre ' }, box] }, P('End.')] }, { type: 'doc', content: [{ type: 'paragraph' }] });
    const looks = () => cs.map((c) => {
      let out: unknown;
      c.ed.state.doc.descendants((n) => { if (n.type.name === 'textBox') out = [n.attrs.fillColor, n.attrs.strokeColor]; });
      return out;
    });
    const twice = (v: unknown) => [v, v];
    const type = (c: Client) => c.ed.view.dispatch(c.ed.state.tr.insertText('x', posOf(c.ed, 'In.')));
    const fill = (c: Client, fillColor: string | null) => {
      let at = -1;
      c.ed.state.doc.descendants((n, pos) => { if (n.type.name === 'textBox') at = pos; });
      c.ed.view.dispatch(c.ed.state.tr.setNodeAttribute(at, 'fillColor', fillColor));
    };
    type(cs[1]);
    await relay(cs, Math.random);
    expect(looks()).toEqual(twice([null, null]));
    fill(cs[1], '#FF0000');
    await relay(cs, Math.random);
    expect(looks()).toEqual(twice(['#FF0000', null]));
    fill(cs[0], null);
    await relay(cs, Math.random);
    expect(looks()).toEqual(twice([null, null]));
  });
});

// A joiner's start file leaves the large pictures out, so the shared doc holds every header and
// footer zone from the start: untouched ones reach it whole, and its edits bring back no gaps.
describe('header and footer pictures in a shared doc', () => {
  it('reach a joiner, who saves the same file and edits a zone without losing them', async () => {
    const { sessionPictures, PICTURE } = await import('../../src/lib/collab/pictures');
    const { fetchImagesWith, imageKey } = await import('../../src/lib/storage/imageStore');
    const { buildDocx } = await import('../../src/lib/export/docx');
    const { buildOdt } = await import('../../src/lib/export/odt');
    const { keyDrawings } = await import('../../src/lib/utils/docxDrawing');
    // Two pictures and the picture fill of a shape, which is a part of its kept DrawingML.
    const pics = [`${PNG}${'A'.repeat(4096)}`, `${PNG}${'B'.repeat(4096)}`, `data:application/octet-stream;base64,${'C'.repeat(4096)}`];
    const zone = (text: string, src: string) => {
      const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }, { type: 'image', attrs: { src, width: 40, height: 40 } },
        { type: 'textBox', attrs: { width: 60, height: 40, docxDrawing: { s: { fill: { x: [{ n: 'a:blipFill', c: [{ n: 'a:blip', a: { 'r:embed': '0' } }] }] } },
          parts: [{ path: 'word/media/fill.png', type: 'image/png', rel: 'image', data: pics[2].split(',')[1] }] } }, content: [P('Box.')] }] }] };
      keyDrawings(doc);
      return doc;
    };
    type Zones = Record<string, any>;
    const mine: Zones = { 'hf:0:header': zone('Head. ', pics[0]), 'hf:0:footer': zone('Foot. ', pics[1]), 'hf:0:headerFirst': null };
    // What the start file gives the joiner: the zones without their pictures.
    const theirs: Zones = { 'hf:0:header': { type: 'doc', content: [P('Head. ')] }, 'hf:0:footer': { type: 'doc', content: [P('Foot. ')] }, 'hf:0:headerFirst': null };
    const wire = (arrived: (key: string) => void) => sessionPictures({ me: 1, send: () => {}, post: (done) => done(), peers: () => [2], unknown: () => false,
      heard: () => 0, incoming: () => false, changed: () => {}, arrived, store: null });
    // Each client's zones follow the steps its editor gets, as the zone layer does it.
    const open = (ydoc: Y.Doc, zones: Zones, codec: ReturnType<typeof wire>) => {
      shareZoneValues(() => Object.entries(zones));
      const ed = new Editor({ extensions, content: START });
      const undo = attachYjsUndo(ed, ydoc, codec);
      ed.on('transaction', ({ transaction }) => { for (const s of transaction.steps) if (s instanceof StateStep && s.id in zones) zones[s.id] = s.to; });
      return { ed, undo, ydoc, out: [] } as Client;
    };
    const a = open(new Y.Doc(), mine, wire(() => {}));
    const start = JSON.stringify(mine);
    fetchImagesWith(null); // the joiner is another tab: it holds none of them
    const shared = new Y.Doc();
    Y.applyUpdate(shared, Y.encodeStateAsUpdate(a.ydoc), 'relay');
    const codec = wire((key) => b.undo.refresh(`idb:${key}`));
    const b: Client = open(shared, theirs, codec);
    try {
      b.undo.applyState();
      // The joiner types in the header while its pictures are still coming.
      const before = theirs['hf:0:header'], typed = structuredClone(before);
      typed.content[0].content[0].text = 'Typed. ';
      const flush = () => { removePending(flush); theirs['hf:0:header'] = typed; pushState(b.ed, 'hf:0:header', before, typed); };
      addPending(flush);
      const enc = new TextEncoder();
      for (const src of pics) {
        const k = enc.encode(imageKey(src)!), body = enc.encode(src), frame = new Uint8Array(13 + k.length + body.length), v = new DataView(frame.buffer);
        frame[0] = PICTURE; v.setUint32(1, 1); v.setUint32(5, k.length); frame.set(k, 9); frame.set(body, 13 + k.length);
        codec.receive(frame, 2);
      }
      expect(JSON.stringify(theirs)).toBe(start.replace('Head. ', 'Typed. '));
      Y.applyUpdate(a.ydoc, Y.encodeStateAsUpdate(b.ydoc), 'relay');
      expect(mine).toEqual(theirs);
      const files = await Promise.all([mine, theirs].flatMap((z) => [
        buildDocx(START as any, undefined, 'portrait', { header: z['hf:0:header'], footer: z['hf:0:footer'] } as any),
        buildOdt(START as any, undefined, 'portrait', { header: z['hf:0:header'], footer: z['hf:0:footer'] } as any)]));
      const media = files.map((f) => Object.keys(unzipSync(f)).filter((n) => /media\/|Pictures\//.test(n)).sort());
      expect(media[0]).toEqual(media[2]);
      expect(media[1]).toEqual(media[3]);
      expect(media.slice(0, 2).map((m) => m.length)).toEqual([3, 3]);
    } finally {
      shareZoneValues(() => []);
      for (const c of [a, b]) { c.undo.detach(); c.ed.destroy(); }
      codec.close();
    }
  });
});

// Item, quantity, price and line total; below them the sum, a fifth of it and both.
describe('a table with formulas both change', () => {
  const td = (text: string | number, formula: string | null = null) => ({ type: 'tableCell', attrs: { formula }, content: [text === '' ? { type: 'paragraph' } : P(String(text))] });
  const row = (...cells: object[]) => ({ type: 'tableRow', content: cells });
  const names = [1, 2, 3, 4, 5, 6].map((i) => `item${i}`);
  const COSTS = { type: 'doc', content: [P('Costs.'), { type: 'table', content: [
    ...names.map((name, i) => row(td(name), td(i + 2), td(10 * i + 11), td((i + 2) * (10 * i + 11), `B${i + 1}*C${i + 1}`))),
    row(td('Net'), td(''), td(''), td(1147, 'SUM(D1:D6)')), row(td('VAT'), td(''), td(''), td(229.4, 'ROUND(D7*0.2,2)')), row(td('Gross'), td(''), td(''), td(1376.4, 'D7+D8')),
  ] }, P('End.')] };
  const rowsOf = (ed: Editor) => {
    const rows: string[][] = [];
    ed.state.doc.descendants((n) => { if (n.type.name === 'tableRow') rows.push(n.children.map((c) => c.textContent)); });
    return rows;
  };
  const go = (ed: Editor, name: string) => ed.chain().setTextSelection(posOf(ed, name));
  const quantity = (ed: Editor, name: string, text: string) => {
    const from = posOf(ed, name) + name.length + 4;
    ed.view.dispatch(ed.state.tr.insertText(text, from, from + ed.state.doc.resolve(from).parent.content.size));
  };
  const right = (cs: Client[], quantities: Record<string, string> = {}) => {
    for (const c of cs) expect(c.ed.getJSON()).toEqual(cs[0].ed.getJSON());
    const rows = rowsOf(cs[0].ed), items = rows.filter((r) => r[0].startsWith('item'));
    for (const [name, q] of Object.entries(quantities)) expect(rows.find((r) => r[0] === name)![1], name).toBe(q);
    for (const r of items) expect(Number(r[3]), String(r)).toBe(Number(r[1]) * Number(r[2]));
    const net = items.reduce((sum, r) => sum + Number(r[3]), 0), of = (name: string) => Number(rows.find((r) => r[0] === name)![3]);
    expect([of('Net'), of('VAT'), of('Gross')]).toEqual([net, expect.closeTo(net / 5), expect.closeTo(net * 1.2)]);
  };
  type Edit = (ed: Editor) => unknown;
  const add = (name: string): Edit => (ed) => go(ed, name).addRowAfter().run();
  const drop = (name: string): Edit => (ed) => go(ed, name).deleteRow().run();
  const down = (name: string): Edit => (ed) => go(ed, name).moveRow(1).run();

  // An empty row further down is equal to the one coming in.
  it.each<[string, Edit]>([['added', add('item1')], ['deleted', drop('item1')], ['moved', down('item1')]])('an amount stays in its row while a row above is %s', async (_, edit) => {
    for (const first of [0, 1]) for (const spare of [false, true]) {
      const cs = clients(2, COSTS);
      if (spare) add('item5')(cs[0].ed);
      await relay(cs, () => 0.5);
      edit(cs[first].ed);
      quantity(cs[1 - first].ed, 'item4', '40');
      await relay(cs, () => 0.5);
      right(cs, { item3: '4', item4: '40', item5: '6' });
    }
  });

  const PAIRS: [string, Edit, Edit][] = [
    ['rows added at one place', add('item2'), add('item2')], ['rows added', add('item2'), add('item4')],
    ['a row added, one deleted', add('item2'), drop('item4')], ['a row deleted, one added', drop('item2'), add('item4')],
    ['rows deleted', drop('item2'), drop('item4')], ['a row moved, one deleted', down('item4'), drop('item2')],
    ['a row moved, one added', down('item3'), add('item1')],
  ];
  it.each(PAIRS)('totals read the same cells, each undo its own: %s', async (_, one, other) => {
    for (const apart of [true, false]) for (const [x, y] of [[0, 1], [1, 0]]) {
      const cs = clients(2, COSTS);
      one(cs[x].ed);
      if (!apart) await relay(cs, () => 0.5);
      other(cs[y].ed);
      await relay(cs, () => 0.5);
      right(cs);
      for (const [c, run] of [[x, 'undo'], [x, 'redo'], [y, 'undo'], [x, 'undo']] as const) {
        cs[c].undo.undoManager[run]();
        await relay(cs, () => 0.5);
        right(cs);
      }
      expect(rowsOf(cs[0].ed).map((r) => r[0])).toEqual([...names, 'Net', 'VAT', 'Gross']);
    }
  });

  it("a range made longer stays so beside the other's new row", async () => {
    const cs = clients(2, COSTS);
    add('item2')(cs[0].ed);
    await relay(cs, () => 0.5);
    cs[1].ed.chain().setTextSelection(posOf(cs[1].ed, '1147')).setCellFormula('SUM(D2:D7)').run();
    await relay(cs, () => 0.5);
    for (const c of cs) expect(c.ed.state.doc.resolve(posOf(c.ed, '1125')).node(-1).attrs.formula).toBe('SUM(D2:D7)');
  });
});
