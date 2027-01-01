// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, Node as PMNode } from '@tiptap/pm/model';
import { headingNumbers } from '../../src/lib/editor/extensions/outline';
import { decimalOutline } from '../../src/lib/styles/outlineNumbering';
import { extensions } from '../../src/lib/editor/extensions';
import { formatLosses } from '../../src/lib/export/formatLosses';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import { noteParaAttrs } from '../../src/lib/utils/noteParagraph';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import en from '../../src/lib/i18n/locales/en';
import { EMPTY_HF_SET, type HfSet } from '../../src/lib/storage/headerFooter';
import { docNameOfFile } from '../../src/lib/storage/documentName';

const schema = getSchema(extensions);
const bytes = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const HEAD = '{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0\\froman\\fcharset0 Times New Roman;}{\\f1\\fswiss\\fcharset0 Arial;}{\\f2\\fnil\\fcharset128 MS Mincho;}{\\f3\\fnil\\fcharset2 Symbol;}}'
  + '{\\colortbl;\\red255\\green0\\blue0;\\red255\\green255\\blue0;\\red0\\green0\\blue255;}';
const read = (body: string, head = HEAD) => {
  const result = importRtf(bytes(`${head}${body}}`));
  const doc = schema.nodeFromJSON(result.content);
  doc.check();
  return { doc, result };
};
const marksOf = (n: PMNode | null | undefined) => (n?.marks ?? []).map((m) => (m.type.name === 'textStyle' ? `textStyle${JSON.stringify(m.attrs, Object.keys(m.attrs).filter((k) => m.attrs[k] != null))}` : m.type.name)).sort();
const runs = (doc: PMNode) => {
  const out: [string, string[]][] = [];
  doc.descendants((n) => { if (n.isText) out.push([n.text!, marksOf(n)]); return true; });
  return out;
};
// Every block as type:text, nested lists and tables as paths, for comparing documents.
const outline = (doc: PMNode): string[] => {
  const out: string[] = [];
  const walk = (n: PMNode, path: string) => n.forEach((c) => {
    const p = `${path}/${c.type.name}${c.type.name === 'heading' ? c.attrs.level : ''}`;
    if (c.isTextblock) out.push(`${p}:${c.textContent}`);
    else walk(c, p);
  });
  walk(doc, 'doc');
  return out;
};

const boxesOf = (doc: PMNode) => {
  const out: PMNode[] = [];
  doc.descendants((n) => { if (n.type.name === 'textBox') out.push(n); return true; });
  return out;
};
const linesOf = (box: PMNode) => { const out: string[] = []; box.descendants((n) => { if (n.isTextblock) out.push(n.textContent); return true; }); return out; };
const count = (s: string, w: string) => s.split(w).length - 1;

it('keeps the columns of a table whose note holds a table', () => {
  const { doc } = read('\\trowd\\cellx1500\\cellx6000\\pard\\intbl a{\\footnote \\pard n\\par\\trowd\\cellx4000\\pard\\intbl in\\cell\\row\\pard end}\\cell b\\cell\\row\\pard z\\par');
  const widths: number[] = [];
  doc.descendants((n) => { if (n.type.name === 'tableCell') widths.push(...n.attrs.colwidth); return true; });
  expect(widths).toEqual([100, 300]);
});

describe('text boxes', () => {
  const sp = (n: string, v: string | number) => `{\\sp{\\sn ${n}}{\\sv ${v}}}`;
  const place = '\\shpleft567\\shptop284\\shpright3402\\shpbottom1418\\shpbxcolumn\\shpbypara\\shpwr2\\shpwrk1';
  // As Word writes one: the shape, and the same text again for readers without shapes.
  const word = (text: string, props = sp('shapeType', 202)) => `{\\shp{\\*\\shpinst${place}${props}{\\shptxt \\pard\\plain ${text}\\par}}`
    + `{\\shprslt{\\*\\do\\dobxcolumn\\dobypara\\dptxbx{\\dptxbxtext\\pard\\plain ${text}\\par}\\dpx567\\dpy284\\dpxsize2835\\dpysize1134}}}`;

  it('keeps the text once, with the size, place and look', () => {
    const { doc, result } = read(`\\pard a ${word('Boxed {\\b text}\\par second', sp('shapeType', 202) + sp('fillColor', 65535) + sp('lineColor', 255) + sp('lineWidth', 25400) + sp('dxTextLeft', 0) + sp('anchorText', 1))}b\\par`);
    expect(count(doc.textContent, 'Boxed')).toBe(1);
    const [box] = boxesOf(doc);
    expect(linesOf(box)).toEqual(['Boxed text', 'second']);
    expect(box.attrs).toMatchObject({ width: 189, height: 76, wrap: 'right', wrapOffset: 1, wrapOffsetY: 0.5, fillColor: '#FFFF00', strokeColor: '#FF0000', strokeWidthPt: 2, paddingCm: 0, textVAlign: 'middle' });
    expect(result.warnings).toEqual([]);
  });

  it('reads one in a cell, a header, a note, another box and a Word 6 drawing', () => {
    const cell = read(`\\trowd\\cellx3000\\cellx6000\\pard\\intbl a${word('\\intbl incell')}\\cell b\\cell\\row\\pard after\\par`).doc;
    expect(outline(cell)).toEqual(['doc/table/tableRow/tableCell/paragraph:aincell', 'doc/table/tableRow/tableCell/paragraph:b', 'doc/paragraph:after']);
    expect(boxesOf(cell)[0].firstChild!.type.name).toBe('paragraph');
    const head = read(`{\\header\\pard h${word('inheader')}\\par}\\pard x\\par`).result;
    expect(count(JSON.stringify(head.header), 'inheader')).toBe(1);
    const note = read(`\\pard x{\\footnote n${word('innote')}}\\par`).doc;
    expect(count(note.textContent, 'innote')).toBe(1);
    const nested = read(`\\pard x${word(`outer ${word('inner')}rest`)}\\par`);
    expect(boxesOf(nested.doc).map(linesOf)).toEqual([['outer ', 'inner', 'rest']]);
    expect(nested.result.warnings).toEqual([en.importWarn.textBoxFlattened]);
    const old = read('\\pard x{\\*\\do\\dobxcolumn\\dobypara\\dptxbx\\dptxbxmar72{\\dptxbxtext\\pard old\\par}\\dpx567\\dpy284\\dpxsize2835\\dpysize1134}\\par').doc;
    expect(boxesOf(old).map((b) => [linesOf(b), b.attrs.width, b.attrs.wrapOffset])).toEqual([[['old'], 189, 1]]);
  });

  it('reads the boxes of a group at their places', () => {
    const member = (l: number, t: string) => `{\\shp{\\*\\shpinst${sp('relLeft', l)}${sp('relTop', 0)}${sp('relRight', l + 100)}${sp('relBottom', 50)}${sp('shapeType', 1)}{\\shptxt ${t}\\par}}}`;
    const { doc, result } = read(`\\pard x{\\shpgrp{\\*\\shpinst\\shpleft567\\shptop0\\shpright3567\\shpbottom750\\shpbxcolumn\\shpbypara\\shpwr3${sp('groupLeft', 1000)}${sp('groupTop', 0)}${sp('groupRight', 1200)}${sp('groupBottom', 50)}`
      + `${member(1000, 'one')}${member(1100, 'two')}{\\shp{\\*\\shpinst${sp('shapeType', 20)}}}}{\\shprslt{\\*\\do\\dpgroup{\\dptxbxtext one}}}}y\\par`);
    expect(boxesOf(doc).map((b) => [linesOf(b), b.attrs.width, b.attrs.height, b.attrs.wrapOffset])).toEqual([[['one'], 100, 50, 1], [['two'], 100, 50, 3.65]]);
    expect(doc.lastChild!.lastChild!.text).toBe('y');
    expect(result.warnings).toEqual([en.importWarn.drawingsRemoved]);
  });

  it('keeps text a shape states as a property', () => {
    const { doc } = read(`\\pard x{\\shp{\\*\\shpinst${place}${sp('shapeType', 3)}${sp('gtextUNICODE', 'dr\\u228\\\'e4wn\\uc0 \\u-10179\\uc1 \\u-8638\\\'3fok')}}}\\par`);
    expect(boxesOf(doc).map((b) => [b.attrs.shapeKind, linesOf(b)])).toEqual([['ellipse', ['dr\u00e4wn\u{1f642}ok']]]);
  });

  it('gives back what this export wrote', () => {
    const p = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });
    const at = { wrap: 'right', wrapOffset: 8, wrapOffsetY: 1, width: 200, height: 100, strokeWidthPt: 1.5 };
    const boxes = [
      { ...at, fillColor: '#FFEE00', strokeColor: '#112233', paddingCm: 0.3 }, { ...at, shapeKind: 'ellipse', wrap: 'left', rotation: 30 }, { ...at, shapeKind: 'star5', strokeDash: 'dash', textVAlign: 'middle' },
      { ...at, wrap: 'topBottom', wrapOffset: null, wrapAlign: 'center', fillColor: null, strokeColor: null, strokeWidthPt: 1 }, { ...at, wrap: 'through', wrapFromPage: true, textVertical: 'up' },
    ];
    const doc = schema.nodeFromJSON({ type: 'doc', content: boxes.map((attrs, i) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs, content: [p(`word${i}`), p('more')] }, { type: 'text', text: `t${i}` }] })) });
    const result = importRtf(new TextEncoder().encode(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' })));
    const back = schema.nodeFromJSON(result.content);
    back.check();
    expect(boxesOf(back).map((b, i) => Object.fromEntries(Object.keys(boxes[i]).map((k) => [k, b.attrs[k]])))).toEqual(boxes);
    expect(boxesOf(back).map(linesOf)).toEqual(boxes.map((_, i) => [`word${i}`, 'more']));
    expect(back.textContent).toBe(doc.textContent);
    expect(result.warnings).toEqual([]);
  });

  it('writes automatic text on a dark drawn shape white, and gives it back automatic', () => {
    const run = (text: string, ...marks: unknown[]) => ({ type: 'text', text, marks });
    const paras = (fill: string | null) => [{ type: 'paragraph', content: [run('auto'), run('bold', { type: 'bold' }), run('own', { type: 'textStyle', attrs: { color: '#FFFFFF' } }), run('marked', { type: 'highlight', attrs: { color: '#FFFF00' } })] },
      { type: 'paragraph', attrs: { backgroundColor: fill }, content: [run('shaded')] }];
    const doc = schema.nodeFromJSON({ type: 'doc', content: ['#1F3864', '#FFEE00'].map((fillColor) => ({ type: 'paragraph', content: [{ type: 'textBox', attrs: { shapeKind: 'ellipse', wrap: 'right', fillColor }, content: paras('#EEEEEE') }] })) });
    const rtf = rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' });
    const white = [...rtf.match(/\\colortbl;([^}]*)/)![1].split(';')].indexOf('\\red255\\green255\\blue255') + 1;
    expect([...rtf.matchAll(/\\plain(\\cf\d+)?\\s0[^{}]*? (auto|shaded)/g)].map((m) => [m[2], m[1] ?? null]))
      .toEqual([['auto', `\\cf${white}`], ['shaded', null], ['auto', null], ['shaded', null]]);
    const colors: unknown[] = [];
    schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtf)).content).descendants((n) => { if (n.isText) colors.push([n.text, n.marks.find((m) => m.type.name === 'textStyle')?.attrs.color ?? null]); });
    const once = [['auto', null], ['bold', null], ['own', '#FFFFFF'], ['marked', null], ['shaded', null]];
    expect(colors).toEqual([...once, ...once]);
  });

  it('gives back WordArt as WordArt', () => {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs: { wrap: 'left', wrapOffset: 1, width: 300, height: 80, textWarp: 'textWave1', fillColor: null, strokeColor: null },
      content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Party', marks: [{ type: 'textStyle', attrs: { color: '#FF0000', fontSize: '40pt' } }] }] }] }, { type: 'text', text: 'after' }] }] });
    const back = schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }))).content);
    expect(back.textContent).toBe('Partyafter');
    expect(boxesOf(back)[0].attrs).toMatchObject({ textWarp: 'textWave1', width: 300, wrap: 'left' });
    expect(runs(back)[0]).toEqual(['Party', ['textStyle{"fontSize":"40pt","color":"#FF0000"}']]);
  });

  it('stays quick on endlessly nested shapes', () => {
    const start = performance.now();
    read(`\\pard ${'{\\shp{\\*\\shpinst{\\shptxt a'.repeat(20000)}`);
    read(`\\pard ${'{\\shpgrp{\\*\\shpinst{\\shp{\\*\\shpinst'.repeat(20000)}{\\shptxt a`);
    read(`\\pard ${'{\\shptxt a}{\\*\\do{\\dptxbxtext b}}'.repeat(20000)}`);
    expect(performance.now() - start).toBeLessThan(15000);
  });
});

