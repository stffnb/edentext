// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { Editor } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { noteLabel, noteLabels, withNoteBodies, type NoteRefInfo } from '../../src/lib/editor/extensions/notes';
import {
  clampNoteSettings, DEFAULT_NOTE_SETTINGS, type NoteSettings,
} from '../../src/lib/storage/noteSettings';
import { noteParaAttrs } from '../../src/lib/utils/noteParagraph';
import { unzipSync, strFromU8, strToU8, zipSync } from 'fflate';
import { docxOf } from '../docxFixture';
import { hasXmllint, validateDocx } from '../schemaValidate';
import { setRecordChanges } from '../../src/lib/storage/trackChanges.svelte';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { insertableBlocks } from '../../src/lib/utils/insertDocument';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { setStyleSheet } from '../../src/lib/styles/sheet.svelte';

const REF = (id: string, kind: 'footnote' | 'endnote', chapter = 0, section = 0, custom: string | null = null): NoteRefInfo =>
  ({ id, kind, pos: 0, chapter, section, custom });

const withFootnote = (over: Partial<NoteSettings['footnote']>): NoteSettings =>
  ({ ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, ...over } });

describe('note numbering', () => {
  it('follows LibreOffice by default: footnotes arabic, endnotes lower roman', () => {
    const s = DEFAULT_NOTE_SETTINGS;
    expect([0, 1, 2].map((i) => noteLabel(i, 'footnote', s))).toEqual(['1', '2', '3']);
    expect([0, 1, 2].map((i) => noteLabel(i, 'endnote', s))).toEqual(['i', 'ii', 'iii']);
  });

  it('renders all five ODF formats', () => {
    const at = (f: NoteSettings['footnote']['numFormat']) =>
      [0, 1, 2].map((i) => noteLabel(i, 'footnote', withFootnote({ numFormat: f })));
    expect(at('1')).toEqual(['1', '2', '3']);
    expect(at('a')).toEqual(['a', 'b', 'c']);
    expect(at('A')).toEqual(['A', 'B', 'C']);
    expect(at('i')).toEqual(['i', 'ii', 'iii']);
    expect(at('I')).toEqual(['I', 'II', 'III']);
  });

  it('counts from the start value and wraps the number in prefix/suffix', () => {
    const s = withFootnote({ startAt: 4, prefix: '[', suffix: ']' });
    expect([0, 1].map((i) => noteLabel(i, 'footnote', s))).toEqual(['[4]', '[5]']);
  });

  // The affixes are note-area text: LibreOffice keeps the anchor a bare number (probed).
  it('keeps the prefix/suffix off the anchor', () => {
    const s = withFootnote({ prefix: '(', suffix: ')' });
    expect(noteLabel(0, 'footnote', s, undefined, false)).toBe('1');
    const refs = [REF('a', 'footnote'), REF('b', 'footnote')];
    expect([...noteLabels(refs, s, undefined, false).values()]).toEqual(['1', '2']);
    expect([...noteLabels(refs, s).values()]).toEqual(['(1)', '(2)']);
  });

  it('keeps a note the file numbered by hand', () => {
    expect(noteLabel(0, 'footnote', DEFAULT_NOTE_SETTINGS, '*')).toBe('*');
  });

  it('counts the two classes separately, in anchor order', () => {
    const refs = [REF('a', 'footnote'), REF('b', 'endnote'), REF('c', 'footnote'), REF('d', 'endnote')];
    const labels = noteLabels(refs, DEFAULT_NOTE_SETTINGS);
    expect([...labels.values()]).toEqual(['1', 'i', '2', 'ii']);
  });

  // LibreOffice, probed: the count starts over on each page / at each chapter.
  it('restarts per page, from the page each anchor landed on', () => {
    const refs = [REF('a', 'footnote'), REF('b', 'footnote'), REF('c', 'footnote')];
    const pages = new Map([['a', 1], ['b', 2], ['c', 2]]);
    const labels = noteLabels(refs, withFootnote({ restart: 'page' }), pages);
    expect([...labels.values()]).toEqual(['1', '1', '2']);
  });

  it('leaves an endnote document-wide: LibreOffice offers no per-page count for one', () => {
    const refs = [REF('a', 'endnote'), REF('b', 'endnote')];
    const s: NoteSettings = { ...DEFAULT_NOTE_SETTINGS, endnote: { ...DEFAULT_NOTE_SETTINGS.endnote, restart: 'page' } };
    expect([...noteLabels(refs, s, new Map()).values()]).toEqual(['i', 'ii']);
  });

  it('restarts per chapter, off the anchor’s own chapter', () => {
    const refs = [REF('a', 'footnote', 1), REF('b', 'footnote', 1), REF('c', 'footnote', 2)];
    expect([...noteLabels(refs, withFootnote({ restart: 'chapter' })).values()]).toEqual(['1', '2', '1']);
  });

  it('restarts per section, and counts the symbol sequence *, †, ‡, §, **', () => {
    const refs = [REF('a', 'footnote', 0, 0), REF('b', 'footnote', 0, 1), REF('c', 'footnote', 0, 1)];
    expect([...noteLabels(refs, withFootnote({ restart: 'section' })).values()]).toEqual(['1', '1', '2']);
    const sym = withFootnote({ numFormat: '*' });
    expect([0, 1, 2, 3, 4, 5, 9].map((i) => noteLabel(i, 'footnote', sym))).toEqual(['*', '†', '‡', '§', '**', '††', '†††']);
  });

  it('gives a note with its own mark no number of the count', () => {
    const refs = [REF('a', 'footnote'), REF('b', 'footnote', 0, 0, '#'), REF('c', 'footnote')];
    expect([...noteLabels(refs, DEFAULT_NOTE_SETTINGS).values()]).toEqual(['1', '#', '2']);
  });
});

describe('note settings', () => {
  it('falls back to the defaults for anything a stored value gets wrong', () => {
    const s = clampNoteSettings({ footnote: { numFormat: 'z', startAt: -3, restart: 'nonsense' }, separator: { relWidthPercent: 500 } });
    expect(s.footnote.numFormat).toBe('1');
    expect(s.footnote.startAt).toBe(1);
    expect(s.footnote.restart).toBe('document');
    expect(s.separator.relWidthPercent).toBe(100);
  });

  it('keeps values that are in range', () => {
    const s = clampNoteSettings({ ...DEFAULT_NOTE_SETTINGS, footnote: { ...DEFAULT_NOTE_SETTINGS.footnote, numFormat: 'I', startAt: 7, restart: 'page' } });
    expect(s.footnote).toMatchObject({ numFormat: 'I', startAt: 7, restart: 'page' });
  });

  it('survives a garbage payload whole', () => {
    expect(clampNoteSettings(null)).toEqual(DEFAULT_NOTE_SETTINGS);
    expect(clampNoteSettings('nope')).toEqual(DEFAULT_NOTE_SETTINGS);
  });
});

// A picture inside a note: the docx package writes the drawing into footnotes.xml and
// endnotes.xml but registers the media for the footnotes part only.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
const img = { type: 'image', attrs: { src: PNG, width: 40, height: 30 } };
const doc = (kind: 'footnote' | 'endnote') => ({
  type: 'doc',
  content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'noteRef', attrs: { id: 'n1', kind, text: '1' } }] },
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind, text: '1' }, content: [{ type: 'text', text: 'x' }, img] }] },
  ],
}) as any;

describe.each(['footnote', 'endnote'] as const)('a picture in a %s', (kind) => {
  it('is written with a relationship of its own', async () => {
    const part = `word/${kind}s.xml`;
    const files = unzipSync(await buildDocx(doc(kind)));
    const rels = strFromU8(files[`word/_rels/${kind}s.xml.rels`] ?? new Uint8Array());
    const id = /r:embed="([^"]+)"/.exec(strFromU8(files[part]))?.[1] ?? '';
    expect(id).toMatch(/^rId\d+$/);
    expect(rels).toContain(`Id="${id}"`);
    expect(rels).toContain('media/');
  });

  it('reads back as the picture, not the placeholder', async () => {
    const bytes = await buildDocx(doc(kind));
    const back = JSON.stringify(importDocx(bytes).content);
    expect(back).toContain('data:image/png');
  });
});

