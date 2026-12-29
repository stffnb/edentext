// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { importRtf } from '../../src/lib/import/rtf';
import { rtfDocument } from '../../src/lib/export/rtf';
import en from '../../src/lib/i18n/locales/en';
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
    expect(doc.child(1).attrs.breakBefore).toBe('page');
    expect(result.warnings).toEqual(expect.arrayContaining([en.importWarn.commentsRemoved, en.importWarn.sectionsMerged,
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
    expect(doc.child(2).attrs.listStyleType).toBe('lower-alpha-paren');
    expect(result.styles.outline?.map((l) => [l.format, l.suffix, l.displayLevels])).toEqual([['1', '. ', 1], ['1', '', 2]]);
  });

  // Truncated, spliced and garbled files, from a fixed seed: the reader never throws
  // or loops and always hands back a document the schema accepts.
  it('reads damaged input into a valid document', () => {
    const sample = `${HEAD}{\\stylesheet{\\s1 heading 1;}}{\\*\\listtable{\\list{\\listlevel\\levelnfc0{\\leveltext\\'02\\'00.;}}\\listid1}}{\\*\\listoverridetable{\\listoverride\\listid1\\ls1}}`
      + '{\\header \\pard head\\par}\\pard\\s1 Title\\par\\pard\\ls1\\ilvl0 item\\par\\trowd\\clvmgf\\cellx1500\\clmgf\\cellx3000\\clmrg\\cellx4500\\pard\\intbl a\\cell b\\cell c\\cell\\row'
      + '\\trowd\\clvmrg\\cellx1500\\cellx4500\\pard\\intbl\\cell d\\cell\\row\\pard x{\\footnote\\pard note}{\\field{\\*\\fldinst HYPERLINK "u"}{\\fldrslt link}}'
      + '{\\pict\\wmetafile8 010009000003}{\\upr{a}{\\*\\ud{b}}}\\uc2\\u8364??\\par}';
    const tokens = ['{', '}', '\\', '\\bin-40 ', '\\bin9999 ', '\\u-1 ', '\\ls9 ', '\\ilvl12 ', '\\cell ', '\\row ', '\\intbl ', '\\clvmrg ', '\\cellx-9 ', '{\\footnote ', '\\pict ', '\\par ', '\\sect ', '\\\'', '{\\*\\shpinst '];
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