describe('reading RTF', () => {
  it('reads character formatting as marks', () => {
    const { doc } = read('\\pard\\plain plain {\\b b}{\\i i}{\\uldb u}{\\strike s}{\\super p}{\\sub d}{\\f1 arial}{\\fs32 big}{\\cf1 red}{\\highlight2 hl}{\\scaps sc}\\par');
    const r = Object.fromEntries(runs(doc).map(([t, m]) => [t.trim(), m]));
    expect(r.plain).toEqual([]);
    expect(r.b).toEqual(['bold']);
    expect(r.i).toEqual(['italic']);
    expect(r.u).toEqual(['underline']);
    expect(doc.firstChild!.child(3).marks[0].attrs.lineStyle).toBe('double');
    expect(r.s).toEqual(['strike']);
    expect(r.p).toEqual(['superscript']);
    expect(r.d).toEqual(['subscript']);
    expect(r.arial).toEqual(['textStyle{"fontFamily":"Arial"}']);
    expect(r.big).toEqual(['textStyle{"fontSize":"16pt"}']);
    expect(r.red).toEqual(['textStyle{"color":"#FF0000"}']);
    expect(r.hl).toEqual(['highlight']);
    expect(r.sc).toEqual(['textStyle{"caps":"smallCaps"}']);
  });

  it('reads paragraph alignment, indents, spacing, breaks and tabs', () => {
    const { doc } = read('\\pard\\qc\\li567\\ri1134\\fi-567\\sb240\\sa120\\sl360\\slmult1\\tqr\\tx5670 a\\tab b\\line c\\par\\pard\\qj\\sl-280\\slmult0 d\\page e\\par\\pard\\pagebb f\\par');
    const [p1, p2, p3, p4] = [0, 1, 2, 3].map((i) => doc.child(i));
    expect(p1.attrs).toMatchObject({ textAlign: 'center', indent: 1, indentRight: 2, indentFirst: -1, spaceBefore: 12, spaceAfter: 6, lineHeight: '1.5', tabStops: '10r' });
    expect(p1.textContent).toBe('a\tb c'.replace(' ', ''));
    expect(p1.child(1).type.name).toBe('hardBreak');
    expect(p2.attrs).toMatchObject({ textAlign: 'justify', lineHeight: '14pt' });
    expect(p2.textContent).toBe('d');
    expect([p3.textContent, p3.attrs.breakBefore]).toEqual(['e', 'page']);
    expect([p4.textContent, p4.attrs.breakBefore]).toEqual(['f', 'page']);
    const ruled = read('\\pard\\brdrt\\brdrdb\\brdrw10\\brdrcf1\\brsp80\\brdrb\\brdrs\\brdrw20 g\\par\\pard\\box\\brdrdash\\brdrw15 h\\par').doc;
    expect(ruled.child(0).attrs).toMatchObject({ borderTop: '1.5pt double #FF0000', borderBottom: '1pt solid #000000', borderLeft: null, borderPadding: '4 4 0 4' });
    expect(ruled.child(1).attrs).toMatchObject({ borderTop: '0.75pt dashed #000000', borderRight: '0.75pt dashed #000000', borderPadding: null });
  });

  it('keeps the line of every unjoined paragraph through its between rule, and no other one as its own', () => {
    const K = '1pt solid #000000';
    for (const side of ['borderTop', 'borderBottom']) {
      const line = { type: 'paragraph', attrs: { [side]: K, borderJoin: false } };
      const rtf = rtfDocument(schema.nodeFromJSON({ type: 'doc', content: [line, line, { type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] }), { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' });
      const back = schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtf)).content);
      expect([0, 1, 2].map((i) => [back.child(i).attrs[side], back.child(i).attrs.borderJoin])).toEqual([[K, false], [K, false], [null, null]]);
    }
    const other = read('\\pard\\brdrb\\brdrs\\brdrw20\\brdrbtw\\brdrdb\\brdrw10 a\\par b\\par').doc;
    expect(other.child(0).attrs).toMatchObject({ borderBottom: K, borderJoin: null });
  });

  it('reads unicode with its fallback skipped, and each code page', () => {
    const { doc } = read('\\pard \\uc1\\u8364?\\uc2\\u-3913xx end\\par\\pard caf\\\'e9 {\\f2 \\\'93\\\'fa}\\par');
    expect(doc.child(0).textContent).toBe('€ end');
    expect(doc.child(1).textContent).toBe('café 日');
    const cyr = read('\\pard \\\'cf\\\'f0\\\'e8\\par', HEAD.replace('ansicpg1252', 'ansicpg1251')).doc;
    expect(cyr.textContent).toBe('При');
    expect(read('\\pard {\\f3 \\\'b7}\\par').doc.textContent).toBe('•');
  });

  it('reads \\listtable lists, nested and numbered, counting on after an interruption', () => {
    const lists = '{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0\\levelstartat3{\\leveltext\\\'02\\\'00);}{\\levelnumbers\\\'01;}}'
      + '{\\listlevel\\levelnfc23{\\leveltext\\\'01\\u9632 ?;}{\\levelnumbers;}}{\\listname ;}\\listid7}}'
      + '{\\*\\listoverridetable{\\listoverride\\listid7\\listoverridecount0\\ls1}}';
    const { doc } = read(`${lists}\\pard\\ls1\\ilvl0 {\\listtext 3)\\tab}one\\par\\pard\\ls1\\ilvl1 {\\listtext x\\tab}sub\\par\\pard\\ls1\\ilvl0 two\\par\\pard plain\\par\\pard\\ls1 three\\par`);
    expect(outline(doc)).toEqual([
      'doc/orderedList/listItem/paragraph:one', 'doc/orderedList/listItem/bulletList/listItem/paragraph:sub',
      'doc/orderedList/listItem/paragraph:two', 'doc/paragraph:plain', 'doc/orderedList/listItem/paragraph:three',
    ]);
    expect(doc.child(0).attrs).toMatchObject({ start: 3, listStyleType: 'decimal-paren' });
    expect(doc.child(0).child(0).child(1).attrs.bulletChar).toBe('■');
    expect(doc.child(2).attrs.start).toBe(5);
  });

  it('reads old \\pn numbering', () => {
    const { doc } = read('\\pard{\\pntext 1.\\tab}{\\*\\pn\\pnlvlbody\\pnlcltr\\pnstart2{\\pntxta .}}a\\par\\pard{\\*\\pn\\pnlvlbody\\pnlcltr\\pnstart2{\\pntxta .}}b\\par\\pard{\\*\\pn\\pnlvlblt\\pnf3{\\pntxtb \\\'b7}}c\\par');
    expect(outline(doc)).toEqual(['doc/orderedList/listItem/paragraph:a', 'doc/orderedList/listItem/paragraph:b', 'doc/bulletList/listItem/paragraph:c']);
    expect(doc.child(0).attrs).toMatchObject({ start: 2, listStyleType: 'lower-alpha' });
  });

  it('reads tables with widths, shading and merged cells', () => {
    const row1 = '\\trowd\\trhdr\\clmgf\\cellx1500\\clmrg\\cellx3000\\clvmgf\\clcbpat1\\cellx4500\\pard\\intbl ab\\cell\\pard\\intbl\\cell\\pard\\intbl c\\cell\\row';
    const row2 = '\\trowd\\cellx1500\\cellx3000\\clvmrg\\cellx4500\\pard\\intbl d\\par e\\cell\\pard\\intbl f\\cell\\pard\\intbl\\cell\\row';
    const { doc } = read(`${row1}${row2}\\pard after\\par`);
    const table = doc.child(0);
    expect(table.type.name).toBe('table');
    expect(table.attrs.repeatHeader).toBe(true);
    expect([table.child(0).child(0).type.name, table.child(1).child(0).type.name]).toEqual(['tableHeader', 'tableCell']);
    const a = table.child(0).child(0), c = table.child(0).child(1);
    expect([a.attrs.colspan, a.attrs.colwidth]).toEqual([2, [100, 100]]);
    expect([c.attrs.rowspan, c.attrs.backgroundColor]).toEqual([2, '#FF0000']);
    expect(table.child(1).childCount).toBe(2);
    expect(table.child(1).child(0).childCount).toBe(2);
    expect(doc.child(1).textContent).toBe('after');
  });

  it('reads pictures, a metafile it cannot draw as a placeholder', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
    const hex = Array.from(atob(png), (ch) => ch.charCodeAt(0).toString(16).padStart(2, '0')).join('');
    const { doc, result } = read(`\\pard {\\*\\shppict{\\pict\\pngblip\\picw1\\pich1\\picwgoal600\\pichgoal300 ${hex}}}{\\nonshppict{\\pict\\wmetafile8 0100}}{\\pict\\dibitmap0 0011223344}\\par`);
    const imgs: PMNode[] = [];
    doc.descendants((n) => { if (n.type.name === 'image') imgs.push(n); return true; });
    expect(imgs.length).toBe(2);
    expect(imgs[0].attrs).toMatchObject({ src: `data:image/png;base64,${png}`, width: 40, height: 20 });
    expect(imgs[1].attrs.src).toMatch(/^data:image\/svg\+xml/);
    expect(result.warnings).toContain(en.importWarn.imagesPlaceholder);
  });

  // A note's paragraphs: text, style, own settings (`noteParagraph.ts`) and the runs' sizes.
  const notesOf = (doc: PMNode) => {
    const out: Record<string, unknown>[] = [];
    doc.descendants((n) => {
      if (n.type.name !== 'note') return;
      const sizes = n.children.map((c) => c.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize).filter(Boolean);
      const { styleName, markerTab } = n.attrs;
      out.push({ text: n.textContent, kind: n.attrs.kind, ...noteParaAttrs(n.attrs), ...(styleName ? { styleName } : {}), ...(markerTab === false ? { markerTab } : {}), ...(sizes.length ? { sizes } : {}) });
    });
    return out;
  };
  it('reads the paragraph settings of notes', () => {
    const mark = '{\\super\\chftn}';
    const { doc } = read(`\\pard\\qc a${mark}{\\footnote \\pard\\plain\\li340\\fi-340\\fs20 ${mark}\\tab stock}`
      + `${mark}{\\footnote\\ftnalt \\pard\\plain\\qj\\li567\\fi-284\\ri284\\sb60\\sa120\\sl360\\slmult1\\nowidctlpar\\fs16 ${mark}\\tab one\\par\\pard\\plain\\rtlpar\\qr\\fs20 two}`
      + `${mark}{\\footnote \\pard\\plain\\fs20 ${mark} margin}{\\super *{\\footnote *\\pard\\plain\\li340\\fi-340\\qr\\fs20 \\tab own mark}}\\par`);
    expect(notesOf(doc)).toEqual([
      { text: 'stock', kind: 'footnote' },
      { text: 'one', kind: 'endnote', textAlign: 'justify', indent: 1, indentFirst: -0.5, indentRight: 0.5, spaceBefore: 3, spaceAfter: 6, lineHeight: '1.5', widowControl: false, sizes: ['8pt'] },
      { text: 'two', kind: 'endnote', dir: 'rtl', indent: 0, indentFirst: 0 },
      { text: 'margin', kind: 'footnote', indent: 0, indentFirst: 0 },
      { text: 'own mark', kind: 'footnote', textAlign: 'right' },
    ]);
  });

  it('keeps notes with their style and settings through our own file', () => {
    const t = (text: string, fontSize?: string) => ({ type: 'text', text, ...(fontSize ? { marks: [{ type: 'textStyle', attrs: { fontSize } }] } : {}) });
    const note = (id: string, kind: string, attrs: object, ...content: object[]) => ({ type: 'note', attrs: { id, kind, ...attrs }, content });
    const doc = schema.nodeFromJSON({ type: 'doc', content: [
      { type: 'paragraph', content: [t('x'), ...[['a', 'footnote'], ['b', 'endnote'], ['c', 'footnote'], ['d', 'footnote']].map(([id, kind]) => ({ type: 'noteRef', attrs: { id, kind, ...(id === 'd' ? { text: '*' } : {}) } }))] },
      { type: 'paragraph', attrs: { styleName: 'Quotations', indent: 0 }, content: [t('at the margin')] },
      { type: 'noteSection', content: [
        note('a', 'footnote', {}, t('plain')),
        note('b', 'endnote', { textAlign: 'center', spaceBefore: 6, spaceAfter: 3, lineHeight: '14pt', widowControl: false, indent: 2, indentFirst: 0.5 }, t('first '), t('small', '7pt')),
        note('b', 'endnote', { textAlign: 'center', indent: 0, indentFirst: 0, dir: 'rtl' }, t('second')),
        note('c', 'footnote', { styleName: 'Caption', markerTab: false }, t('styled')),
        note('d', 'footnote', { label: '*', text: '*', keepNext: true }, t('marked')),
      ] },
    ] });
    const rtf = rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, builtinStyleSheet());
    const back = schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtf)).content);
    expect(notesOf(back)).toEqual(notesOf(doc));
    expect(back.child(1).attrs).toMatchObject({ styleName: 'Quotations', indent: 0 });
  });

  it('keeps a note\'s rules, tabs, links and switches as a body paragraph\'s', () => {
    const own = [{ borderTop: '1pt solid #FF0000', borderRight: '2pt solid #0000FF', borderBottom: '1pt solid #FF0000', borderLeft: '2pt solid #0000FF' },
      { backgroundColor: '#FFFF00', tabStops: '3c;8r.' }, { docxParaRaw: 'suppressAutoHyphens:val=1;snapToGrid:val=0' }];
    const link = { type: 'text', text: 'link', marks: [{ type: 'link', attrs: { href: 'https://example.org/' } }] };
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: own.map((_, i) => ({ type: 'noteRef', attrs: { id: `n${i}`, kind: 'footnote' } })) },
      { type: 'noteSection', content: own.map((attrs, i) => ({ type: 'note', attrs: { id: `n${i}`, kind: 'footnote', ...attrs }, content: [{ type: 'text', text: 'a\tb ' }, link] })) }] });
    const rtf = rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, builtinStyleSheet());
    const back = notesOf(schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtf)).content));
    // Side rules stand outside the text in RTF: the hang moves in by them and stays a hang.
    expect(back).toEqual(own.map((attrs, i) => ({ text: 'a\tb link', kind: 'footnote', ...attrs, ...(i ? {} : { indent: 0.67, indentFirst: -0.6, indentRight: 0.07 }) })));
    expect(rtf.match(/HYPERLINK/g)).toHaveLength(own.length);
  });

  it('keeps what a paragraph style gives in a cell and a list', () => {
    const sheet = `${HEAD}{\\stylesheet{\\s0 Normal;}{\\s9\\i\\fs20 caption;}{\\s8\\li567 Quotations;}}`;
    const { doc } = read('\\trowd\\cellx3000\\pard\\intbl\\plain\\s9\\i\\fs20 a\\cell\\row\\pard\\plain\\s9\\i\\fs20 {\\*\\pn\\pnlvlblt{\\pntxtb -}}b\\par\\pard\\plain\\s8\\li567 {\\*\\pn\\pnlvlblt{\\pntxtb -}}c\\par\\pard\\plain d\\par', sheet);
    const styles: unknown[] = [];
    doc.descendants((n) => { if (n.isTextblock) styles.push([n.textContent, n.attrs.styleName]); });
    expect(styles).toEqual([['a', 'Caption'], ['b', 'Caption'], ['c', null], ['d', null]]);
  });

  it('reads links, page fields, bookmarks and notes', () => {
    const { doc } = read('\\pard {\\field{\\*\\fldinst{HYPERLINK "https://example.org/"}}{\\fldrslt{\\ul\\cf3 site}}} '
      + '{\\field{\\*\\fldinst HYPERLINK \\\\l "mark"}{\\fldrslt here}} {\\*\\bkmkstart mark}target{\\*\\bkmkend mark} '
      + 'p{\\field{\\*\\fldinst PAGE}{\\fldrslt 9}}{\\super\\chftn}{\\footnote\\pard {\\super\\chftn} The note.}\\par');
    const p = doc.child(0);
    const link = (text: string) => {
      let href: unknown = null;
      p.forEach((n) => { if (n.text === text) href = n.marks.find((m) => m.type.name === 'link')?.attrs.href; });
      return href;
    };
    expect(link('site')).toBe('https://example.org/');
    expect(link('here')).toBe('#mark');
    expect(runs(doc).find(([t]) => t === 'site')![1]).toEqual(['link']);
    expect(runs(doc).find(([t]) => t === 'target')![1]).toEqual(['bookmark']);
    const types: string[] = [];
    p.forEach((n) => types.push(n.type.name));
    expect(types).toContain('pageNumber');
    expect(types).toContain('noteRef');
    expect(p.textContent).not.toContain('9');
    const notes = doc.lastChild!;
    expect(notes.type.name).toBe('noteSection');
    expect(notes.firstChild!.textContent).toBe('The note.');
  });

  it('takes the paper and margins the format sets where the file names none', () => {
    const { result } = read('text\\par', HEAD);
    expect([result.orientation, result.format, result.margins]).toEqual(['portrait', 'letter', { top: 2.54, bottom: 2.54, left: 3.18, right: 3.18 }]);
  });

  it('reads the page, headers, footers, styles and document properties', () => {
    const head = `${HEAD}{\\stylesheet{\\s0\\f1\\fs22 Normal;}{\\s1\\sb240\\f1\\fs36\\b heading 1;}{\\s15\\qc\\f1\\fs56\\b Title;}{\\*\\cs10 Default Paragraph Font;}}`
      + '{\\info{\\title The title}{\\author Someone}}\\paperw16838\\paperh11906\\margl1134\\margr1134\\margt567\\margb567\\titlepg';
    const { doc, result } = read('{\\header \\pard\\plain head\\par}{\\footerf \\pard\\plain first foot\\par}'
      + '\\pard\\plain\\s1\\sb240\\f1\\fs36\\b Heading\\par\\pard\\plain\\s15\\qc\\f1\\fs56\\b Big\\par\\pard\\plain\\s0\\f1\\fs22 Body {\\f0 serif}\\par', head);
    expect(result.styles.paragraph.Standard.text).toMatchObject({ fontFamily: 'Arial', fontSizePt: 11 });
    expect(outline(doc)).toEqual(['doc/heading1:Heading', 'doc/paragraph:Big', 'doc/paragraph:Body serif']);
    expect(doc.child(0).attrs.spaceBefore).toBeNull();
    expect(doc.child(1).attrs.styleName).toBe('Title');
    expect(runs(doc).filter(([, m]) => m.length).map(([t]) => t)).toEqual(['serif']);
    expect([result.orientation, result.format, result.margins]).toEqual(['landscape', 'A4', { top: 1, bottom: 1, left: 2, right: 2 }]);
    expect(schema.nodeFromJSON(result.header!).textContent).toBe('head');
    expect(result.differentFirstPage).toBe(true);
    expect(schema.nodeFromJSON(result.footerFirst!).textContent).toBe('first foot');
    expect(result.props).toMatchObject({ title: 'The title', author: 'Someone' });
  });

  it('names the document after the file, without its extension', () => {
    expect(docNameOfFile('Letter.rtf')).toBe('Letter');
  });

  it('warns about what it leaves out', () => {
    const { doc, result } = read('\\pard a{\\*\\annotation x}{\\deleted gone}{\\revised new}\\par\\sect\\sectd b\\par{\\shp{\\*\\shpinst{\\sp{\\sn x}{\\sv 1}}}}\\pard\\intbl\\itap2 n\\nestcell\\par');
    expect(doc.child(0).textContent).toBe('anew');
    expect(doc.child(1).attrs).toMatchObject({ breakBefore: 'page', sectionBreak: true });
    expect(result.warnings).toEqual(expect.arrayContaining([en.importWarn.commentsRemoved,
      en.importWarn.drawingsRemoved, en.importWarn.nestedTablesFlattened, en.importWarn.changesAccepted]));
  });
  it.each([
    ['a drawn line, its result empty', '{\\shp{\\*\\shpinst{\\sp{\\sn shapeType}{\\sv 20}}}{\\shprslt{\\*\\do\\dobxcolumn\\dpline}}}', true],
    ['a shape whose result is its text', '{\\shp{\\*\\shpinst{\\sp{\\sn shapeType}{\\sv 1}}}{\\shprslt\\pard words\\par}}', false],
    ['a shape whose result is Unicode text', '{\\shp{\\*\\shpinst}{\\shprslt\\u1234 ?}}', false],
  ])('warns about %s only where it shows nothing', (_c, rtf, warns) => {
    expect(read(`\\pard a\\par${rtf}`).result.warnings.includes(en.importWarn.drawingsRemoved)).toBe(warns);
  });
});