describe('a note under a styled anchor paragraph', () => {
  // The anchor's style spaces and slants its letters; the note's own style does neither.
  it.each(['footnote', 'endnote'] as const)('a %s keeps its text plain in both formats', async (kind) => {
    const sheet = builtinStyleSheet();
    sheet.paragraph['Wide'] = { name: 'Wide', parent: 'Standard', next: 'Wide', para: {}, text: { letterSpacingPt: 0.5, italic: true } } as never;
    const d = doc(kind);
    d.content[0].attrs = { styleName: 'Wide' };
    d.content[1].content[0].content = [{ type: 'text', text: 'x' }];
    const args = [undefined, undefined, undefined, null, 'A4', sheet] as const;
    for (const read of [importOdt(await buildOdt(d, ...args)), importDocx(await buildDocx(d, ...args))]) {
      const note = read.content.content.find((n: any) => n.type === 'noteSection').content[0];
      expect(note.content[0].marks ?? []).toEqual([]);
    }
  });
});

describe('a run in a note whose paragraph style differs from the text', () => {
  // ODF states a raise as a share of the size the run has, which a style may set.
  it('keeps its raise in points, by the note style, a style of its own or a character style', async () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph['Small Note'] = { name: 'Small Note', parent: 'Standard', next: 'Small Note', para: {}, text: { fontSizePt: 7 } } as never;
    sheet.character['Large'] = { name: 'Large', parent: null, para: {}, text: { fontSizePt: 24 } } as never;
    const raised = { type: 'textStyle', attrs: { textPosition: 3 } };
    for (const styleName of [null, 'Small Note']) for (const marks of [[raised], [{ type: 'charStyle', attrs: { name: 'Large' } }, raised]]) {
      const d = doc('footnote');
      d.content[1].content[0].attrs = { ...d.content[1].content[0].attrs, styleName };
      d.content[1].content[0].content = [{ type: 'text', text: 'raised', marks }];
      const args = [undefined, undefined, undefined, null, 'A4', sheet] as const;
      for (const read of [importOdt(await buildOdt(d, ...args)), importDocx(await buildDocx(d, ...args))]) {
        const run = read.content.content.find((n: any) => n.type === 'noteSection').content[0].content[0];
        expect(run.marks.find((m: any) => m.type === 'textStyle').attrs.textPosition, `${styleName} ${marks.length}`).toBe(3);
      }
    }
  });

  it('keeps what sets it back to the look of the text round the anchor', async () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const file = docxOf('<w:p><w:r><w:t>text</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', {
      styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:sz w:val="24"/></w:rPr></w:rPrDefault><w:pPrDefault/></w:docDefaults>'
        + '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:i/><w:sz w:val="18"/></w:rPr></w:style>',
      files: {
        'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rF" Type="x/footnotes" Target="footnotes.xml"/></Relationships>',
        'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:id="2"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:t xml:space="preserve">as styled </w:t></w:r><w:r><w:rPr><w:rFonts w:ascii="Georgia" w:hAnsi="Georgia"/><w:i w:val="0"/><w:sz w:val="24"/></w:rPr><w:t>as the text</w:t></w:r></w:p></w:footnote></w:footnotes>`,
      },
    });
    const { content, styles } = importDocx(file);
    const args = [undefined, 'portrait', undefined, null, 'A4', styles] as const;
    for (const d of [content, importDocx(await buildDocx(content, ...args)).content, importOdt(await buildOdt(content, ...args)).content]) {
      const find = (n: any): any => (n.text === 'as the text' ? n : (n.content ?? []).map(find).find(Boolean));
      expect(find(d).marks[0].attrs).toMatchObject({ fontFamily: 'Georgia', fontStyle: 'normal', fontSize: '12pt' });
    }
  });
});

describe('a list or table in a note', () => {
  it('keeps its text as paragraphs of the note', () => {
    const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const p = (t: string) => `<w:p><w:r><w:t>${t}</w:t></w:r></w:p>`;
    const word = importDocx(docxOf('<w:p><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', { files: {
      'word/_rels/document.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rF" Type="x/footnotes" Target="footnotes.xml"/></Relationships>',
      'word/footnotes.xml': `<w:footnotes ${W}><w:footnote w:id="2">${p('one')}<w:tbl><w:tr><w:tc>${p('two')}</w:tc></w:tr></w:tbl>${p('three')}</w:footnote></w:footnotes>`,
    } }));
    const o = (n: string) => `urn:oasis:names:tc:opendocument:xmlns:${n}:1.0`;
    const odf = importOdt(zipSync({ 'content.xml': strToU8(`<office:document-content xmlns:office="${o('office')}" xmlns:text="${o('text')}"><office:body><office:text><text:p>a<text:note text:note-class="footnote" text:id="f1"><text:note-citation>1</text:note-citation><text:note-body><text:p>one</text:p><text:list><text:list-item><text:p>two</text:p></text:list-item></text:list><text:p>three</text:p></text:note-body></text:note></text:p></office:text></office:body></office:document-content>`) }));
    for (const { content, warnings } of [word, odf]) {
      const section = content.content.find((n: any) => n.type === 'noteSection');
      expect(JSON.stringify(section)).toMatch(/"one".*"two".*"three"/);
      expect([...warnings]).toHaveLength(1);
    }
  });
});