describe('Word\'s own constructs', () => {
  it('reads \\upr\'s Unicode half, \\bin data, a deleted paragraph mark and headings by outline level', () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
    const bin = atob(png);
    const head = `${HEAD}{\\stylesheet{\\s0 Normal;}{\\s1\\outlinelevel0 Kapitel;}{\\s2\\sbasedon1 Anhang;}}{\\info{\\upr{\\title Ansi}{\\*\\ud{\\title Uni \\u8364?}}}}`;
    const { doc, result } = read(`\\pard {\\upr{ansi}{\\*\\ud{uni \\u8364?}}}\\par\\pard\\s1 One\\par\\pard\\s2 Two\\par`
      + `\\pard kept{\\deleted  gone\\par}joined\\par\\pard {\\*\\shppict{\\pict\\pngblip\\picwgoal300\\pichgoal300\\bin${bin.length} ${bin}}}\\par`, head);
    expect(outline(doc)).toEqual(['doc/paragraph:uni €', 'doc/heading1:One', 'doc/heading1:Two', 'doc/paragraph:keptjoined', 'doc/paragraph:']);
    expect(result.props.title).toBe('Uni €');
    expect(doc.child(4).firstChild?.attrs.src).toBe(`data:image/png;base64,${png}`);
  });

  it('keeps numbered headings as headings with the chapter numbering, and a list opening deeper as its own kind', () => {
    const lists = '{\\*\\listtable{\\list{\\listlevel\\levelnfc0\\levelfollow1{\\leveltext\\\'02\\\'00.;}}{\\listlevel\\levelnfc0{\\leveltext\\\'03\\\'00.\\\'01;}}\\listid1}'
      + '{\\list{\\listlevel\\levelnfc4{\\leveltext\\\'02\\\'00);}}{\\listlevel\\levelnfc23{\\leveltext\\\'01\\u8226 ?;}}\\listid2}}'
      + '{\\*\\listoverridetable{\\listoverride\\listid1\\ls1}{\\listoverride\\listid2\\ls2}}';
    const head = `${HEAD}{\\stylesheet{\\s0 Normal;}{\\s1 heading 1;}{\\s2 heading 2;}}${lists}`;
    const { doc, result } = read('\\pard\\s1\\ls1\\ilvl0 {\\listtext 1.\\tab}Intro\\par\\pard\\s2\\ls1\\ilvl1 Part\\par\\pard\\ls2\\ilvl1 deep\\par', head);
    expect(outline(doc)).toEqual(['doc/heading1:Intro', 'doc/heading2:Part', 'doc/orderedList/listItem/bulletList/listItem/paragraph:deep']);
    expect(doc.child(2).attrs.listStyleType).toBe('lower-alpha-sync-paren');
    expect(result.styles.outline?.map((l) => [l.format, l.suffix, l.displayLevels])).toEqual([['1', '. ', 1], ['1', '', 2]]);
  });

  // The heading styles count in list 1. A heading in another is an item where that list is a plain
  // one, and counts in further chapter numbering where it has levels of its own ("Appendix A").
  it('reads a heading in a bullet or hybrid list as its item, one in a further chapter list as a chapter', () => {
    const list = (id: number, words: string, level: string) => `{\\list\\listtemplateid${id}${words}{\\listlevel${level}}\\listid${id}}`;
    const number = "\\levelnfc0{\\leveltext\\'02\\'00.;}", bullet = "\\levelnfc23{\\leveltext\\'01\\u8226 ?;}";
    const shown = (chapters: string, ours = false) => {
      const head = `${HEAD}{\\stylesheet{\\s0 Normal;}{\\s1\\ls1 heading 1;}{\\s2\\ls1\\ilvl1 heading 2;}}{\\*\\listtable${list(1, chapters, number)}${list(2, ours ? chapters : '', number)}${list(3, '\\listhybrid', number)}${list(4, '', bullet)}}`
        + `{\\*\\listoverridetable${[1, 2, 3, 4].map((n) => `{\\listoverride\\listid${n}\\ls${n}}`).join('')}}`;
      const { doc, result } = read([1, 2, 3, 4, 1].map((n) => `\\pard\\s1\\ls${n}\\ilvl0 in ${n}\\par`).join(''), head);
      return [outline(doc).map((l) => l.replace('doc/', '')), [...headingNumbers(doc, result.styles.outline).values()].map((n) => n.label.trim()).filter(Boolean)];
    };
    const item = (kind: string, n: number) => `${kind}List/listItem/heading1:in ${n}`;
    expect(shown('')).toEqual([['heading1:in 1', 'heading1:in 2', item('ordered', 3), item('bullet', 4), 'heading1:in 1'], ['1.', '1.', '2.']]);
    // This editor once marked every list so, a further chapter list too: its numbers stay chapters.
    expect(shown('\\listhybrid', true)).toEqual([['heading1:in 1', 'heading1:in 2', 'heading1:in 3', item('bullet', 4), 'heading1:in 1'], ['1.', '1.', '1.', '2.']]);
  });

  // Truncated, spliced and garbled files, from a fixed seed: the reader never throws
  // or loops and always hands back a document the schema accepts.
  it('reads damaged input into a valid document', () => {
    const sample = `${HEAD}{\\stylesheet{\\s1 heading 1;}}{\\*\\listtable{\\list{\\listlevel\\levelnfc0{\\leveltext\\'02\\'00.;}}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\ls1}}`
      + '{\\header \\pard head\\par}\\pard\\s1 Title\\par\\pard\\ls1\\ilvl0 item\\par\\trowd\\clvmgf\\cellx1500\\clmgf\\cellx3000\\clmrg\\cellx4500\\pard\\intbl a\\cell b\\cell c\\cell\\row'
      + '\\trowd\\clvmrg\\cellx1500\\cellx4500\\pard\\intbl\\cell d\\cell\\row\\pard x{\\footnote\\pard note}{\\field{\\*\\fldinst HYPERLINK "u"}{\\fldrslt link}}'
      + '{\\pict\\wmetafile8 010009000003}{\\upr{a}{\\*\\ud{b}}}\\uc2\\u8364??\\par}';
    const tokens = ['{', '}', '\\', '\\bin-40 ', '\\bin9999 ', '\\u-1 ', '\\ls9 ', '\\ilvl12 ', '\\cell ', '\\row ', '\\intbl ', '\\clvmrg ', '\\cellx-9 ', '{\\footnote ', '\\pict ', '\\par ', '\\sect ', '\\\'', '{\\*\\shpinst ', '{\\shptxt ', '{\\shp ', '\\sn relLeft}{\\sv '];
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
    for (let i = 0; i < 400; i++) {
      let s = sample;
      for (let k = rnd(4); k >= 0; k--) {
        const at = rnd(s.length);
        const op = rnd(4);
        s = op === 0 ? s.slice(0, at) : op === 1 ? s.slice(0, at) + tokens[rnd(tokens.length)] + s.slice(at)
          : op === 2 ? s.slice(0, at) + s.slice(at + rnd(40)) : s.slice(0, at) + String.fromCharCode(rnd(256)) + s.slice(at + 1);
      }
      const result = importRtf(bytes(s));
      schema.nodeFromJSON(result.content).check();
      if (result.header) schema.nodeFromJSON(result.header).check();
    }
  });
});

// What an item holds beyond a paragraph, at two levels, with the chapters numbered or not.
it('keeps the headings of list items in them through RTF, in the text and a cell', () => {
  const block = (type: string, text: string, attrs = {}) => ({ type, attrs, content: [{ type: 'text', text }] });
  const h = (level: number, text: string) => block('heading', text, { level }), p = (text: string) => block('paragraph', text);
  const list = (type: string, ...items: object[][]) => ({ type, content: items.map((content) => ({ type: 'listItem', content })) });
  const blocks = [h(1, 'chapter'), list('orderedList', [h(2, 'one')], [p('two'), list('bulletList', [h(3, 'sub')], [p('sub two')])], [p('three')]), p('between'), list('bulletList', [h(1, 'dot')], [p('dot two')]), h(1, 'chapter two')];
  const doc = schema.nodeFromJSON({ type: 'doc', content: [...blocks, { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] }, p('end')] });
  for (const numbering of [null, decimalOutline()]) {
    const back = importRtf(bytes(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, { ...builtinStyleSheet(), outline: numbering })));
    const got = schema.nodeFromJSON(back.content), labels = (d: PMNode, n: typeof numbering | undefined) => [...headingNumbers(d, n).values()].map((v) => v.label.trim());
    expect(outline(got)).toEqual(outline(doc));
    expect(labels(got, back.styles.outline)).toEqual(labels(doc, numbering));
  }
});