describe('the notes sync after typing', () => {
  it('numbers a note inserted where the document had none, and drops it with its anchor', () => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>text</p>' });
    editor.commands.setTextSelection(5);
    editor.commands.insertContent('more');
    editor.commands.insertNote('footnote');
    // The caret went into the note; the second anchor goes before the first.
    editor.commands.setTextSelection(3);
    editor.commands.insertNote('footnote');
    const labels = () => {
      const out: string[] = [];
      editor.state.doc.descendants((n) => { if (n.type.name === 'noteRef' || n.type.name === 'note') out.push(`${n.type.name}:${n.attrs.text}`); });
      return out;
    };
    expect(labels()).toEqual(['noteRef:1', 'noteRef:2', 'note:1', 'note:2']);
    editor.commands.setContent('<p>plain</p>');
    editor.commands.insertContent('!');
    expect(labels()).toEqual([]);
    editor.destroy();
  });

  // The clipboard as ProseMirror writes and reads it: cut, copy and paste all pass through it.
  const notesDoc = (kind: string) => {
    const editor = new Editor({ element: document.createElement('div'), extensions, content: {
      type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'one' }, { type: 'noteRef', attrs: { id: 'a', kind } }, { type: 'text', text: ' two' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'target' }] },
        { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'a', kind }, content: [{ type: 'text', text: 'The note ' }, { type: 'text', text: 'bold', marks: [{ type: 'bold' }] }] }] },
      ] } });
    return editor;
  };
  const clip = (editor: Editor, from: number, to: number) => {
    const { dom, text } = editor.view.serializeForClipboard(editor.state.doc.slice(from, to));
    return { html: dom.innerHTML, text };
  };
  const paste = (editor: Editor, at: number, c: { html: string; text: string }) => {
    editor.commands.setTextSelection(at);
    // jsdom has no ClipboardEvent; the paste hooks only read the event's type.
    editor.view.pasteHTML(c.html, new Event('paste') as ClipboardEvent);
  };
  const afterTarget = (editor: Editor) => {
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.text === 'target') at = pos + n.nodeSize; });
    return at;
  };
  const notes = (editor: Editor) => {
    const out: { ref: string[]; notes: string[] } = { ref: [], notes: [] };
    editor.state.doc.descendants((n) => {
      if (n.type.name === 'noteRef') out.ref.push(`${n.attrs.kind}${n.attrs.body ? '+body' : ''}`);
      if (n.type.name === 'note') out.notes.push(n.textContent);
    });
    return out;
  };
  for (const kind of ['footnote', 'endnote']) {
    it(`a ${kind} cut and pasted keeps its text`, () => {
      const editor = notesDoc(kind);
      const c = clip(editor, 2, 6);
      editor.commands.deleteRange({ from: 2, to: 6 });
      expect(notes(editor).notes).toEqual([]);
      paste(editor, afterTarget(editor), c);
      expect(notes(editor)).toEqual({ ref: [kind], notes: ['The note bold'] });
      editor.destroy();
    });

    it(`a ${kind} pasted into another document keeps its text`, () => {
      const from = notesDoc(kind);
      const c = clip(from, 2, 6);
      from.destroy();
      const to = new Editor({ element: document.createElement('div'), extensions, content: '<p>elsewhere</p>' });
      paste(to, 3, c);
      expect(notes(to)).toEqual({ ref: [kind], notes: ['The note bold'] });
      to.destroy();
    });

    // AutoText keeps the nodes outside any clipboard: saved as the dialog saves them, an
    // entry brings its note to another document, and inserting it twice clones the note.
    it(`a ${kind} in an AutoText entry keeps its text`, () => {
      const from = notesDoc(kind);
      const content = withNoteBodies(from.state.doc.slice(2, 6), from.state.doc).content.toJSON();
      from.destroy();
      const to = new Editor({ element: document.createElement('div'), extensions, content: '<p>elsewhere</p>' });
      to.commands.setTextSelection(3);
      to.commands.insertAutoText({ name: 'n', shortcut: '', content: JSON.parse(JSON.stringify(content)) });
      to.commands.insertAutoText({ name: 'n', shortcut: '', content: JSON.parse(JSON.stringify(content)) });
      expect(notes(to)).toEqual({ ref: [kind, kind], notes: ['The note bold', 'The note bold'] });
      to.destroy();
    });
  }

  it('a cut recorded as a change leaves the struck note, and the paste brings its own', async () => {
    setRecordChanges(true);
    try {
      const editor = notesDoc('footnote');
      const c = clip(editor, 2, 6);
      editor.view.dispatch(editor.state.tr.delete(2, 6).setMeta('uiEvent', 'cut'));
      // The recorder strikes the cut text in a pass of its own, a tick later.
      await new Promise((r) => setTimeout(r, 0));
      paste(editor, afterTarget(editor), c);
      const n = notes(editor);
      expect(n.ref).toEqual(['footnote', 'footnote']);
      expect(n.notes).toEqual(['The note bold', 'The note bold']);
      editor.destroy();
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      setRecordChanges(false);
    }
  });

  // Every DOCX counts its notes from the same id, so two files share them.
  for (const kind of ['footnote', 'endnote']) {
    const file = async (tag: string, refs = false) => {
      const see = refs ? [{ type: 'crossRef', attrs: { name: 'x0', kind: 'note', text: '1' } }] : [];
      const mark = (n: number) => ({ type: 'noteRef', attrs: { id: `x${n}`, kind } });
      const content = [
        ...[0, 1].map((n) => ({ type: 'paragraph', content: [{ type: 'text', text: `${tag} body${n}` }, mark(n), { type: 'text', text: ' end' }, ...see] })),
        { type: 'noteSection', content: [0, 1].map((n) => ({ type: 'note', attrs: { id: `x${n}`, kind }, content: [{ type: 'text', text: `${tag} note${n}` }, ...(n ? see : [])] })) },
      ];
      return new Editor({ element: document.createElement('div'), extensions, content: importDocx(await buildDocx({ type: 'doc', content } as never)).content as never });
    };
    // Each anchor by the body text it stands in, with the text of the notes of its id.
    const pairs = (editor: Editor) => {
      const out: string[] = [];
      editor.state.doc.descendants((n, _pos, parent) => {
        if (n.type.name !== 'noteRef') return;
        const own: string[] = [];
        editor.state.doc.descendants((m) => { if (m.type.name === 'note' && m.attrs.id === n.attrs.id) own.push(m.textContent); });
        out.push(`${parent!.textContent.slice(0, 7)}=${own.join('+')}`);
      });
      return out;
    };
    const A = ['A body0=A note0', 'A body1=A note1'], B = ['B body0=B note0', 'B body1=B note1'];

    it(`a pasted ${kind} brings its own text once, whatever ids the document holds`, async () => {
      const [a, b] = [await file('A'), await file('B')];
      const all = clip(a, 0, a.state.doc.content.size);
      const bodyEnd = (e: Editor) => e.state.doc.content.size - e.state.doc.lastChild!.nodeSize - 1;
      for (const [target, at, want] of [[b, 1, [...A, ...B]], [b, bodyEnd(b), [...B, ...A]], [a, 1, [...A, ...A]], [a, bodyEnd(a), [...A, ...A]]] as const) {
        const before = target.getJSON();
        paste(target, at, all);
        expect(pairs(target)).toEqual(want);
        expect(notes(target).notes).toHaveLength(4);
        target.commands.undo();
        expect(target.getJSON()).toEqual(before);
      }
      // One anchor alone, and the whole document replaced.
      paste(b, 1, clip(a, 2, 14));
      expect(notes(b).notes).toEqual(['A note0', 'B note0', 'B note1']);
      b.commands.undo();
      b.commands.selectAll();
      b.view.pasteHTML(all.html, new Event('paste') as ClipboardEvent);
      expect(pairs(b)).toEqual(A);
      expect(notes(b).notes).toHaveLength(2);
      a.destroy();
      b.destroy();
    });

    it(`a reference copied with its ${kind} follows it to its new id`, async () => {
      const [a, b] = [await file('A', true), await file('B', true)];
      // Each reference by the text before it, with the text of the note it names.
      const named = (editor: Editor) => {
        const out: string[] = [];
        editor.state.doc.descendants((n, _pos, parent) => {
          if (n.type.name !== 'crossRef') return;
          const to: string[] = [];
          editor.state.doc.descendants((m) => { if (m.type.name === 'note' && m.attrs.id === n.attrs.name) to.push(m.textContent.slice(0, 7)); });
          out.push(`${parent!.textContent.slice(0, 7)}>${to.join('+')}`);
        });
        return out;
      };
      const own = (t: string) => ({ body: [`${t} body0>${t} note0`, `${t} body1>${t} note0`], note: [`${t} note1>${t} note0`] });
      const [A, B] = [own('A'), own('B')];
      expect(named(b)).toEqual([...B.body, ...B.note]);
      const all = clip(a, 0, a.state.doc.content.size);
      const entry = withNoteBodies(a.state.doc.slice(0, a.state.doc.content.size - a.state.doc.lastChild!.nodeSize), a.state.doc).content.toJSON();
      const ways: ((e: Editor) => unknown)[] = [
        (e) => paste(e, 1, all),
        (e) => { e.commands.setTextSelection(1); return e.commands.insertAutoText({ name: 'n', shortcut: '', content: entry }); },
        (e) => e.commands.insertContentAt(0, insertableBlocks(a.getJSON().content as never, null) as never),
      ];
      for (const way of ways) {
        const before = b.getJSON();
        way(b);
        expect(named(b)).toEqual([...A.body, ...B.body, ...A.note, ...B.note]);
        b.commands.undo();
        expect(b.getJSON()).toEqual(before);
      }
      a.destroy();
      b.destroy();
    });

    it(`the text of two ${kind}s pasted into the body is body text`, async () => {
      const a = await file('A');
      const size = a.state.doc.content.size;
      const text = clip(a, size - a.state.doc.lastChild!.nodeSize + 4, size - 3);
      paste(a, 1, text);
      expect(pairs(a).map((p) => p.split('=')[1])).toEqual(['A note0', 'A note1']);
      expect(notes(a).notes).toEqual(['A note0', 'A note1']);
      expect([a.state.doc.child(0), a.state.doc.child(1)].map((n) => n.textContent)).toEqual(['note0', 'A noteA body0 end']);
      a.destroy();
    });

    it(`text from a file brings its ${kind}s`, async () => {
      const [a, b] = [await file('A'), await file('B')];
      b.commands.insertContentAt(0, insertableBlocks(a.getJSON().content as never, null) as never);
      expect(pairs(b)).toEqual([...A, ...B]);
      expect(notes(b).notes).toHaveLength(4);
      a.destroy();
      b.destroy();
    });
  }

  it('a copy pasted beside its original clones the note under an id of its own', () => {
    const editor = notesDoc('footnote');
    paste(editor, 11, clip(editor, 2, 6));
    expect(notes(editor)).toEqual({ ref: ['footnote', 'footnote'], notes: ['The note bold', 'The note bold'] });
    const ids = new Set<string>();
    editor.state.doc.descendants((n) => { if (n.type.name === 'note') ids.add(n.attrs.id); });
    expect(ids.size).toBe(2);
    editor.destroy();
  });
});