// Second paragraphs and headings, before and after a sub-list and in it, the numbers going on after them.
it('keeps every paragraph of a list item in it through RTF, in the text, a cell and a text box', () => {
  const block = (type: string, text: string, attrs = {}) => ({ type, attrs, content: [{ type: 'text', text }] });
  const h = (level: number, text: string, attrs = {}) => block('heading', text, { level, ...attrs }), p = (text: string, attrs = {}) => block('paragraph', text, attrs);
  const list = (type: string, ...items: object[][]) => ({ type, content: items.map((content) => ({ type: 'listItem', content })) });
  const blocks = [h(1, 'chapter'), list('orderedList',
    [p('one'), p('one more'), h(2, 'one head'), { type: 'paragraph' }],
    [h(2, 'two', { numLevel: 0 }), p('own indent', { indent: 3 }), p('own style', { styleName: 'Quotations' }), list('bulletList', [p('sub'), p('sub more'), h(1, 'sub head', { numLevel: 0 }), list('orderedList', [p('deep'), p('deep more')], [p('deep two')]), p('sub last')], [p('sub two')]), p('two last')],
    [p('three'), p('dropped', { dropCap: { lines: 2, distance: 0, length: 1 } })], [p('four')]), p('beside', { indent: 1.27 }), list('bulletList', [p('dot'), p('dot more')]), h(1, 'chapter two')];
  const box = { type: 'paragraph', content: [{ type: 'textBox', attrs: { width: 300, height: 400 }, content: blocks }] };
  const doc = schema.nodeFromJSON({ type: 'doc', content: [...blocks, { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: blocks }] }] }, box, p('end')] });
  const shape = (d: PMNode) => {
    const out: unknown[] = [];
    d.descendants((n, pos) => {
      const at = d.resolve(pos), { indent, styleName, numLevel, start } = n.attrs;
      if (/List$/.test(n.type.name)) out.push([at.depth, n.type.name, start, n.childCount]);
      if (n.isTextblock) out.push([at.depth, at.parent.type.name, at.index(), n.type.name, n.textContent, indent, n.type.name === 'heading' ? numLevel : styleName]);
    });
    return out;
  };
  for (const outline of [null, decimalOutline()]) {
    const back = importRtf(bytes(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }, { ...builtinStyleSheet(), outline })));
    expect(shape(schema.nodeFromJSON(back.content))).toEqual(shape(doc));
  }
});

// Nothing but this editor's own mark puts a paragraph in the item above it.
it('leaves a paragraph of another program beside the list, however it is indented', () => {
  const head = `${HEAD}{\\*\\listtable{\\list\\listhybrid{\\listlevel\\levelnfc0{\\leveltext\\'02\\'00.;}\\fi-360\\li720}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\ls1}}`;
  const item = '\\pard\\ls1\\ilvl0\\fi-360\\li720 item\\par', names = (body: string) => read(body, head).result.content.content!.map((n: { type: string }) => n.type);
  for (const words of ['\\li720', '\\ilvl0\\ls0\\li720', '\\ls0\\li720']) expect(names(`${item}\\pard${words} more\\par${item}`)).toEqual(['orderedList', 'paragraph', 'orderedList']);
  expect(names('\\pard\\li720{\\*\\edenitem0} alone\\par')).toEqual(['paragraph']);
});

describe('our RTF export read back', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  const doc = PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(`<h1>One</h1>
    <p style="text-align: center">Some <strong>bold</strong>, <em>italic</em>, <u>under</u>, <s>gone</s>, x<sup>2</sup>
    <span style="color: #c9211e; font-family: Arial; font-size: 16pt">red</span> and <a href="https://example.org/">a link</a>.</p>
    <ul><li><p>item</p><ol><li><p>inner</p></li><li><p>more</p></li></ol></li><li><p>last</p></li></ul>
    <h2>Part</h2><p><img src="${PNG}" alt="dot" width="40" height="40"></p>
    <p><img src="${PNG}" width="30" height="30" data-wrap="right" data-wrap-offset="12.5" data-wrap-offset-y="0.5">beside</p><p><img src="${PNG}" width="30" height="30" data-wrap="left">and <img src="${PNG}" width="30" height="30" data-wrap="topBottom"></p>
    <table data-repeat-header="true"><tr><th><p><strong>x</strong></p></th><th><p><strong>y</strong></p></th></tr><tr><td><p>z</p></td><td><p>w</p></td></tr></table><p data-pborder-top="1.5pt double #FF0000" data-pborder-left="0.5pt solid #000000" data-pborder-pad="4">framed</p><p>end ünïcödé — ✓</p>`, 'text/html').body);

  it('keeps the blocks, the formatting and the picture', () => {
    const rtf = rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' });
    const { result } = { result: importRtf(new TextEncoder().encode(rtf)) };
    const back = schema.nodeFromJSON(result.content);
    back.check();
    expect(outline(back)).toEqual(outline(doc));
    const keyed = (d: PMNode) => runs(d).filter(([t]) => t.trim()).map(([t, m]) => `${t}|${m.join(',')}`);
    expect(keyed(back)).toEqual(keyed(doc));
    expect(back.child(1).attrs.textAlign).toBe('center');
    const framed = (d: PMNode) => { let a = null; d.forEach((n) => { if (n.textContent === 'framed') a = n.attrs; }); return a as Record<string, unknown> | null; };
    expect(framed(back)).toMatchObject({ borderTop: '1.5pt double #FF0000', borderLeft: '0.5pt solid #000000', borderBottom: null, borderPadding: 4 });
    let table: PMNode | null = null;
    back.forEach((n) => { if (n.type.name === 'table') table = n; });
    expect((table as PMNode | null)?.attrs.repeatHeader).toBe(true);
    let img: PMNode | null = null;
    back.descendants((n) => { if (n.type.name === 'image') img ??= n; return true; });
    expect((img as PMNode | null)?.attrs).toMatchObject({ src: PNG, width: 40, height: 40 });
    // Wrapped pictures go out as shapes and come back with their wrap and place.
    const wraps = (d: PMNode) => { const out: unknown[] = []; d.descendants((n) => { if (n.type.name === 'image') out.push([n.attrs.wrap, n.attrs.wrapOffset, n.attrs.wrapOffsetY]); return true; }); return out; };
    expect(wraps(back)).toEqual(wraps(doc));
    expect([result.format, result.margins]).toEqual(['A4', { top: 2, bottom: 2, left: 2, right: 2 }]);
    expect(result.warnings).toEqual([]);
  });
});

it('reads what a style or a block says of keeping a heading with the next, in RTF too', () => {
  const schema = getSchema(extensions), page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
  const back = (style: boolean, own: boolean | null) => {
    const sheet = builtinStyleSheet(), h = sheet.paragraph['Heading 1'];
    h.para = { ...h.para, keepNext: style };
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1, keepNext: own }, content: [{ type: 'text', text: 'a' }] }, { type: 'paragraph' }] });
    return importRtf(new TextEncoder().encode(rtfDocument(doc, page, { title: 'T' }, sheet))).content.content![0].attrs?.keepNext ?? null;
  };
  expect([back(true, null), back(false, null), back(true, false)]).toEqual([null, false, false]);
});

// Saved, a wrapped picture in a box's text comes back in the line; the save notice says so.
it('keeps a picture’s crop, turn, flips, outline and alternative text in RTF, in the line and wrapped', () => {
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
  const looks = [{ crop: { l: 0.05, t: 0.1, r: 0.2, b: 0.25 } }, { rotation: 90 }, { rotation: 315 }, { flipH: true }, { flipV: true }, { alt: 'Größe {a}' },
    { border: { widthPt: 2.25, color: '#C00000', dash: null } }, { border: { widthPt: 1, color: '#0070C0', dash: 'dash' }, rotation: 90 }];
  for (const look of looks) for (const wrap of ['inline', 'left']) {
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'image', attrs: { src, width: 120, height: 60, wrap, ...look } }] }] });
    const back = schema.nodeFromJSON(importRtf(bytes(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 't' }))).content);
    let image: PMNode | null = null;
    back.descendants((n) => { if (n.type.name === 'image') image = n; return true; });
    expect(image!.attrs, `${wrap} ${JSON.stringify(look)}`).toMatchObject({ width: 120, height: 60, wrap, ...look });
  }
});

it('names the wrap a picture in a text box loses in RTF, in the table there too', () => {
  const schema = getSchema(extensions), page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const para = (...content: object[]) => ({ type: 'paragraph', content: [...content, { type: 'text', text: 'x' }] });
  const pic = (wrap: string) => para({ type: 'image', attrs: { src, width: 40, height: 30, wrap } });
  const table = (p: object) => ({ type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p] }] }] });
  const box = (b: object) => para({ type: 'textBox', attrs: { width: 300, height: 90, wrap: 'topBottom' }, content: [b] });
  for (const [block, lost] of [[pic('left'), false], [box(pic('inline')), false], [box(pic('left')), true], [box(pic('through')), true], [box(table(pic('right'))), true]] as const) {
    const doc = { type: 'doc', content: [block, { type: 'paragraph' }] };
    let was = '', now = '';
    schema.nodeFromJSON(doc).descendants((n) => { if (n.type.name === 'image') was = n.attrs.wrap; });
    schema.nodeFromJSON(importRtf(new TextEncoder().encode(rtfDocument(schema.nodeFromJSON(doc), page, { title: 'T' }))).content).descendants((n) => { if (n.type.name === 'image') now = n.attrs.wrap; });
    expect([was !== now, formatLosses(doc, 'rtf').includes('boxWrap')], JSON.stringify(block).slice(0, 60)).toEqual([lost, lost]);
  }
});

it('names what RTF or DOCX cannot hold', () => {
  const p = (marks: object[], ...more: object[]) => ({ type: 'paragraph', content: [{ type: 'text', text: 'x', marks }, ...more] });
  const style = (attrs: object) => [{ type: 'textStyle', attrs }];
  const doc = { type: 'doc', content: [
    p(style({ textRotation: 270, fontFeatures: 'frac', textGlow: { radius: 5, color: '#FF0000' } }), { type: 'crossRef' }, { type: 'noteRef', attrs: { kind: 'footnote' } }, { type: 'contentControl', content: [] }),
    { type: 'bulletList', attrs: { bulletImage: { src: 'data:image/png;base64,' } }, content: [] }, { type: 'table', attrs: { marginTop: 1 } }, p([], { type: 'image', attrs: { opacity: 0.5 } })] };
  const affix = { prefix: '', suffix: ')' }, none = { prefix: '', suffix: '' };
  const first = [{ marginsFirst: { top: 5, bottom: 2, left: 2, right: 2 } }];
  const settings = { notes: { footnote: affix, endnote: none } };
  const losses = (format: string, set = {}) => formatLosses(doc, format, undefined, [], first, { ...settings, ...set });
  expect(losses('rtf')).toEqual(['textEffects', 'fontFeatures', 'rightTurn', 'firstMargins', 'tableSpace', 'pictureBullets', 'pictureTransparency', 'fields', 'controls']);
  expect(losses('docx')).toEqual(['fontFeatures', 'rightTurn', 'firstMargins', 'noteAffixes', 'tableSpace']);
  expect(losses('docx', { onePage: true, notes: { footnote: none, endnote: affix } })).toEqual(['fontFeatures', 'rightTurn', 'tableSpace']);
  expect(losses('odt')).toEqual(['textEffects']);
  expect(formatLosses({ type: 'doc', content: [p(style({ textRotation: 90 }))] }, 'rtf')).toEqual([]);
});

const PAGE = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
const reopened = (content: object[], sheet = builtinStyleSheet()) =>
  importRtf(new TextEncoder().encode(rtfDocument(schema.nodeFromJSON({ type: 'doc', content }), PAGE, { title: 't' }, sheet)));

describe('where a list stands and how its labels look, in RTF', () => {
  const item = (text: string, ...more: object[]) => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }, ...more] });
  // Without the letter format, which RTF has only one of.
  const stated = (n: any): object[] => [...(/List$/.test(n.type) ? [(({ listStyleType: _, ...a }) => a)(n.attrs ?? {})] : []), ...(n.content ?? []).flatMap(stated)];

  it('comes back as saved, level by level', () => {
    for (const type of ['bulletList', 'orderedList']) for (const look of [{ indent: 2 }, { indent: -0.63 }, { hanging: 1 }, { hanging: 0 }, { markerAlign: 'right' }, { markerSuffix: 'space' }, { markerSuffix: 'nothing' },
      { markerFormat: { fontWeight: 'bold', fontStyle: 'italic', color: '#C00000', fontSize: '16pt', fontFamily: 'Courier New' } }]) {
      const inner = { type, attrs: look, content: [item('in')] };
      expect(stated(reopened([{ type, attrs: look, content: [item('a', inner), item('b')] }]).content), `${type} ${JSON.stringify(look)}`).toEqual([look, look]);
      expect(stated(reopened([{ type, content: [item('a', inner)] }]).content), `inner ${type} ${JSON.stringify(look)}`).toEqual([{}, look]);
      expect(stated(reopened([{ type, attrs: look, content: [item('a', { type, content: [item('in')] })] }]).content), `outer ${type} ${JSON.stringify(look)}`).toEqual([look, {}]);
    }
  });

  it('reads the level, over it the paragraph, and leaves out what the text shows itself', () => {
    const level = (words: string) => `{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc0\\levelnfcn0\\leveljc2\\leveljcn2\\levelfollow1\\levelstartat1{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}${words}\\fi-567\\li1134}\\listid7}}`
      + '{\\*\\listoverridetable{\\listoverride\\listid7\\listoverridecount0\\ls1}}';
    const list = (words: string, para: string) => (importRtf(bytes(`${HEAD}${level(words)}\\pard\\plain\\ls1\\ilvl0${para} one\\par}`)).content.content![0] as any).attrs;
    expect(list('\\b', '')).toEqual({ indent: 0.73, hanging: 1, markerAlign: 'right', markerSuffix: 'space', markerFormat: { fontWeight: 'bold' } });
    expect(list('\\b', '\\li720\\fi-360\\b')).toEqual({ markerAlign: 'right', markerSuffix: 'space' });
  });
});

describe('a link in RTF', () => {
  it('keeps its tooltip and whether it is drawn like the text round it', () => {
    const line = (...links: object[]) => ({ type: 'paragraph', content: links.map((attrs, i) => ({ type: 'text', text: `t${i}`, marks: [{ type: 'link', attrs }] })) });
    const web = { href: 'https://e.org/' }, links = [web, { ...web, title: 'Größe "a"' }, { ...web, plain: true }, { href: '#mark', title: 'Tip', plain: true }];
    const back = reopened([line(...links)]).content.content![0].content!;
    expect(back.map((n: any) => n.marks[0].attrs)).toEqual([web, { ...web, title: 'Größe ”a”' }, links[2], links[3]]);
    expect(back.every((n) => n.marks!.length === 1)).toBe(true);
  });

  it('is an ordinary one by the look a word processor gives it', () => {
    const link = (words: string) => (importRtf(bytes(`${HEAD}\\pard {\\field{\\*\\fldinst HYPERLINK "https://e.org/" \\\\t "_blank" \\\\o "Tip"}{\\fldrslt {${words} x}}}\\par}`)).content.content![0].content![0] as any).marks;
    expect(link('\\ul')).toEqual([{ type: 'underline' }, { type: 'link', attrs: { href: 'https://e.org/', title: 'Tip', plain: true } }]);
    expect(link('')).toEqual([{ type: 'link', attrs: { href: 'https://e.org/', title: 'Tip', plain: true } }]);
  });
});