// A note of several paragraphs is a run of `note` blocks of one id (docs/architecture/notes.md).
describe('a note of several paragraphs', () => {
  const T = (text: string, marks?: unknown[]) => ({ type: 'text', text, ...(marks ? { marks } : {}) });
  const comment = { type: 'comment', attrs: { id: 'c1', author: 'A', date: '2026-01-01T10:00:00', text: 'Check', resolved: false, replies: [] } };
  const insertion = { type: 'insertion', attrs: { id: 'r1', author: 'A', date: '2026-01-01T10:00:00' } };
  const twoParagraphs = (kind: string) => ({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [T('one'), { type: 'noteRef', attrs: { id: 'a', kind, text: '1' } }, T(' two'), { type: 'noteRef', attrs: { id: 'b', kind, text: '2' } }] },
      { type: 'paragraph', content: [T('target')] },
      { type: 'noteSection', content: [
        { type: 'note', attrs: { id: 'a', kind, text: '1' }, content: [T('First '), T('marked', [comment]), { type: 'hardBreak' }, T('line')] },
        { type: 'note', attrs: { id: 'a', kind, text: '' } },
        { type: 'note', attrs: { id: 'a', kind, text: '' }, content: [T('Third '), T('added', [insertion])] },
        { type: 'note', attrs: { id: 'b', kind, text: '2' }, content: [T('Single')] },
      ] },
    ],
  }) as any;
  const open = (content: unknown) => new Editor({ element: document.createElement('div'), extensions, content: content as any });
  // Per anchor in order: its class, and what each paragraph of its note says.
  const shape = (docJson: any) => {
    const section = (docJson.content as any[]).find((n) => n.type === 'noteSection');
    const out: { kind: string; marker: string[]; paragraphs: string[] }[] = [];
    let last: string | null = null;
    for (const n of section?.content ?? []) {
      const text = (n.content ?? []).map((c: any) => (c.type === 'hardBreak' ? '\n' : c.text ?? `<${c.type}>`)).join('');
      if (n.attrs.id !== last) out.push({ kind: n.attrs.kind, marker: [], paragraphs: [] });
      last = n.attrs.id;
      out[out.length - 1].marker.push(n.attrs.text);
      out[out.length - 1].paragraphs.push(text);
    }
    return out;
  };
  const marksOf = (docJson: any) => {
    const out: string[] = [];
    (function walk(n: any) {
      for (const m of n.marks ?? []) out.push(`${m.type}:${n.text}`);
      for (const c of n.content ?? []) walk(c);
    })((docJson.content as any[]).find((n) => n.type === 'noteSection'));
    return out;
  };

  // The mark hangs in its indent, stands in it, or takes the stock hang (no indent of its own).
  const FORMATS = [
    { textAlign: 'center', spaceBefore: 6, spaceAfter: 12, lineHeight: '1.5', indent: 1.27, indentFirst: -0.5, tabStops: '3l;6r.', keepNext: true },
    { indent: 1.27, indentFirst: 0, indentRight: 1, dir: 'rtl', textAlign: 'left', keepLines: true },
    { indent: 0, indentFirst: 0.75, lineHeight: '14pt', backgroundColor: '#FFFF00', borderTop: '1pt solid #FF0000', borderPadding: 2 },
    { textAlign: 'justify', spaceAfter: 4 },
  ];
  const formatted = (kind: string) => ({ type: 'doc', content: [
    { type: 'paragraph', content: [T('one'), ...FORMATS.map((_, i) => ({ type: 'noteRef', attrs: { id: `n${i}`, kind, text: '1' } }))] },
    { type: 'noteSection', content: FORMATS.flatMap((own, i) => [
      { type: 'note', attrs: { id: `n${i}`, kind, text: '1', ...own }, content: [T(`Note ${i}`)] },
      { type: 'note', attrs: { id: `n${i}`, kind, text: '', ...FORMATS[3 - i] }, content: [T('more')] },
    ]) },
  ] }) as any;
  const formatsOf = (docJson: any) => (docJson.content as any[]).find((n) => n.type === 'noteSection').content
    .map((n: any) => ({ own: noteParaAttrs(n.attrs), text: n.content[0].text }));
  for (const kind of ['footnote', 'endnote']) for (const [fmt, build, read] of [['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx]] as const) {
    it(`${fmt}: a ${kind}'s paragraphs keep their own format, over two saves and a cut and paste`, async () => {
      const want = formatsOf(formatted(kind));
      const back = read(await build(formatted(kind))).content as any;
      expect(formatsOf(back)).toEqual(want);
      const editor = open(back);
      editor.commands.setTextSelection({ from: 1, to: editor.state.doc.firstChild!.nodeSize - 1 });
      const slice = withNoteBodies(editor.state.selection.content(), editor.state.doc);
      editor.view.dispatch(editor.state.tr.deleteSelection());
      editor.view.dispatch(editor.state.tr.replaceSelection(slice));
      expect(formatsOf(editor.getJSON())).toEqual(want);
      expect(formatsOf(read(await build(editor.getJSON() as any)).content)).toEqual(want);
      editor.destroy();
    });
  }

  it('Enter opens a paragraph, Shift+Enter a line, Backspace and Delete join again', () => {
    const editor = open('<p>text</p>');
    editor.commands.setTextSelection(5);
    editor.commands.insertNote('footnote');
    editor.commands.insertContent('onetwo');
    editor.commands.setTextSelection(editor.state.selection.from - 3);
    expect(editor.commands.keyboardShortcut('Enter')).toBe(true);
    expect(shape(editor.getJSON())).toEqual([{ kind: 'footnote', marker: ['1', ''], paragraphs: ['one', 'two'] }]);
    editor.commands.keyboardShortcut('Shift-Enter');
    expect(shape(editor.getJSON())[0].paragraphs).toEqual(['one', '\ntwo']);
    editor.commands.deleteRange({ from: editor.state.selection.from - 1, to: editor.state.selection.from });
    // One anchor, still: the second paragraph is no note of its own.
    let refs = 0;
    editor.state.doc.descendants((n) => { if (n.type.name === 'noteRef') refs += 1; });
    expect(refs).toBe(1);
    editor.commands.keyboardShortcut('Backspace');
    expect(shape(editor.getJSON())).toEqual([{ kind: 'footnote', marker: ['1'], paragraphs: ['onetwo'] }]);
    editor.commands.keyboardShortcut('Enter');
    editor.commands.setTextSelection(editor.state.selection.from - 2);
    editor.commands.keyboardShortcut('Delete');
    expect(shape(editor.getJSON())[0].paragraphs).toEqual(['onetwo']);
    // The first paragraph stays put: nothing before it to join.
    editor.commands.setTextSelection(editor.state.selection.from - 3);
    const before = editor.getJSON();
    editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Backspace' })));
    expect(editor.getJSON()).toEqual(before);
    editor.destroy();
  });

  it('typing paragraphs while changes are recorded keeps every paragraph and the one anchor', async () => {
    setRecordChanges(true);
    try {
      const editor = open('<p>text</p>');
      editor.commands.setTextSelection(5);
      editor.commands.insertNote('footnote');
      editor.commands.insertContent('one');
      editor.commands.keyboardShortcut('Enter');
      editor.commands.insertContent('two');
      await new Promise((r) => setTimeout(r, 0));
      expect(shape(editor.getJSON())).toEqual([{ kind: 'footnote', marker: ['1', ''], paragraphs: ['one', 'two'] }]);
      editor.commands.setTextSelection(editor.state.selection.from - 3);
      // The key as the view gets it: TipTap's keyboardShortcut replays the steps without their meta.
      editor.view.someProp('handleKeyDown', (f) => f(editor.view, new KeyboardEvent('keydown', { key: 'Backspace' })));
      await new Promise((r) => setTimeout(r, 0));
      expect(shape(editor.getJSON())).toEqual([{ kind: 'footnote', marker: ['1'], paragraphs: ['onetwo'] }]);
      editor.destroy();
      await new Promise((r) => setTimeout(r, 0));
    } finally {
      setRecordChanges(false);
    }
  });

  for (const kind of ['footnote', 'endnote']) {
    const want = [
      { kind, marker: ['1', '', ''], paragraphs: ['First marked\nline', '', 'Third added'] },
      { kind, marker: [kind === 'endnote' ? 'ii' : '2'], paragraphs: ['Single'] },
    ];
    it(`loads, numbers and keeps a ${kind} of three paragraphs`, () => {
      const editor = open(twoParagraphs(kind));
      editor.commands.insertContentAt(1, 'x');
      const got = shape(editor.getJSON());
      expect(got.map((n) => n.paragraphs)).toEqual(want.map((n) => n.paragraphs));
      expect(got.map((n) => n.marker.slice(1))).toEqual([['', ''], []]);
      editor.destroy();
    });

    for (const [fmt, build, read] of [['ODT', buildOdt, importOdt], ['DOCX', buildDocx, importDocx]] as const) {
      it(`${fmt}: a ${kind} keeps its paragraphs, its comment and its recorded change`, async () => {
        const held = twoParagraphs(kind);
        // An empty paragraph closing the note is a line of it, too.
        held.content[2].content.push({ type: 'note', attrs: { id: 'b', kind, text: '' } });
        const back = read(await build(held)).content as any;
        expect(shape(back).map((n) => ({ kind: n.kind, paragraphs: n.paragraphs }))).toEqual([{ kind, paragraphs: want[0].paragraphs }, { kind, paragraphs: ['Single', ''] }]);
        expect(marksOf(back)).toEqual(expect.arrayContaining(['comment:marked', 'insertion:added']));
        // And once more: what was read is what is written.
        const again = read(await build(back)).content as any;
        expect(shape(again)).toEqual(shape(back));
      });
    }

    it(`a ${kind} of three paragraphs cut and pasted, here or elsewhere, keeps them`, () => {
      const editor = open(twoParagraphs(kind));
      const slice = () => editor.view.serializeForClipboard(editor.state.doc.slice(2, 6));
      const c = slice();
      editor.commands.deleteRange({ from: 2, to: 6 });
      expect(shape(editor.getJSON()).map((n) => n.paragraphs)).toEqual([['Single']]);
      let at = 0;
      editor.state.doc.descendants((n, pos) => { if (n.text === 'target') at = pos + n.nodeSize; });
      editor.commands.setTextSelection(at);
      editor.view.pasteHTML(c.dom.innerHTML, new Event('paste') as ClipboardEvent);
      expect(shape(editor.getJSON()).map((n) => n.paragraphs)).toEqual([['Single'], want[0].paragraphs]);
      // Pasted again beside itself, the copy is a note of its own with all three.
      editor.view.pasteHTML(c.dom.innerHTML, new Event('paste') as ClipboardEvent);
      expect(shape(editor.getJSON()).map((n) => n.paragraphs)).toEqual([['Single'], want[0].paragraphs, want[0].paragraphs]);
      const other = open('<p>elsewhere</p>');
      other.commands.setTextSelection(3);
      other.view.pasteHTML(c.dom.innerHTML, new Event('paste') as ClipboardEvent);
      expect(shape(other.getJSON()).map((n) => n.paragraphs)).toEqual([want[0].paragraphs]);
      other.destroy();
      editor.destroy();
    });
  }

  it('a copied anchor written before notes had paragraphs still brings its text', () => {
    const editor = open({ type: 'doc', content: [{ type: 'paragraph', content: [
      T('x'), { type: 'noteRef', attrs: { id: 'old', kind: 'footnote', body: JSON.stringify({ attrs: { kind: 'footnote' }, content: [T('kept')] }) } },
    ] }] });
    editor.commands.insertContentAt(1, 'y');
    expect(shape(editor.getJSON())).toEqual([{ kind: 'footnote', marker: ['1'], paragraphs: ['kept'] }]);
    editor.destroy();
  });

  it('jumps from the anchor to the note and back, converts one or all, and deletes', () => {
    const editor = open(twoParagraphs('footnote'));
    editor.commands.setTextSelection(4);
    expect(editor.commands.toggleNoteFocus()).toBe(true);
    expect(editor.state.selection.$from.parent.attrs.id).toBe('a');
    expect(editor.commands.toggleNoteFocus()).toBe(true);
    expect(editor.state.selection.from).toBe(5);
    expect(editor.state.selection.$from.nodeBefore?.type.name).toBe('noteRef');

    // One note: the anchor and all three paragraphs change class, the other note counts on alone.
    editor.commands.convertNote();
    expect(shape(editor.getJSON()).map((n) => [n.kind, n.marker[0], n.paragraphs.length])).toEqual([['endnote', 'i', 3], ['footnote', '1', 1]]);
    const kinds = () => {
      const out: string[] = [];
      editor.state.doc.descendants((n) => { if (n.type.name === 'noteRef') out.push(`${n.attrs.kind}:${n.attrs.text}`); });
      return out;
    };
    expect(kinds()).toEqual(['endnote:i', 'footnote:1']);
    editor.commands.convertNote({ all: 'footnote' });
    expect(kinds()).toEqual(['endnote:i', 'endnote:ii']);
    editor.commands.convertNote({ all: 'endnote' });
    expect(kinds()).toEqual(['footnote:1', 'footnote:2']);

    // A mark of its own replaces the number on both sides and takes none from the count.
    expect(editor.commands.setNoteLabel('†', 'a')).toBe(true);
    expect(kinds()).toEqual(['footnote:†', 'footnote:1']);
    editor.commands.setNoteLabel('', 'a');
    expect(kinds()).toEqual(['footnote:1', 'footnote:2']);

    // From inside the note: it goes with its anchor, and the caret comes back to the text.
    editor.commands.goToNote('a');
    expect(editor.commands.deleteNote()).toBe(true);
    expect(kinds()).toEqual(['footnote:1']);
    expect(shape(editor.getJSON()).map((n) => n.paragraphs)).toEqual([['Single']]);
    expect(editor.state.selection.$from.parent.type.name).toBe('paragraph');
    editor.destroy();
  });
});