it('keeps the page break before a table in RTF', () => {
  const cell = (...content: object[]) => ({ type: 'table', attrs: { breakBefore: 'page' }, content: [{ type: 'tableRow', content: [{ type: 'tableCell', content }] }] });
  const text = { type: 'paragraph', content: [{ type: 'text', text: 'in' }] };
  for (const first of [text, { type: 'paragraph' }, { type: 'bulletList', content: [{ type: 'listItem', content: [text] }] }]) {
    const table = reopened([text, cell(first), text]).content.content![1] as any;
    expect(table.attrs.breakBefore).toBe('page');
    expect(JSON.stringify(table.content)).not.toContain('breakBefore');
  }
});

describe('a character style in RTF', () => {
  it('comes back by its name, what the text sets over it beside it', () => {
    const run = (...marks: object[]) => ({ type: 'text', text: 'x', marks });
    const style = (name: string) => ({ type: 'charStyle', attrs: { name } });
    const cases = [[style('Emphasis')], [style('Strong Emphasis')], [style('Source Text')], [style('Emphasis'), { type: 'bold' }],
      [style('Emphasis'), { type: 'textStyle', attrs: { fontStyle: 'normal' } }], [style('Source Text'), { type: 'textStyle', attrs: { fontSize: '20pt', color: '#C00000' } }]];
    for (const marks of cases) for (const type of ['paragraph', 'heading']) {
      const back = reopened([{ type, content: [run(...marks), { type: 'text', text: ' plain' }] }]).content.content![0].content!;
      const byType = (list: any[]) => [...list].sort((a, b) => a.type.localeCompare(b.type));
      // A heading is bold: bold text in it says nothing.
      expect(byType(back[0].marks!), `${type} ${JSON.stringify(marks)}`).toEqual(byType(marks.filter((m: any) => type === 'paragraph' || m.type !== 'bold')));
      expect(back[1].marks ?? []).toEqual([]);
    }
  });

  it('of the author\'s own comes back with its formatting', () => {
    const sheet = builtinStyleSheet();
    const text = { bold: true, color: '#C00000', underline: { style: 'double' as const }, letterSpacingPt: 1, caps: 'uppercase' as const };
    sheet.character['Product name'] = { name: 'Product name', parent: null, next: null, para: {}, text };
    const mark = { type: 'charStyle', attrs: { name: 'Product name' } };
    const back = reopened([{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [mark] }, { type: 'text', text: ' plain' }] }], sheet);
    expect(back.styles!.character['Product name'].text).toEqual(text);
    expect(back.content.content![0].content!.map((n: any) => n.marks ?? [])).toEqual([[mark], []]);
  });

  it('is only a look where a program ships the style or the text lacks part of it', () => {
    const text = importRtf(bytes(`${HEAD}{\\stylesheet{\\s0 Normal;}{\\*\\cs15\\additive\\i\\b Internet Link;}{\\*\\cs17\\additive\\caps Mine;}{\\*\\cs16\\additive\\i emphasis;}{\\s15\\qc Other;}}\\pard {\\cs15\\i\\b a}{\\cs17\\i a}{\\cs16\\i b}{\\cs16 c}\\par}`)).content.content![0];
    expect(text.attrs?.textAlign ?? null).toBeNull();
    expect(text.content!.map((n: any) => n.marks)).toEqual([[{ type: 'bold' }, { type: 'italic' }], [{ type: 'italic' }],
      [{ type: 'charStyle', attrs: { name: 'Emphasis' } }], [{ type: 'charStyle', attrs: { name: 'Emphasis' } }, { type: 'textStyle', attrs: { fontStyle: 'normal' } }]]);
  });
});

describe('sections in RTF', () => {
  const z = (text: string) => ({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const p = (text: string, attrs = {}) => ({ type: 'paragraph', attrs, content: [{ type: 'text', text }] });
  const base = { top: 2, bottom: 2, left: 2, right: 2 };
  const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const border = { widthPt: 3, color: '#ff0000', paddingCm: 0.5, line: 'double', from: 'page', pages: 'first' } as const;
  const mark = { text: 'DRAFT', font: 'Liberation Sans', color: '#c0c0c0', angle: 45, transparency: 50 };
  const lineNumbering = { on: true, interval: 3, distanceCm: 0.8, restart: 'page', countEmpty: true } as const;
  const body = [p('one'), p('two', { sectionBreak: true, breakBefore: 'page' }), { type: 'columns', attrs: { count: 3, gapCm: 0.8, separator: true }, content: [p('a'), p('b')] }, p('three')];
  const back = (first: object, second: object | null, page: object = {}) => {
    const sections = [{ ...EMPTY_HF_SET, header: z('H1'), footer: z('F1'), ...first }, ...(second ? [{ ...EMPTY_HF_SET, header: z('H1'), footer: z('F1'), ...second }] : [])];
    const hf = { ...sections[0], pageCount: 2, headerDistanceCm: 1.25, footerDistanceCm: 1.25, sections };
    return importRtf(bytes(rtfDocument(schema.nodeFromJSON({ type: 'doc', content: body }), { widthCm: 21, heightCm: 29.7, margins: base, hf, ...page } as never, { title: 'T' }, builtinStyleSheet())));
  };

  it('keep the second one, its columns included, in its own place', () => {
    const r = back({}, {});
    expect(r.warnings).toEqual([]);
    expect(r.hfSections).toHaveLength(2);
    expect(r.content.content!.map((n) => [n.type, n.attrs?.sectionBreak ?? false])).toEqual([['paragraph', false], ['paragraph', true], ['columns', false], ['paragraph', false]]);
    expect(r.content.content![2].attrs).toMatchObject({ count: 3, gapCm: 0.8, separator: true });
  });

  it.each<[string, object]>([
    ['paper', { format: 'A5', orientation: 'landscape' }], ['margins', { margins: { top: 1, bottom: 3, left: 2.5, right: 1.5, gutter: 1, mirrored: true } }],
    ['page numbers', { pageNumberStart: 7, pageNumberFormat: 'i' }], ['distances', { distances: { header: 0.7, footer: 0.8 } }], ['side', { startsOn: 'even' }],
    ['vertical alignment', { vAlign: 'center' }], ['zones', { header: z('H2'), footer: null }], ['first page', { differentFirstPage: true, headerFirst: z('HF'), footerFirst: z('FF') }],
    ['left pages', { differentOddEven: true, headerEven: z('HE'), footerEven: z('FE') }], ['link', { headerLinked: true, footerLinked: true }],
    ['border', { border }], ['watermark', { marks: { default: { watermark: mark } } }], ['line numbers', { lineNumbering }], ['direction', { rtl: true }],
  ])('carry a later section’s own %s', (_name, own) => {
    const plain = back({}, {}).hfSections[1] as Record<string, unknown>, read = back({}, own).hfSections;
    expect(read[1]).toMatchObject(own);
    // The first section keeps what it had; the second had none of it before.
    expect(plain).not.toMatchObject(own);
    expect(read[0].header).toMatchObject(z('H1'));
    if ('differentOddEven' in own) expect(read[0].headerEven).toMatchObject(z('H1'));
  });

  it('without a page setup of its own goes on as the one before, but for its first page', () => {
    const first = { differentFirstPage: true, headerFirst: z('HF'), footerFirst: z('FF'), differentOddEven: true, headerEven: z('HE'), footerEven: z('FE'), vAlign: 'center' };
    for (const own of [{}, first]) {
      const [one, two] = back(own, null, { decor: { background: null, border: { ...border, pages: 'first' }, watermark: null } }).hfSections;
      const running = ({ header, footer, headerEven, footerEven, vAlign }: HfSet) => ({ header, footer, headerEven, footerEven, vAlign });
      expect(one).toMatchObject({ header: z('H1'), ...own });
      expect(running(two)).toEqual(running(one));
      expect([two.differentFirstPage, two.border]).toEqual([false, false]);
    }
  });

  it('carry the document’s own page settings', () => {
    const margins = { ...base, gutter: 1, mirrored: true };
    const r = back({ vAlign: 'bottom' }, { border: false }, { margins, pageNumbering: { format: 'I', start: 5 }, lineNumbering, decor: { background: '#ffeecc', border, watermark: mark } });
    expect(r).toMatchObject({ margins, pageNumbering: { format: 'I', start: 5 }, lineNumbering, decor: { background: '#ffeecc', border, watermark: mark } });
    expect([r.hfSections[0].vAlign, r.hfSections[1].border]).toEqual(['bottom', false]);
    const picture = { src: PNG, widthPt: 100, heightPt: 80, scale: 100, washout: true };
    expect(back({}, {}, { decor: { background: null, border: null, watermark: null, picture } }).decor.picture).toMatchObject(picture);
    expect(back({}, {}, { margins: { ...base, gutter: 1, gutterTop: true } }).margins).toMatchObject({ gutter: 1, gutterTop: true });
  });
});

it('reads a columns section that leaves the page number format out as part of its section', () => {
  const body = (cols: string) => `\\sectd\\pgndec a\\par\\sect\\sectd\\sbkpage\\pgnlcrm b\\par\\sect\\sectd\\sbknone${cols}\\cols2 c\\par\\sect\\sectd\\sbknone\\pgnlcrm d\\par}`;
  const read = (cols: string) => importRtf(bytes(HEAD + body(cols)));
  expect(read('').hfSections!.map((s) => s.pageNumberFormat)).toEqual([null, 'i']);
  expect(read('').content.content!.map((n: any) => n.type)).toEqual(['paragraph', 'paragraph', 'columns', 'paragraph']);
  expect(read('\\pgndec').hfSections).toHaveLength(4);
});

it('a picture and a shape keep shadow, levels and colours in RTF', () => {
  const src = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const shadow = { x: 6.8, y: -4, blur: 3, color: '#808080', opacity: 0.4 };
  const looks: Record<string, unknown>[] = [{ shadow, brightness: 20, contrast: -35 }, { contrast: 60, colorMode: 'greyscale', wrap: 'left' }, { colorMode: 'watermark', wrap: 'left' }, { contrast: 100, brightness: -100, colorMode: 'mono' }];
  const doc = schema.nodeFromJSON({ type: 'doc', content: [
    ...looks.map((l) => ({ type: 'paragraph', content: [{ type: 'image', attrs: { src, width: 40, height: 40, ...l } }] })),
    { type: 'paragraph', content: [{ type: 'textBox', attrs: { shapeKind: 'rect', width: 90, height: 60, wrap: 'left', fillColor: '#FFFF00', shadow }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'box' }] }] }] },
  ] });
  const got: Record<string, unknown>[] = [];
  schema.nodeFromJSON(importRtf(bytes(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' }))).content).descendants((n) => {
    if (n.type.name === 'image' || n.type.name === 'textBox') got.push(Object.fromEntries(['shadow', 'brightness', 'contrast', 'colorMode'].flatMap((k) => (n.attrs[k] != null ? [[k, n.attrs[k]]] : []))));
  });
  expect(got).toEqual([...looks.map(({ wrap: _w, ...l }) => l), { shadow }]);
});