// A note number format or a place the editor does not offer rides along until the user picks one.
it('carries a DOCX file\'s own note number format and position', async () => {
  const custom = '<mc:AlternateContent><mc:Choice Requires="w14"><w:numFmt w:val="custom" w:format="001, 002, 003, ..."/></mc:Choice><mc:Fallback><w:numFmt w:val="decimal"/></mc:Fallback></mc:AlternateContent>';
  const settings = `<w:footnotePr><w:pos w:val="beneathText"/>${custom}</w:footnotePr><w:endnotePr><w:pos w:val="sectEnd"/><w:numFmt w:val="decimalZero"/></w:endnotePr>`;
  const read = (bytes: Uint8Array) => (importDocx(bytes) as any).notes as NoteSettings;
  const save = async (notes: NoteSettings) => {
    const bytes = await (buildDocx as any)({ type: 'doc', content: [{ type: 'paragraph' }] }, ...Array(9).fill(undefined), notes);
    if (hasXmllint) expect(validateDocx(unzipSync(bytes)).join('\n\n')).toBe('');
    return { bytes, xml: strFromU8(unzipSync(bytes)['word/settings.xml']) };
  };
  const first = read(docxOf('<w:p/>', { settings }));
  expect([first.footnote.numFormat, first.endnote.numFormat]).toEqual(['1', '01, 02, 03, ...']);
  const { bytes, xml } = await save(clampNoteSettings(JSON.parse(JSON.stringify(first))));
  expect(xml).toContain(custom);
  expect(read(bytes)).toEqual(first);
  const picked = await save({ ...first, footnote: { ...first.footnote, numFormat: 'a', position: 'document' } });
  expect(picked.xml).toContain('<w:footnotePr><w:pos w:val="docEnd"/><w:numFmt w:val="lowerLetter"/>');
  const crafted = clampNoteSettings({ footnote: { docxFormat: '<w:numFmt w:val="custom" w:format="file:///etc"/>', docxPos: '"/>' } });
  expect(crafted).toEqual(DEFAULT_NOTE_SETTINGS);
});