it('a shape without text stays when RTF is saved and opened', () => {
  for (const shapeKind of ['textbox', 'ellipse', 'star5']) {
    const attrs = { shapeKind, width: 90, height: 60, wrap: 'left', fillColor: '#FFFF00' };
    const doc = schema.nodeFromJSON({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'textBox', attrs, content: [{ type: 'paragraph' }] }, { type: 'text', text: 'after' }] }] });
    const result = importRtf(bytes(rtfDocument(doc, { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' })));
    const [box, text] = result.content.content![0].content!;
    expect([box.type, text.text, result.warnings], shapeKind).toEqual(['textBox', 'after', []]);
    expect(box.attrs).toMatchObject(attrs);
  }
});

describe('own paragraph styles in RTF', () => {
  const own = (name: string, parent: string, para: object, text: object, more: object = {}) => ({ name, parent, next: null, para, text, ...more });
  const sheet = builtinStyleSheet();
  sheet.paragraph.Clause = own('Clause', 'Standard', { textAlign: 'center', indent: 1, spaceBefore: 6, spaceAfter: 9, lineHeight: '1.5', keepNext: true, keepLines: true, backgroundColor: '#FFFF00',
    borderBottom: '1pt solid #FF0000', borderPadding: 3, tabStops: '4c' }, { color: '#0000FF', bold: true, fontSizePt: 14, letterSpacingPt: 1, underline: { style: 'double' }, highlight: '#00FF00' });
  sheet.paragraph.Subclause = own('Subclause', 'Clause', { textAlign: 'left', spaceAfter: 3 }, { italic: true });
  sheet.paragraph.Point = own('Point', 'Standard', { spaceAfter: 4 }, { italic: true });
  sheet.paragraph['Big Head'] = own('Big Head', 'Heading 1', { spaceBefore: 30 }, { color: '#FF0000' }, { outlineLevel: 1, next: 'Clause' });
  const text = (value: string, ...marks: object[]) => ({ type: 'text', text: value, ...(marks.length ? { marks } : {}) });
  const p = (value: string, attrs: object = {}, ...marks: object[]) => ({ type: 'paragraph', attrs, content: [text(value, ...marks)] });
  const doc = { type: 'doc', content: [
    { type: 'heading', attrs: { level: 1, styleName: 'Big Head' }, content: [text('head')] },
    p('clause', { styleName: 'Clause' }), p('sub', { styleName: 'Subclause' }), p('plain'),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p('item', { styleName: 'Point' })] }, { type: 'listItem', content: [p('apart', { styleName: 'Subclause' })] }] },
    { type: 'table', content: [{ type: 'tableRow', content: [{ type: 'tableCell', content: [p('cell', { styleName: 'Clause' })] }] }] },
    p('own', { styleName: 'Clause', textAlign: 'right', keepLines: false, backgroundColor: 'transparent' }, { type: 'textStyle', attrs: { fontWeight: 'normal', noUnderline: true } }),
  ] };
  const page = { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } };
  const blocks = (result: ReturnType<typeof importRtf>) => {
    const out: Record<string, { attrs: Record<string, unknown>; marks: any[] }> = {};
    schema.nodeFromJSON(result.content).descendants((n) => {
      if (n.isTextblock && n.textContent) out[n.textContent] = { attrs: Object.fromEntries(Object.entries(n.attrs).filter(([, v]) => v != null && v !== false)), marks: n.firstChild!.marks.map((m) => m.toJSON()) };
    });
    return out;
  };

  it('come back into the style sheet, with nothing of them left on the text', () => {
    const result = importRtf(bytes(rtfDocument(schema.nodeFromJSON(doc), page, { title: 'T' }, sheet))), got = blocks(result);
    for (const name of ['Clause', 'Subclause', 'Point', 'Big Head']) {
      const { parent, next, para, text, outlineLevel } = sheet.paragraph[name];
      expect(result.styles!.paragraph[name], name).toMatchObject({ parent, next, para, text, ...(outlineLevel ? { outlineLevel } : {}) });
    }
    expect(got.head).toMatchObject({ attrs: { level: 1, styleName: 'Big Head' }, marks: [] });
    for (const [name, style] of [['clause', 'Clause'], ['sub', 'Subclause'], ['cell', 'Clause']]) expect(got[name], name).toEqual({ attrs: { styleName: style }, marks: [] });
    expect(got.item).toEqual({ attrs: { styleName: 'Point' }, marks: [] });
    // The list places its text: a style that indents gives its look there, not its name.
    expect(got.apart.attrs).toMatchObject({ backgroundColor: '#FFFF00', spaceAfter: 3 });
    expect(got.apart.attrs).not.toHaveProperty('styleName');
    expect(got.own.attrs).toMatchObject({ styleName: 'Clause', textAlign: 'right', backgroundColor: 'transparent' });
  });

  // LibreOffice states what differs from the base, on a style (whose base may follow) and on a paragraph.
  const lo = (body: string) => importRtf(bytes(`{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Liberation Serif;}}{\\colortbl;\\red255\\green0\\blue0;}{\\stylesheet{\\s0\\snext0\\hyphpar0\\fs24 Normal;}`
    + `{\\s1\\sbasedon24\\snext0\\outlinelevel0\\fs36 heading 1;}{\\s24\\sbasedon0\\snext0\\sb240\\sa120\\keepn\\b Heading;}{\\s36\\sbasedon37\\snext0\\i\\b0 Sub;}{\\s37\\sbasedon0\\snext36\\qc\\sb120\\b\\fs28 Clause;}`
    + `{\\s38\\sbasedon1\\snext37\\cf1 Chapter;}{\\s39\\sbasedon0\\qc\\b Body Text;}}{\\*\\generator LibreOffice/26.2}\\hyphauto1 ${body}}`));
  const lines = '\\pard\\plain\\s38\\cf1 head\\par\\pard\\plain\\s36\\i\\b0 sub\\par\\pard\\plain\\s37\\qr\\b0 clause\\par\\pard\\plain\\s39 shipped\\par';

  it('come back from a file of LibreOffice, whose styles and paragraphs state differences', () => {
    const result = lo(lines), got = blocks(result), { paragraph } = result.styles!;
    expect(paragraph.Clause).toMatchObject({ parent: 'Standard', next: 'Sub', para: { textAlign: 'center', spaceBefore: 6 }, text: { bold: true, fontSizePt: 14 } });
    expect(paragraph.Sub).toMatchObject({ parent: 'Clause', next: 'Standard', para: {}, text: { bold: false, italic: true } });
    expect(paragraph.Chapter).toMatchObject({ parent: 'Heading 1', next: 'Clause', outlineLevel: 1, text: { color: '#FF0000' } });
    expect(paragraph['Body Text']).toBeUndefined();
    expect(got.head).toMatchObject({ attrs: { level: 1, styleName: 'Chapter' }, marks: [] });
    expect(got.sub).toEqual({ attrs: { styleName: 'Sub' }, marks: [] });
    expect(got.clause).toEqual({ attrs: { styleName: 'Clause', textAlign: 'right' }, marks: [{ type: 'textStyle', attrs: expect.objectContaining({ fontWeight: 'normal' }) }] });
    expect(got.shipped).toEqual({ attrs: { textAlign: 'center' }, marks: [{ type: 'bold' }] });
  });

  it('a default style without hyphenation says so of the document, unless a paragraph asks for it', () => {
    expect([lo(lines).hyphenate, blocks(lo(lines)).sub.attrs.noHyphenation]).toEqual([false, undefined]);
    const some = lo(`${lines}\\pard\\plain\\s0\\hyphpar on\\par`);
    expect([some.hyphenate, blocks(some).sub.attrs.noHyphenation, blocks(some).on.attrs.noHyphenation]).toEqual([true, true, undefined]);
  });
});