// Word sets the separator as the paragraph it is, a file from an Arabic or Hebrew Word with
// a right-to-left default style at the right.
it('takes the side of a DOCX separator from its paragraph, and writes it back', async () => {
  const text = [{ type: 'text', text: 'x' }];
  const body = { type: 'doc', content: [
    { type: 'paragraph', content: [...text, { type: 'noteRef', attrs: { id: 'f', kind: 'footnote' } }] },
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'f', kind: 'footnote' }, content: text }] },
  ] };
  const read = (bytes: Uint8Array) => (importDocx(bytes) as any).notes.separator.align as string;
  const save = (align: 'left' | 'center' | 'right'): Promise<Uint8Array> =>
    (buildDocx as any)(body, ...Array(9).fill(undefined), { ...DEFAULT_NOTE_SETTINGS, separator: { ...DEFAULT_NOTE_SETTINGS.separator, align } });
  for (const align of ['left', 'center', 'right'] as const) {
    const out = await save(align);
    expect(read(out)).toBe(align);
    if (hasXmllint) expect(validateDocx(unzipSync(out)).join('\n\n')).toBe('');
  }
  const files = unzipSync(await save('left')), sides: Record<string, string> = {};
  const stock = { notes: strFromU8(files['word/footnotes.xml']), styles: strFromU8(files['word/styles.xml']) };
  const entry = /(w:type="separator"[^>]*><w:p><w:pPr>)(<w:spacing[^>]*>)/;
  for (const [name, bidi, jc, base] of [['own', '<w:bidi/>', '', ''], ['style', '', '', '<w:bidi/>'], ['off', '<w:bidi w:val="0"/>', '', '<w:bidi/>'],
    ['trailing', '<w:bidi/>', '<w:jc w:val="right"/>', ''], ['centre', '', '<w:jc w:val="center"/>', '<w:bidi/>']]) {
    files['word/footnotes.xml'] = strToU8(stock.notes.replace(entry, `$1${bidi}$2${jc}`));
    files['word/styles.xml'] = strToU8(stock.styles.replace('<w:pPrDefault><w:pPr>', `$&${base}`));
    sides[name] = read(zipSync(files));
  }
  expect(sides).toEqual({ own: 'right', style: 'right', off: 'left', trailing: 'left', centre: 'center' });
});

it('keeps a separator that a DOCX left empty without its rule', async () => {
  const text = [{ type: 'text', text: 'x' }], kinds = ['footnote', 'endnote'] as const;
  const body = { type: 'doc', content: [
    { type: 'paragraph', content: [...text, ...kinds.map((kind) => ({ type: 'noteRef', attrs: { id: kind, kind } }))] },
    { type: 'noteSection', content: kinds.map((kind) => ({ type: 'note', attrs: { id: kind, kind }, content: text })) },
  ] };
  const save = (notes: NoteSettings): Promise<Uint8Array> => (buildDocx as any)(body, ...Array(9).fill(undefined), notes);
  const read = (bytes: Uint8Array) => (importDocx(bytes) as any).notes as NoteSettings;
  const stock = await save({ ...DEFAULT_NOTE_SETTINGS, endnote: { ...DEFAULT_NOTE_SETTINGS.endnote, runOn: true } });
  const plain = read(stock);
  expect([plain.separator.relWidthPercent, plain.footnote.bareContinuation, plain.endnote.bareSeparator, plain.endnote.bareContinuation]).toEqual([25, undefined, undefined, undefined]);
  // Each of the four taken out alone, as Word leaves an empty paragraph.
  for (const kind of kinds) for (const mark of ['separator', 'continuationSeparator']) {
    const files = unzipSync(stock), path = `word/${kind}s.xml`, xml = strFromU8(files[path]);
    expect(xml).toContain(`<w:${mark}/>`);
    files[path] = strToU8(xml.replace(`<w:${mark}/>`, ''));
    const notes = read(zipSync(files)), own = kind === 'footnote' && mark === 'separator';
    expect(notes).toEqual(own ? { ...plain, separator: { ...plain.separator, relWidthPercent: 0 } }
      : { ...plain, [kind]: { ...plain[kind], [mark === 'separator' ? 'bareSeparator' : 'bareContinuation']: true } });
    const again = await save(clampNoteSettings(JSON.parse(JSON.stringify(notes))));
    if (hasXmllint) expect(validateDocx(unzipSync(again)).join('\n\n')).toBe('');
    expect(strFromU8(unzipSync(again)[path])).not.toContain(`<w:${mark}/>`);
    expect(read(again)).toEqual(notes);
  }
});

// A DOCX note whose file names no indent stands at the margin; the stock hang belongs to the
// notes that name one, or that this editor made.
describe('the indent of a DOCX note', () => {
  const NORMAL = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>';
  const styled = (size: number, ppr = '') => `${NORMAL}<w:style w:type="paragraph" w:styleId="NT"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr>${ppr}</w:pPr><w:rPr><w:sz w:val="${size}"/></w:rPr></w:style>`;
  const HANG = '<w:ind w:left="340" w:hanging="340"/>', AT = '<w:pPr><w:pStyle w:val="NT"/></w:pPr>', MARGIN = { indent: 0, indentFirst: 0 };
  it.each<[string, string, string, object]>([
    ['a style without one', styled(18), AT, MARGIN],
    ['a 10pt style without one', styled(20), AT, MARGIN],
    ['no style', NORMAL, '', MARGIN],
    ['a hang of its own', styled(18), `<w:pPr><w:pStyle w:val="NT"/>${HANG}</w:pPr>`, { indent: 0.6, indentFirst: -0.6 }],
    ['a hanging 10pt style', styled(20, HANG), AT, {}],
    ['a style with another indent', styled(18, '<w:ind w:left="567"/>'), AT, {}],
  ])('%s', async (name, styles, ppr, want) => {
    const ref = '<w:p><w:r><w:t>x</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>';
    const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const read = importDocx(docxOf(ref, { styles, files: { 'word/footnotes.xml': `<w:footnotes ${ns}><w:footnote w:id="2"><w:p>${ppr}<w:r><w:footnoteRef/></w:r><w:r><w:t xml:space="preserve"> Note</w:t></w:r></w:p></w:footnote></w:footnotes>` } })) as any;
    const own = (docJson: any) => noteParaAttrs(docJson.content.at(-1).content[0].attrs);
    expect(own(read.content)).toEqual(want);
    const args = [undefined, 'portrait', undefined, null, 'A4', read.styles] as const;
    const saved = await buildDocx(read.content, ...args);
    expect(own(importDocx(saved).content)).toEqual(want);
    if (want === MARGIN) {
      const files = unzipSync(saved);
      expect(strFromU8(files['word/footnotes.xml'])).not.toContain('<w:ind ');
      expect(own(importOdt(await buildOdt(read.content, ...args)).content)).toEqual(want);
    }
  });
});

it('a note in a style without an indent keeps the hang it is drawn with, in either format', async () => {
  const note = (id: string, styleName: string) => ({ type: 'note', attrs: { id, kind: 'footnote', text: '1', styleName }, content: [{ type: 'text', text: 'Note' }] });
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: ['a', 'b'].map((id) => ({ type: 'noteRef', attrs: { id, kind: 'footnote', text: '1' } })) },
    { type: 'noteSection', content: [note('a', 'Standard'), note('b', 'Quotations')] },
  ] } as never;
  const args = [undefined, 'portrait', undefined, null, 'A4', builtinStyleSheet()] as const;
  const own = (content: any) => content.content.at(-1).content.map((n: any) => noteParaAttrs(n.attrs));
  // Quotations names an indent of its own, which stands.
  for (const back of [importOdt(await buildOdt(doc, ...args)), importDocx(await buildDocx(doc, ...args))])
    expect(own(back.content)).toEqual([{ indent: 0.6, indentFirst: -0.6 }, {}]);
  // So does one whose style the document does not list.
  const { Standard: _, ...paragraph } = args[5].paragraph;
  const bare = [...args.slice(0, 5), { ...args[5], paragraph }] as unknown as typeof args;
  for (const back of [importOdt(await buildOdt(doc, ...bare)), importDocx(await buildDocx(doc, ...bare))])
    expect(own(back.content)[0]).toEqual({ indent: 0.6, indentFirst: -0.6 });
});

it("a file's own note styles are the only ones of their name, for its notes and new ones", async () => {
  const st = (type: string, id: string, name: string, props: string) => `<w:style w:type="${type}" w:styleId="${id}"><w:name w:val="${name}"/>${props}</w:style>`;
  const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + ['Footnote', 'Endnote'].map((n) => st('paragraph', `${n}Text`, `${n.toLowerCase()} text`, '<w:basedOn w:val="Normal"/><w:rPr><w:sz w:val="18"/></w:rPr>')
      + st('character', `${n}Reference`, `${n.toLowerCase()} reference`, '<w:rPr><w:b/><w:vertAlign w:val="superscript"/></w:rPr>')).join('')
    + st('paragraph', 'ListParagraph', 'List Paragraph', '<w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="720"/></w:pPr>')
    + st('character', 'Hyperlink', 'Hyperlink', '<w:rPr><w:i/></w:rPr>');
  const kinds = ['footnote', 'endnote'] as const;
  const body = `<w:p><w:pPr><w:pStyle w:val="ListParagraph"/></w:pPr><w:r><w:t>x</w:t></w:r>${kinds.map((k) => `<w:r><w:rPr><w:rStyle w:val="${k === 'footnote' ? 'Foot' : 'End'}noteReference"/></w:rPr><w:${k}Reference w:id="2"/></w:r>`).join('')}<w:r><w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr><w:t>y</w:t></w:r></w:p>`;
  const part = (k: string) => `<w:${k}s xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:${k} w:id="2"><w:p><w:pPr><w:pStyle w:val="${k === 'footnote' ? 'Foot' : 'End'}noteText"/></w:pPr><w:r><w:t>Old</w:t></w:r></w:p></w:${k}></w:${k}s>`;
  const read = importDocx(docxOf(body, { styles, files: Object.fromEntries(kinds.map((k) => [`word/${k}s.xml`, part(k)])) }));
  setStyleSheet(read.styles);
  const editor = new Editor({ element: document.createElement('div'), extensions, content: read.content as never });
  for (const kind of kinds) { editor.commands.setTextSelection(1); editor.commands.insertNote(kind); }
  // On the page, too, a new note looks as the file's do.
  expect((editor.getJSON() as any).content.at(-1).content.map((n: any) => n.attrs.styleName).sort()).toEqual(['endnote text', 'endnote text', 'footnote text', 'footnote text']);
  const saved = unzipSync(await buildDocx(editor.getJSON() as never, undefined, 'portrait', undefined, null, 'A4', read.styles));
  editor.destroy();
  setStyleSheet(builtinStyleSheet());
  const all = strFromU8(saved['word/styles.xml']).match(/<w:style [\s\S]*?<\/w:style>/g)!;
  const of = (re: RegExp) => all.map((s) => re.exec(s)?.[1] ?? '');
  const ids = of(/w:styleId="([^"]*)"/), names = of(/<w:name w:val="([^"]*)"/).map((n) => n.toLowerCase());
  expect(new Set(ids).size).toBe(ids.length);
  expect(new Set(names).size).toBe(names.length);
  for (const kind of kinds) {
    const xml = strFromU8(saved[`word/${kind}s.xml`]);
    const used = [...xml.matchAll(/<w:pStyle w:val="([^"]*)"/g)].map((m) => m[1]).slice(-2);
    expect(used[0]).toBe(used[1]);
    expect(all[ids.indexOf(used[0])]).toMatch(/<w:sz w:val="18"\/>/);
  }
  const text = Object.entries(saved).filter(([p]) => /^word\/[^/]+\.xml$/.test(p)).map(([, d]) => strFromU8(d)).join('');
  // Every style named by a paragraph, a run or another style is there.
  for (const m of text.matchAll(/<w:(?:pStyle|rStyle|link|next) w:val="([^"]*)"/g)) expect(ids).toContain(m[1]);
  expect(all[ids.indexOf('ListParagraph')]).toContain('="720"');
  expect(all[ids.indexOf('Hyperlink')]).toContain('<w:i/>');
});

// A style that looks like the word processors' own note style but names a language.
describe('the language of a note style', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const odt = () => importOdt(zipSync({
    'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles><style:default-style style:family="paragraph"><style:text-properties fo:font-size="12pt" fo:language="en" fo:country="US"/></style:default-style>
      <style:style style:name="Standard" style:family="paragraph"/><style:style style:name="Footnote" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-left="0.6cm" fo:text-indent="-0.6cm"/><style:text-properties fo:font-size="10pt" fo:language="fr" fo:country="FR"/></style:style></office:styles></office:document-styles>`),
    'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text><text:p text:style-name="Standard">Body<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body><text:p text:style-name="Footnote">note</text:p></text:note-body></text:note></text:p></office:text></office:body></office:document-content>`),
  }));
  const docx = () => importDocx(docxOf('<w:p><w:r><w:t>Body</w:t></w:r><w:r><w:footnoteReference w:id="2"/></w:r></w:p>', {
    styles: '<w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + '<w:style w:type="paragraph" w:styleId="FootnoteText"><w:name w:val="footnote text"/><w:basedOn w:val="Normal"/><w:pPr><w:ind w:left="340" w:hanging="340"/></w:pPr><w:rPr><w:sz w:val="20"/><w:lang w:val="fr-FR"/></w:rPr></w:style>',
    files: { 'word/footnotes.xml': '<w:footnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:footnote w:id="2"><w:p><w:pPr><w:pStyle w:val="FootnoteText"/></w:pPr><w:r><w:footnoteRef/></w:r><w:r><w:t>note</w:t></w:r></w:p></w:footnote></w:footnotes>' },
  }));
  const langOf = (r: any) => {
    const note = r.content.content.find((n: any) => n.type === 'noteSection').content[0];
    return note.content[0].marks?.find((m: any) => m.type === 'textStyle')?.attrs.lang ?? r.styles.paragraph[note.attrs.styleName]?.text.lang;
  };
  it.each([['ODT', odt], ['DOCX', docx]] as const)('reaches the note from %s and stays in both formats', async (_name, read) => {
    const r = read() as any;
    expect(langOf(r)).toBe('fr-FR');
    const args = [undefined, undefined, undefined, { language: 'en', country: 'US' }, 'A4', r.styles] as const;
    expect(langOf(importOdt(await buildOdt(r.content, ...args)))).toBe('fr-FR');
    expect(langOf(importDocx(await buildDocx(r.content, ...args)))).toBe('fr-FR');
  });
});

// How a note's lines part at a page end comes from its style, one that looks like the stock one too.
describe('a note style without widow control, or keeping its lines together', () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const odt = (flow: string) => importOdt(zipSync({
    'styles.xml': strToU8(`<office:document-styles ${NS}><office:styles><style:default-style style:family="paragraph"><style:paragraph-properties fo:orphans="2" fo:widows="2"/><style:text-properties fo:font-size="12pt"/></style:default-style>
      <style:style style:name="Standard" style:family="paragraph"/><style:style style:name="Endnote" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:margin-left="0.6cm" fo:text-indent="-0.6cm" ${flow}/><style:text-properties fo:font-size="10pt"/></style:style></office:styles></office:document-styles>`),
    'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text><text:p text:style-name="Standard">Body<text:note text:id="n1" text:note-class="endnote"><text:note-citation>1</text:note-citation><text:note-body><text:p text:style-name="Endnote">note</text:p></text:note-body></text:note></text:p></office:text></office:body></office:document-content>`),
  }));
  const docx = (flow: string) => importDocx(docxOf('<w:p><w:r><w:t>Body</w:t></w:r><w:r><w:endnoteReference w:id="2"/></w:r></w:p>', {
    styles: '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
      + `<w:style w:type="paragraph" w:styleId="EndnoteText"><w:name w:val="endnote text"/><w:basedOn w:val="Normal"/><w:pPr>${flow}<w:ind w:left="340" w:hanging="340"/></w:pPr><w:rPr><w:sz w:val="20"/></w:rPr></w:style>`,
    files: { 'word/endnotes.xml': '<w:endnotes xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:endnote w:id="2"><w:p><w:pPr><w:pStyle w:val="EndnoteText"/></w:pPr><w:r><w:endnoteRef/></w:r><w:r><w:t>note</w:t></w:r></w:p></w:endnote></w:endnotes>' },
  }));
  const flowOf = (r: any) => {
    const { attrs } = r.content.content.find((n: any) => n.type === 'noteSection').content[0], para = r.styles.paragraph[attrs.styleName]?.para ?? {};
    return [attrs.widowControl ?? para.widowControl ?? null, attrs.keepLines ?? para.keepLines ?? null];
  };
  it.each([
    ['ODT', () => odt('fo:orphans="0" fo:widows="0"'), [false, false]], ['DOCX', () => docx('<w:widowControl w:val="0"/>'), [false, false]],
    ['ODT, kept', () => odt('fo:keep-together="always"'), [true, true]], ['DOCX, kept', () => docx('<w:keepLines/>'), [true, true]],
  ] as const)('reaches the note from %s and stays in both formats', async (_name, read, want) => {
    const r = read() as any, falsy = ([a, b]: any[]) => [a ?? true, b ?? false];
    expect(falsy(flowOf(r))).toEqual(want);
    const args = [undefined, undefined, undefined, { language: 'en', country: 'US' }, 'A4', r.styles] as const;
    expect(falsy(flowOf(importOdt(await buildOdt(r.content, ...args))))).toEqual(want);
    expect(falsy(flowOf(importDocx(await buildDocx(r.content, ...args))))).toEqual(want);
  });
});

// The notes are the last thing in the editable area, where the browser looks for its end.
// LibreOffice's ContinuousEndnotes; its own new documents say false, and absent it opens a page (probed).
describe('where the endnotes stand', () => {
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'noteRef', attrs: { id: 'n1', kind: 'endnote', text: 'i' } }] },
    { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind: 'endnote', text: 'i' }, content: [{ type: 'text', text: 'note' }] }] },
  ] };
  const odt = (runOn?: true) => buildOdt(doc, undefined, undefined, undefined, null, 'A4', builtinStyleSheet(), undefined, undefined, undefined,
    clampNoteSettings({ endnote: { ...DEFAULT_NOTE_SETTINGS.endnote, runOn } }));
  const withFlag = (bytes: Uint8Array, flag: string) => {
    const files = unzipSync(bytes);
    files['settings.xml'] = strToU8(strFromU8(files['settings.xml']).replace(/<config:config-item config:name="ContinuousEndnotes".*?<\/config:config-item>/, flag));
    return zipSync(files);
  };

  it('is a page of their own unless the ODT says otherwise, and comes back from it', async () => {
    expect(DEFAULT_NOTE_SETTINGS.endnote.runOn).toBeUndefined();
    const [own, below] = [await odt(), await odt(true)];
    expect(strFromU8(unzipSync(own)['settings.xml'])).toContain('config:name="ContinuousEndnotes" config:type="boolean">false<');
    expect(strFromU8(unzipSync(below)['settings.xml'])).toContain('config:name="ContinuousEndnotes" config:type="boolean">true<');
    expect(importOdt(own).notes.endnote).toEqual(DEFAULT_NOTE_SETTINGS.endnote);
    expect(importOdt(below).notes.endnote.runOn).toBe(true);
    expect(importOdt(withFlag(below, '')).notes.endnote.runOn).toBeUndefined();
  });

  it('is below the text in a DOCX, which has no page of their own', async () => {
    expect(importDocx(await buildDocx(doc)).notes.endnote.runOn).toBe(true);
    expect(importDocx(docxOf('<w:p><w:r><w:t>x</w:t></w:r></w:p>')).notes.endnote.runOn).toBe(true);
    expect(clampNoteSettings({ footnote: { runOn: true }, endnote: { runOn: 'yes' } })).toEqual(DEFAULT_NOTE_SETTINGS);
  });
});

describe('the document end key', () => {
  it.each(['', 'MacIntel'])('stays in the text, and in a note leaves the caret to the browser (platform "%s")', (platform) => {
    const was = Object.getOwnPropertyDescriptor(navigator, 'platform');
    Object.defineProperty(navigator, 'platform', { value: platform, configurable: true });
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<p>One</p><p>Two</p>' });
    try {
      editor.commands.setTextSelection(9);
      editor.commands.insertNote('footnote');
      editor.commands.insertContent('note');
      const press = (shiftKey = false) => {
        const init = platform ? { key: 'ArrowDown', metaKey: true } : { key: 'End', ctrlKey: true };
        const event = new KeyboardEvent('keydown', { ...init, shiftKey, bubbles: true, cancelable: true });
        editor.view.dom.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(press()).toBe(false);
      editor.commands.setTextSelection(2);
      expect(press()).toBe(true);
      expect(editor.state.selection.$head.parent.textContent).toBe('Two');
      expect(editor.state.selection.$head.parentOffset).toBe(editor.state.selection.$head.parent.content.size);
      editor.commands.setTextSelection(2);
      press(true);
      expect(editor.state.selection.anchor).toBe(2);
      expect(editor.state.selection.$head.parent.textContent).toBe('Two');
    } finally {
      editor.destroy();
      if (was) Object.defineProperty(navigator, 'platform', was); else delete (navigator as any).platform;
    }
  });
});

// A formatted anchor holds the whole note in its span in ODT.
it.each(['footnote', 'endnote'] as const)('a %s with a formatted anchor keeps the look of its first formatted run', async (kind) => {
  const sheet = builtinStyleSheet();
  sheet.character.Menu = { name: 'Menu', parent: null, next: null, para: {}, text: { bold: true } } as never;
  const marked = (text: string, ...marks: object[]) => ({ type: 'text', text, marks });
  const menu = { type: 'charStyle', attrs: { name: 'Menu' } }, wavy = { type: 'underline', attrs: { style: 'wavy' } };
  for (const [name, mark] of Object.entries({ charStyle: menu, underline: wavy })) for (const anchor of [[], [{ type: 'bold' }], [menu]]) {
    const doc = { type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'x' }, { type: 'noteRef', attrs: { id: 'n1', kind }, marks: anchor }] },
      { type: 'noteSection', content: [{ type: 'note', attrs: { id: 'n1', kind }, content: [{ type: 'text', text: 'see ' }, marked('File', mark), { type: 'text', text: ' and ' }, marked('Edit', mark)] }] },
    ] };
    const m = undefined;
    for (const back of [await importOdt(await buildOdt(doc, m, m, m, m, m, sheet)), await importDocx(await buildDocx(doc, m, m, m, m, m, sheet))]) {
      const body = back.content.content!.flatMap((n) => (n.type === 'noteSection' ? n.content![0].content! : []));
      const found = body.filter((n) => n.marks?.some((k) => k.type === name)).map((n) => [n.text, n.marks!.length]);
      expect(found, `${name}, anchor ${JSON.stringify(anchor)}`).toEqual([['File', 1], ['Edit', 1]]);
    }
  }
});
