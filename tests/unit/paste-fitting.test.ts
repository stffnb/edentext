// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect, vi } from 'vitest';
import { Editor, generateHTML, getSchema } from '@tiptap/core';
import { DOMParser as PMDOMParser, DOMSerializer, Fragment, Slice, type Node as PMNode } from '@tiptap/pm/model';
import { EditorState, NodeSelection, TextSelection } from '@tiptap/pm/state';
import { CellSelection } from '@tiptap/pm/tables';
import { extensions, zoneExtensions } from '../../src/lib/editor/extensions';
import { dropRemoteImages, fitPastedSlice, localPastedHtml, PASTE_NOTICE_EVENT, withoutPictureSquares, unwrapPastedBoxes, flattenToInline, plainPastedSpaces } from '../../src/lib/editor/paste';
import { closeGroup } from '../../src/lib/editor/undo';
import { textFileContent } from '../../src/lib/import/textFormats';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { rtfDocument } from '../../src/lib/export/rtf';
import { importRtf } from '../../src/lib/import/rtf';
import { htmlToSlice } from '../../src/lib/ai/doc';
import { kitchenSinkDoc } from '../kitchenSink';

const schema = getSchema(extensions);
const para = (text: string) => schema.nodes.paragraph.create(null, schema.text(text));
const box = (attrs: Record<string, unknown>, blocks = [para('one'), para('two')]) =>
  schema.nodes.textBox.create(attrs, blocks);
const slice = (...nodes: ReturnType<typeof para>[]) => Slice.maxOpen(Fragment.fromArray(nodes), true);

describe('unwrapPastedBoxes', () => {
  it('spills the blocks of every box the paste invented', () => {
    // A paste of text plus a table gets one wrapper box per block that did not fit.
    const out = unwrapPastedBoxes(slice(box({}), box({}, [para('three')])));
    expect(out.content.childCount).toBe(3);
    expect(out.content.child(0).type.name).toBe('paragraph');
  });

  it('keeps a box that carries a size, which every real one does', () => {
    const pasted = slice(box({ width: 280, height: 120 }));
    expect(unwrapPastedBoxes(pasted)).toBe(pasted);
  });
});

describe('fitPastedSlice', () => {
  it('gives the caret\'s font to pasted runs of any format, the document still valid', () => {
    const { textStyle } = schema.marks;
    const state = EditorState.create({ schema, doc: schema.node('doc', null, [para('x')]) });
    const caret = state.apply(state.tr.setStoredMarks([textStyle.create({ fontFamily: 'Arial' })]));
    for (const name of ['bold', 'superscript', 'underline']) {
      const run = schema.text('run', [schema.marks[name].create()]);
      const text = fitPastedSlice(slice(schema.nodes.paragraph.create(null, run)), caret).content.firstChild!;
      expect(() => text.check(), name).not.toThrow();
      expect(text.firstChild!.marks.map((m) => m.attrs.fontFamily).filter(Boolean)).toEqual(['Arial']);
    }
  });
});

describe('flattenToInline', () => {
  it('joins blocks with line breaks, boxes walked into', () => {
    const out = flattenToInline(slice(para('a'), box({ width: 280 }, [para('b')])), schema);
    expect(out.content.content.map(n => (n.isText ? n.text : n.type.name)))
      .toEqual(['a', 'hardBreak', 'b']);
  });
});

describe('dropRemoteImages', () => {
  const image = (src: string) => schema.nodes.image.create({ src });

  it('removes remote URLs while preserving local image schemes', () => {
    const pasted = slice(schema.nodes.paragraph.create(null, [
      image('https://tracker.invalid/pixel.png'), image('data:image/png;base64,AA=='), image('idb:image-1'),
    ]));
    const out = dropRemoteImages(pasted);
    expect(out.content.firstChild!.childCount).toBe(2);
    expect(out.content.firstChild!.child(0).attrs.src).toMatch(/^data:/);
    expect(out.content.firstChild!.child(1).attrs.src).toMatch(/^idb:/);
  });
});

describe('localPastedHtml', () => {
  const blocks = (html: string) => {
    const body = new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body;
    const out: string[] = [];
    PMDOMParser.fromSchema(schema).parse(body).forEach(n => {
      let image = '';
      n.descendants(d => { if (d.type.name === 'image') image = 'image'; });
      out.push(`${n.type.name}:${n.textContent}${image}`);
    });
    return out;
  };
  const web = 'https://tracker.invalid';
  const data = 'data:image/png;base64,AA==';

  it('leaves the alt text of a web picture and no block it emptied, and reports the count', () => {
    let reported = 0;
    const note = (e: Event) => { reported += (e as CustomEvent).detail.images; };
    window.addEventListener(PASTE_NOTICE_EVENT, note);
    const out = blocks(`<p align="center"><a href="${web}"><picture><source srcset="${web}/a.webp"><img src="${web}/a.png" alt="Logo"></picture></a></p>`
      + `<h1><img src="${web}/b.svg" alt="Title"></h1><p><img src="/relative.png"></p><div><p><a href="${web}"><img src="//tracker.invalid/c.png"></a></p></div>`
      + `<ul><li><img src="blob:${web}/1"></li><li>item</li></ul><table><tr><td><img src="${web}/d.png"></td><td>x</td></tr></table><p>text</p>`);
    window.removeEventListener(PASTE_NOTICE_EVENT, note);
    expect(out).toEqual(['paragraph:Logo', 'heading:Title', 'bulletList:item', 'table:x', 'paragraph:text']);
    expect(reported).toBe(6);
  });

  it.each([
    ['the buttons beside a text', '<div><p>Text.</p><div><button>Copy</button><button><svg></svg>Share</button></div></div>', ['paragraph:Text.']],
    ['one in a code block, a heading and a list of its own', '<h2>Title <button>Copy link</button></h2><pre><button>Copy</button><code>x = 1</code></pre><ul><li><button>Share</button></li></ul>', ['heading:Title', 'paragraph:x = 1']],
    ['one closing a paragraph, a choice and a hidden part', '<p>Text <button>more</button></p><p><label>Sort <select><option>New</option><option>Old</option></select></label></p><p hidden>secret</p>', ['paragraph:Text', 'paragraph:Sort']],
    ['a cell stays', '<table><tr><td><button>Edit</button></td><td>x</td></tr></table>', ['table:x']],
  ])('drops the controls of a web page: %s', (_name, html, want) => { expect(blocks(html).map((b) => b.trim())).toEqual(want); });

  it.each([
    ['a word of a sentence', '<p>The <button>cell</button>, a unit.</p><p><button>Cells</button> divide.</p><ul><li>See <span><button>term</button></span> here</li></ul>', ['paragraph:The cell, a unit.', 'paragraph:Cells divide.', 'bulletList:See term here']],
    ['the title of a fold', '<h3><button aria-expanded="true">Why?</button></h3><p>Because.</p>', ['heading:Why?', 'paragraph:Because.']],
    ['a picture opened by one', `<p>a</p><button><img src="${data}">Zoom</button>`, ['paragraph:a', 'paragraph:image']],
    ['all there is', '<button>Buy</button>', ['paragraph:Buy']],
  ])('keeps what a button holds of the text: %s', (_name, html, want) => { expect(blocks(html)).toEqual(want); });

  it('keeps a picture carried as data wherever it stands, and HTML without one untouched', () => {
    const html = `<h1><img src="${data}"></h1><p><a href="${web}"><picture><source srcset="${web}/a.webp"><img src="${data}"></picture></a></p><ul><li><img src="${data}"></li></ul>`;
    expect(localPastedHtml(html)).toBe(html);
    expect(blocks(html)).toEqual(['heading:image', 'paragraph:image', 'bulletList:image']);
  });

  it.each([
    ['a bare <mark> as the yellow it shows', '<p><mark>x</mark></p>', (j: any) => j.content[0].content[0].marks[0].attrs.color === '#FFFF00'],
    ['a run that only says it is not bold or italic as no mark', '<b style="font-weight:normal" id="docs-internal-guid-1"><p><span style="font-weight:400;font-style:normal">x</span></p></b>',
      (j: any) => !JSON.stringify(j).match(/"font(Weight|Style)":"/)],
    ['un-bold inside a bold run as such', '<p><strong>a<span style="font-weight:400">x</span></strong></p>', (j: any) => JSON.stringify(j).includes('"fontWeight":"400"')],
    ['an indent past the text width as the widest one', '<p style="margin-left:9999cm;text-indent:-9999cm">x</p>', (j: any) => j.content[0].attrs.indent === 12 && j.content[0].attrs.indentFirst === -12],
  ])('reads %s', (_name, html, ok) => {
    const doc = PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body);
    expect(ok(doc.toJSON())).toBe(true);
  });

  it('carries a fetch as a square with id and alt text only; no file and no load keeps one nobody fills', () => {
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const html = localPastedHtml(`<p><img src="${web}/a.png" alt="Logo"></p><ul><li><p><img src="${web}/b.png"></p></li><li>item</li></ul>`, { view: () => null });
    vi.unstubAllGlobals();
    expect(html).not.toContain('tracker');
    const doc = PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(html, 'text/html').body);
    const json = doc.toJSON();
    const text = (j: unknown) => schema.nodeFromJSON(j).textContent;
    const images = (j: unknown) => JSON.stringify(j).split('"image"').length - 1;
    // Still being fetched here, so a load keeps both; a file shows alt text and drops the bare one's item.
    expect(images(withoutPictureSquares(json, schema, true))).toBe(2);
    const file = withoutPictureSquares({ args: [json] }, schema).args[0];
    expect([images(file), text(file), schema.nodeFromJSON(file).child(1).childCount]).toEqual([0, 'Logoitem', 1]);
    // A square whose fetch went with an earlier page settles on loading.
    const orphan = JSON.parse(JSON.stringify(json).replace(/id=%22p[0-9a-z]+/g, 'id=%22pgone0000x'));
    expect(text(withoutPictureSquares(orphan, schema, true))).toBe('Logoitem');
  });
});

// Clipboard HTML and RTF as Microsoft Word writes them, cut down to what matters.
describe('a paste from Word', () => {
  const marker = (font: string, text: string) => `<!--[if !supportLists]--><span style='font-family:${font}'><span style='mso-list:Ignore'>${text}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><!--[endif]-->`;
  const item = (list: string, level: number, mark: string, text: string, cls = 'MsoListParagraphCxSpMiddle') =>
    `<p class=${cls} style='margin-left:${36 * level}.0pt;mso-add-space:auto;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'>${mark}<span lang=EN-US>${text}<o:p></o:p></span></p>`;
  const page = (style: string, body: string) => `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta name=Generator content="Microsoft Word 15"><style><!--
p.MsoListParagraph {margin-left:36.0pt;}
${style}
--></style></head><body lang=EN-US><!--StartFragment-->${body}<!--EndFragment--></body></html>`;
  const parse = (html: string) => PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body);
  const lists = (doc: ReturnType<typeof parse>) => {
    const out: string[] = [];
    doc.forEach(function walk(n) {
      if (n.type.name === 'bulletList' || n.type.name === 'orderedList') {
        out.push(`${n.type.name}${n.attrs.start > 1 ? `@${n.attrs.start}` : ''}${n.attrs.listStyleType ? `:${n.attrs.listStyleType}` : ''}[`);
        n.forEach((li) => { out.push(li.firstChild!.textContent); li.forEach((c, _o, i) => { if (i) walk(c); }); });
        out.push(']');
      } else out.push(n.textContent);
    });
    return out.join(' ');
  };

  it('turns its list paragraphs into lists by the kind, level and count each list defines', () => {
    const style = `@list l0:level1 {mso-level-number-format:bullet;mso-level-text:\\F0B7;font-family:Symbol;}
@list l0:level2 {mso-level-number-format:bullet;mso-level-text:o;font-family:"Courier New";}
@list l1:level1 {mso-level-tab-stop:none;text-indent:-18.0pt;}
@list l1:level2 {mso-level-number-format:alpha-lower;}
@list l2:level1 {mso-level-number-format:roman-upper;mso-level-text:"%1\\)";}`;
    const doc = parse(page(style, item('l0', 1, marker('Symbol', '·'), 'Apples', 'MsoListParagraphCxSpFirst')
      + item('l0', 2, marker('"Courier New"', 'o'), 'Green') + item('l0', 1, marker('Symbol', '·'), 'Pears', 'MsoListParagraphCxSpLast')
      + '<p class=MsoNormal>Between</p>'
      + item('l1', 1, marker('Calibri', '1.'), 'First') + item('l1', 2, marker('Calibri', 'a.'), 'Sub') + item('l1', 1, marker('Calibri', '2.'), 'Second')
      + item('l2', 1, marker('Calibri', 'I)'), 'Roman')
      + '<p class=MsoNormal>Again</p>' + item('l1', 1, marker('Calibri', '3.'), 'Third')));
    expect(lists(doc)).toBe('bulletList[ Apples bulletList[ Green ] Pears ] Between orderedList[ First orderedList[ Sub ] Second ]'
      + ' orderedList:upper-roman-paren[ Roman ] Again orderedList@3[ Third ]');
  });

  it('reads the kind off the marker where the style block is missing', () => {
    const doc = parse(`<body>${item('l3', 1, marker('Symbol', '·'), 'Dot')}${item('l3', 1, marker('Symbol', '·'), 'Dash')}<p>x</p>${item('l4', 1, marker('Calibri', 'a)'), 'Letter')}</body>`);
    expect(lists(doc)).toBe('bulletList[ Dot Dash ] x orderedList:lower-alpha-paren[ Letter ]');
    // A marker in its mso-list:Ignore span alone, without the conditional comment around it.
    const bare = parse(`<body>${item('l5', 1, "<span style='mso-list:Ignore'>i.</span>", 'Roman')}</body>`);
    expect(lists(bare)).toBe('orderedList:lower-roman[ Roman ]');
  });

  it('opens a list met at a deeper level with items without a label for the levels it skips', () => {
    const style = '@list l0:level1 {mso-level-number-format:alpha-lower;}\n@list l0:level2 {mso-level-number-format:bullet;}';
    const doc = parse(page(style, item('l0', 2, marker('Symbol', '·'), 'Deep') + item('l0', 1, marker('Calibri', 'a.'), 'Top')));
    expect(doc.childCount).toBe(1);
    const list = doc.firstChild!;
    expect([list.type.name, list.attrs.listStyleType, list.childCount]).toEqual(['orderedList', 'lower-alpha', 2]);
    expect([list.firstChild!.firstChild!.type.name, list.firstChild!.textContent, list.lastChild!.textContent]).toEqual(['bulletList', 'Deep', 'Top']);
  });

  // A 1x1 PNG, as RTF writes picture bytes: hex beside the picture's own control words.
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
  const hex = Buffer.from(png, 'base64').toString('hex').replace(/(.{64})/g, '$1\r\n');
  const pict = `{\\*\\shppict{\\pict{\\*\\picprop\\shplid1025{\\sp{\\sn shapeType}{\\sv 75}}}\\picscalex100\\picscaley100\\picw26\\pich26\\picwgoal15\\pichgoal15\\pngblip\\bliptag-1460232473{\\*\\blipuid a8f5b4e7c0c3e8d1a8f5b4e7c0c3e8d1}${hex}}}`
    + '{\\nonshppict{\\pict\\picscalex100\\picw26\\pich26\\wmetafile8 010009000003}}';
  const rtf = `{\\rtf1\\ansi\\ansicpg1252\\deff0{\\fonttbl{\\f0 Calibri;}}\\pard Before ${pict} middle ${pict}\\par}`;
  const img = (n: number) => `<!--[if gte vml 1]><v:shape id="Picture_x0020_${n}"><v:imagedata src="file:///C:/Users/x/AppData/Local/Temp/msohtmlclip1/01/clip_image00${n}.png" o:title=""/></v:shape><![endif]--><!--[if !vml]--><img width=20 height=20 src="file:///C:/Users/x/AppData/Local/Temp/msohtmlclip1/01/clip_image00${n}.png" alt="Pic ${n}" v:shapes="Picture_x0020_${n}"><!--[endif]-->`;
  const html = page('', `<p class=MsoNormal>Before ${img(1)} middle ${img(2)}</p>`);
  const pasting = (data: string, run: () => void) => {
    window.dispatchEvent(Object.assign(new Event('paste'), { clipboardData: { getData: (t: string) => (t === 'text/rtf' ? data : '') } }));
    run();
  };
  const pictures = (doc: ReturnType<typeof parse>) => {
    const out: string[] = [];
    doc.descendants((n) => { if (n.type.name === 'image') out.push(n.attrs.src.slice(0, 22)); });
    return { out, text: doc.textContent };
  };

  it('takes its pictures from the clipboard RTF in order, and leaves the alt text where that cannot be matched', () => {
    pasting(rtf, () => expect(pictures(parse(html))).toEqual({ out: ['data:image/png;base64,', 'data:image/png;base64,'], text: 'Before  middle ' }));
    pasting(`{\\rtf1 ${pict}}`, () => expect(pictures(parse(html))).toEqual({ out: [], text: 'Before Pic 1 middle Pic 2' }));
    expect(pictures(parse(html))).toEqual({ out: [], text: 'Before Pic 1 middle Pic 2' });
  });
});

describe('a paste from a web page', () => {
  const doc = (html: string) => PMDOMParser.fromSchema(schema)
    .parse(new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body);
  const runs = (html: string) => {
    const out: Record<string, unknown>[] = [];
    doc(html).descendants((n) => {
      if (!n.isText) return;
      const ts = n.marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
      out.push({ text: n.text, highlight: n.marks.find((m) => m.type.name === 'highlight')?.attrs.color, color: ts.color ?? undefined, font: ts.fontFamily ?? undefined });
    });
    return out.filter((r) => r.text!.toString().trim());
  };

  it('keeps a run\'s background as its highlight and a named colour as hex', () => {
    expect(runs('<p><span style="background-color: yellow">a</span> <span style="background: rgb(0, 255, 0); color: red">b</span> <span style="background-color: transparent">c</span></p>'))
      .toEqual([{ text: 'a', highlight: '#FFFF00' }, { text: 'b', highlight: '#00FF00', color: '#FF0000' }, { text: 'c' }]);
    // No colour at all: a keyword, or one fully transparent.
    for (const bg of ['white', '#fff', '#FFFFFF', 'rgb(255, 255, 255)', 'rgba(0, 0, 0, 0)', 'initial', 'inherit', '#ff000000', '#f000']) {
      expect(runs(`<p><span style="background-color: ${bg}">d</span></p>`), bg).toEqual([{ text: 'd' }]);
    }
    // A translucent one is what it shows on the page, never its full strength.
    for (const bg of ['rgba(0, 0, 0, 0.2)', '#0003', '#00000033']) {
      expect(runs(`<p><code style="background-color: ${bg}; font-family: ui-monospace, Menlo">d</code></p>`), bg)
        .toEqual([{ text: 'd', highlight: '#CCCCCC', font: 'Liberation Mono' }]);
    }
    // White is the page, not a highlight, also on a mark.
    for (const bg of ['white', '#fff', 'rgb(255, 255, 255)']) {
      expect(runs(`<p><mark style="background-color: ${bg}">d</mark></p>`), bg).toEqual([{ text: 'd' }]);
    }
  });

  it('indents a quote and a margin, and sets code in the monospaced font', () => {
    const blocks: Record<string, unknown>[] = [];
    doc('<blockquote><p>q</p><blockquote><p>qq</p></blockquote></blockquote><p style="margin-left: 72pt; text-indent: -36pt">m</p><pre>x\ny</pre>')
      .forEach((n) => blocks.push({ style: n.attrs.styleName ?? undefined, indent: n.attrs.indent ?? undefined, first: n.attrs.indentFirst ?? undefined }));
    expect(blocks).toEqual([{ style: 'Quotations' }, { style: 'Quotations', indent: 2 }, { indent: 2.54, first: -1.27 }, {}]);
    expect(runs('<pre>x</pre><p>a <code>b</code></p>').map((r) => r.font)).toEqual(['Liberation Mono', undefined, 'Liberation Mono']);
    // A quote's loose text or div and an indented div, as a mail's quoted reply has them.
    const looks: Record<string, unknown>[] = [];
    doc('<blockquote>bare <b>q</b><p>p</p>tail</blockquote><blockquote style="margin: 0 0 0 .8ex"><div>mail</div></blockquote><div style="margin-left: 1in">d</div>')
      .forEach((n) => looks.push({ text: n.textContent, style: n.attrs.styleName ?? undefined, indent: n.attrs.indent ?? undefined }));
    expect(looks).toEqual([{ text: 'bare q', style: 'Quotations' }, { text: 'p', style: 'Quotations' }, { text: 'tail', style: 'Quotations' },
      { text: 'mail', style: 'Quotations' }, { text: 'd', indent: 2.54 }]);
  });
});

describe('a paste\'s blank lines and column widths', () => {
  const parse = (html: string) => PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(localPastedHtml(html), 'text/html').body);

  it('reads a line break between blocks as one empty paragraph, one in a text as a break', () => {
    const lines = (html: string) => { const out: string[] = []; parse(html).forEach((n) => out.push(n.textBetween(0, n.content.size, '', '|'))); return out; };
    expect(lines('<b style="font-weight:normal"><p>a</p><br /><p>b</p><br><br><ul><li>c</li></ul></b>')).toEqual(['a', '', 'b', '', '', 'c']);
    expect(lines('<p>a<br>b</p><div>c<br>d</div>')).toEqual(['a|b', 'c|d']);
  });

  it('gives each column the width a spanning col states', () => {
    const widths: unknown[] = [];
    parse('<table><col width="64" span="2"><col width="200"><tr><td>a</td><td>b</td><td>c</td></tr></table>')
      .descendants((n) => { if (n.type.name === 'tableCell') widths.push(n.attrs.colwidth); });
    expect(widths).toEqual([[64], [64], [200]]);
  });
});

describe('a pasted table and block keep what they state', () => {
  const parse = (html: string, room?: number) => PMDOMParser.fromSchema(schema)
    .parse(new DOMParser().parseFromString(localPastedHtml(html, room ? { view: () => null, room: () => room } : undefined), 'text/html').body);
  const table = (html: string, room?: number) => {
    let margin = 0;
    const cells: { text: string; lines: string; width: number | undefined; marks: string }[] = [];
    parse(html, room).descendants((n) => {
      if (n.type.name === 'table') margin = n.attrs.marginRight;
      if (n.type.name !== 'tableCell') return;
      const sides = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'].map((s) => n.attrs[s] as string | null);
      let marks = '';
      n.descendants((t) => { if (t.isText) marks = t.marks.map((m) => (m.type.name === 'textStyle' ? m.attrs.color ?? '' : m.type.name)).filter(Boolean).join(' '); });
      cells.push({ text: n.textContent, lines: sides.map((v) => (v == null ? '?' : v === 'none' ? '-' : v)).join('|'), width: n.attrs.colwidth?.[0], marks });
    });
    return { margin, cells };
  };

  it('from a spreadsheet: the lines, formats and widths of its cells, none it does not have', () => {
    const excel = `<html xmlns:x="urn:schemas-microsoft-com:office:excel"><head><style><!--table {mso-displayed-decimal-separator:"\\.";}
td {padding-top:1px; color:black; font-size:11.0pt; border:none; white-space:nowrap;}
.xl65 {font-weight:700; color:#C00000;}
.xl66 {border:.5pt solid windowtext;}
.xl67 {border-top:none; border-bottom:.5pt hairline windowtext;}
--></style></head><body><table border=0 cellpadding=0 cellspacing=0 width=192 style='border-collapse:collapse;width:144pt'>
<col width=64 span=2 style='width:48pt'><col width=64 style='width:48pt'>
<tr height=20><td height=20 class=xl65 width=64>Head</td><td width=64>b</td><td class=xl66 width=64>c</td></tr>
<tr height=20><td height=20>d</td><td class=xl67>e</td><td>f</td></tr></table></body></html>`;
    const { margin, cells } = table(excel, 640);
    const line = '0.5pt solid #000000';
    expect(cells).toEqual([
      { text: 'Head', lines: '-|-|-|-', width: 64, marks: '#C00000 bold' },
      { text: 'b', lines: `-|${line}|-|-`, width: 64, marks: '' },
      { text: 'c', lines: [line, line, line, line].join('|'), width: 64, marks: '' },
      { text: 'd', lines: '-|-|-|-', width: 64, marks: '' },
      { text: 'e', lines: `-|-|${line}|-`, width: 64, marks: '' },
      { text: 'f', lines: `${line}|-|-|-`, width: 64, marks: '' },
    ]);
    expect(margin).toBeCloseTo((640 - 192) * 2.54 / 96, 2);
    // One wider than the line is fitted to it, and so is one that says it fills it.
    expect(table(excel, 150).margin).toBe(0);
    expect(table('<table border="0" width="100%"><col width="50"><tr><td>a</td></tr></table>', 640).margin).toBe(0);
  });

  it('from a word processor: a table with and without lines, its widths stated on the cells', () => {
    const word = (border: number, td: string) => `<table class=MsoTableGrid border=${border} style='border-collapse:collapse;border:none'>
<tr><td width=100 style='width:75.0pt;${td}'><p class=MsoNormal>a</p></td><td width=300 style='width:225.0pt;${td}'><p class=MsoNormal>b</p></td></tr></table>`;
    const grid = table(word(1, 'border:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt;padding:0cm 5.4pt 0cm 5.4pt'));
    expect(grid.cells.map((c) => [c.lines, c.width])).toEqual([100, 300].map((w) => [Array(4).fill('0.5pt solid #000000').join('|'), w]));
    expect(table(word(0, 'padding:0cm 5.4pt 0cm 5.4pt')).cells.map((c) => [c.lines, c.width])).toEqual([['-|-|-|-', 100], ['-|-|-|-', 300]]);
    // A table that says nothing of lines keeps the editor's.
    expect(table('<table><tr><td>a</td></tr></table>').cells[0].lines).toBe('?|?|?|?');
  });

  // What repeats on the page is the table's own attr; every file says the same, and no more.
  it('its header rows, in each way of bringing HTML in and through each format', async () => {
    const td = (n: number, tag = 'td') => `<tr>${`<${tag}>x</${tag}>`.repeat(n)}</tr>`;
    const body = td(2).repeat(3);
    const cases: [string, string, (number | null)[]][] = [
      ['a thead', `<table><thead>${td(2, 'th')}</thead><tbody>${body}</tbody></table>`, [1]],
      ['a thead of plain cells', `<table><thead>${td(2)}${td(2)}</thead><tbody>${body}</tbody></table>`, [2]],
      ['rows of th', `<table><tbody>${td(2, 'th')}${td(2, 'th')}${body}</tbody></table>`, [2]],
      ['a merged header', `<table><tr><th rowspan="2">x</th><th>x</th></tr><tr><td>x</td></tr>${body}</table>`, [2]],
      ['a th beside each row', `<table>${'<tr><th>x</th><td>x</td></tr>'.repeat(3)}</table>`, [null]],
      ['a header column under a header', `<table>${td(2, 'th')}${'<tr><th>x</th><td>x</td></tr>'.repeat(3)}</table>`, [1]],
      ['nothing but th', `<table>${td(2, 'th').repeat(3)}</table>`, [null]],
      ['a table in a header cell', `<table><thead><tr><th><table>${body}</table></th></tr></thead><tbody>${td(1)}</tbody></table>`, [1, null]],
    ];
    const heads = (content: unknown) => {
      const out: (number | null)[] = [];
      schema.nodeFromJSON(content).descendants((n) => { if (n.type.name === 'table') out.push(n.attrs.repeatHeader == null ? null : Number(n.attrs.repeatHeader)); });
      return out;
    };
    for (const [name, html, want] of cases) {
      const doc = parse(html).toJSON();
      expect(heads(doc), name).toEqual(want);
      expect(heads(textFileContent(new TextEncoder().encode(html), 'html', schema)), `${name}, a file`).toEqual(want);
      const slice = htmlToSlice(html, EditorState.create({ schema }));
      expect(heads({ type: 'doc', content: slice.content.toJSON() }), `${name}, the assistant`).toEqual(want);
      expect(heads(importOdt(await buildOdt(doc)).content), `${name}, ODT`).toEqual(want);
      expect(heads(importDocx(await buildDocx(doc)).content), `${name}, DOCX`).toEqual(want);
    }
    const rtf = importRtf(new TextEncoder().encode(rtfDocument(parse(cases[1][1]), { widthCm: 21, heightCm: 29.7, margins: { top: 2, right: 2, bottom: 2, left: 2 } }, { title: 'x' }))).content;
    expect(heads(rtf)).toEqual([2]);
    expect(JSON.stringify(rtf), 'a header cell bold only where its text is').not.toContain('"bold"');
  });

  it('its cells their alignment; header cells bold and centred, where nothing else is stated', () => {
    const looks = (html: string, format: 'html' | 'markdown' = 'html') => {
      const out: string[] = [];
      schema.nodeFromJSON(textFileContent(new TextEncoder().encode(html), format, schema)).descendants((n) => {
        if (n.isTextblock && n.textContent) out.push([n.textContent, n.attrs.textAlign ?? 'left', ...(n.firstChild!.marks.some((m) => m.type.name === 'bold') ? ['bold'] : [])].join(' '));
      });
      return out;
    };
    const table = (head: string, tr = '') => `<table><tr${tr}>${head}</tr><tr><td>x</td></tr></table>`;
    expect(looks(table('<th>a</th><th><p>b</p></th><th style="text-align:left">c</th><th style="font-weight:normal" align="right">d</th><td>e</td>')))
      .toEqual(['a center bold', 'b center bold', 'c left bold', 'd right', 'e left', 'x left']);
    expect(looks(table('<th>a</th>', ' style="font-weight:400" align="right"')).slice(0, 1)).toEqual(['a right']);
    expect(looks(`<style>table th, td { text-align: left }</style>${table('<th>a</th>')}`).slice(0, 1)).toEqual(['a left bold']);
    // What a spreadsheet and a web page state on cells and rows, not over a paragraph's own.
    expect(looks('<table style="text-align:center"><tr><td align=right>1</td><td><div>2</div></td><td><p style="text-align:left">3</p><p>4</p></td></tr><tr style="text-align:right"><td>5</td></tr></table>'))
      .toEqual(['1 right', '2 center', '3 left', '4 center', '5 right']);
    expect(looks('|a|b|c|\n|---|:-:|--:|\n|1|2|3|\n', 'markdown')).toEqual(['a left', 'b center', 'c right', '1 left', '2 center', '3 right']);
  });

  it('a paragraph its line spacing, a block its own colour', () => {
    const spacing = (css: string) => parse(`<p style="${css}">x</p>`).firstChild!.attrs.lineHeight;
    expect(['line-height:150%', 'line-height:1.38', 'line-height:1.15', 'line-height:100%', 'line-height:normal', 'line-height:24px', 'line-height:18.0pt;mso-line-height-rule:exactly', 'line-height:0'].map(spacing))
      .toEqual(['1.5', '1.2', null, null, null, 'min:18pt', '18pt', null]);
    const colors: unknown[] = [];
    parse('<h2 style="color:#c00000">a <b>b</b> <a href="https://x.org/">link</a></h2><p style="color:rgb(0, 0, 0)">c</p><ul style="color:red"><li style="color:blue">d</li></ul>'
      + '<p style="color:#F0F6FC;background-color:#0D1117">e</p><table><tr><td style="color:#fff;background-color:#1F4E79">f</td><td style="color:#fff">g</td></tr></table>')
      .descendants((n) => { if (n.isText && n.text!.trim()) colors.push([n.text!.trim(), n.marks.find((m) => m.type.name === 'textStyle')?.attrs.color ?? null]); });
    expect(colors).toEqual([['a', '#C00000'], ['b', '#C00000'], ['link', null], ['c', null], ['d', '#0000FF'],
      // Light text only where its ground comes along.
      ['e', null], ['f', '#FFFFFF'], ['g', null]]);
  });
});

describe('a copy pasted back into the editor', () => {
  it('keeps every run format, one carried only by a data or lang attribute too', () => {
    const runs: Record<string, unknown>[] = [
      { textFxRaw: [{ n: 'props3d', a: { extrusionH: '57150' } }] }, { lang: 'en-GB' }, { langAsian: 'ja-JP' },
      { color: '#C00000' }, { textGlow: { color: '#FFC000', alpha: 0.6, radiusPt: 8 } },
    ];
    for (const attrs of runs) {
      const p = schema.nodes.paragraph.create(null, schema.text('run', [schema.marks.textStyle.create(attrs)]));
      const dom = document.createElement('div');
      dom.append(DOMSerializer.fromSchema(schema).serializeFragment(Fragment.from(p)));
      const back = PMDOMParser.fromSchema(schema).parse(dom).firstChild!.firstChild!;
      expect([JSON.stringify(attrs), back.marks.map((m) => m.toJSON())]).toEqual([JSON.stringify(attrs), [schema.marks.textStyle.create(attrs).toJSON()]]);
    }
  });
});

// A triple click selects the cell itself.
describe('a paste over selected cells', () => {
  const [ROW, NEXT] = ['<table><tr><td style="background-color:#ffff00" data-formula="=B1"><p>a</p></td><td><p>b</p></td></tr>', '<tr><td colspan="2"><p>c</p></td></tr></table><p>end</p>'];
  const open = (html: string) => new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: html });
  const paste = (e: Editor, html: string) => e.view.pasteHTML(html, new Event('paste') as ClipboardEvent);
  const inTable = (e: Editor) => { const out: [number, PMNode][] = []; e.state.doc.descendants((n, pos) => { if (n.type.name === 'tableCell') out.push([pos, n]); }); return out; };
  const tree = (n: PMNode): string => (n.isText ? n.text! : `${n.type.name}(${n.children.map(tree).join()})`);
  it.each([
    ['a list', '<ul><li>P</li><li>Q</li></ul>'], ['one item', '<ul><li>P</li></ul>'], ['a numbered list', '<ol start="3"><li>P</li><li>Q</li></ol>'], ['a sub-list', '<ul><li>P<ul><li>Q</li></ul></li></ul>'],
    ['text and a list', '<p>o</p><ul><li>P</li></ul>'], ['a heading', '<h2>P</h2><p>Q</p>'], ['a quote', '<blockquote><p>P</p><p>Q</p></blockquote>'], ['code', '<pre><code>P\nQ</code></pre>'], ['text', '<p>P</p>'],
  ])('puts %s in as into an empty paragraph, and the cells stay', (_name, html) => {
    const plain = open('<p></p>');
    paste(plain, html);
    const want = plain.state.doc.children.map(tree);
    for (const [first, last, filled] of [[0, 0, [0]], [0, 1, [0, 1]], [2, 2, [2]], [0, 2, [0, 1, 2]]] as [number, number, number[]][]) {
      const e = open(ROW + NEXT), was = inTable(e);
      e.view.dispatch(e.state.tr.setSelection(CellSelection.create(e.state.doc, was[first][0], was[last][0])));
      paste(e, html);
      const now = inTable(e).map(([, n]) => n);
      expect(now.map((n) => n.attrs)).toEqual(was.map(([, n], i) => (filled.includes(i) ? { ...n.attrs, formula: null } : n.attrs)));
      for (const i of filled) expect(now[i].children.map(tree)).toEqual(want);
    }
  });
});

// A merged cell reaches into rows no cell of the paste starts in.
describe('a merged cell pasted', () => {
  const grid = (e: Editor) => { const rows: string[] = []; e.state.doc.descendants((n) => { if (n.type.name === 'tableRow') rows.push(n.children.map((c) => `${c.textContent}${c.attrs.rowspan}`).join(' ')); }); return rows; };
  const table = (...rows: string[]) => `<table>${rows.map((r) => `<tr>${r.split(' ').filter(Boolean).map((c) => `<td${c[1] ? ` rowspan="${c[1]}"` : ''}><p>${c[0]}</p></td>`).join('')}</tr>`).join('')}</table><p>end</p>`;
  it.each([
    ['beside a cell of the row below, reaching down', table('a b', 'c d'), 'P2', ['P2 b1', 'd1']],
    ['where nothing else holds the row below', table('a', 'c'), 'P2', ['P1', 'c1']],
    ['beside another merged cell', table('a b2', 'c'), 'P2', ['P1 b2', 'c1']],
    ['as wide as the table', table('a b', 'c d'), 'P2 Q2', ['P1 Q1', 'c1 d1']],
  ])('%s', (_name, html, row, want) => {
    const e = new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: html });
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 4)));
    e.view.pasteHTML(table(row).replace('<p>end</p>', ''), new Event('paste') as ClipboardEvent);
    expect(grid(e)).toEqual(want);
  });

  it('copied alone goes in as one row, and a row merged cells fill whole stays as it is', () => {
    const open = (html: string) => new Editor({ element: document.body.appendChild(document.createElement('div')), extensions, content: html });
    const from = open(table('b2 x', 'c'));
    from.view.dispatch(from.state.tr.setSelection(CellSelection.create(from.state.doc, 2)));
    const copy = from.view.serializeForClipboard(from.state.selection.content()).dom.innerHTML;
    const e = open(table('a', 'c'));
    e.view.dispatch(e.state.tr.setSelection(TextSelection.create(e.state.doc, 4)));
    e.view.pasteHTML(copy, new Event('paste') as ClipboardEvent);
    expect(grid(e)).toEqual(['b1', 'a1', 'c1']);
    const full = open(table('a2 b2', '', 'c d'));
    full.commands.insertContentAt(4, 'x');
    expect(grid(full)).toEqual(['xa2 b2', '', 'c1 d1']);
  });
});

describe('a pasted value that ends up in a style', () => {
  it.each([
    ['line spacing', '<p data-line-height="1; position: fixed">x</p>'],
    ['block font size', '<p data-block-font-size="9pt; position: fixed">x</p>'],
    ['bullet', `<ul data-bullet='x"; position: fixed; --e: "'><li><p>x</p></li></ul>`],
  ])('adds no declaration of its own: %s', (_name, html) => {
    const dom = document.createElement('div');
    dom.innerHTML = html;
    const back = document.createElement('div');
    back.innerHTML = generateHTML(PMDOMParser.fromSchema(schema).parse(dom).toJSON(), extensions);
    expect([...back.querySelectorAll<HTMLElement>('*')].map((el) => el.style.position).join('')).toBe('');
    expect(back.textContent).toBe('x');
  });
});

describe('plainPastedSpaces', () => {
  it('gives a block joined only by no-break spaces plain ones', () => {
    const out = plainPastedSpaces(slice(para('the\u00a0the\u00a0end'), para('10\u00a0ms and more')));
    expect(out.content.child(0).textContent).toBe('the the end');
    // Ordinary spaces beside it: the no-break one was meant.
    expect(out.content.child(1).textContent).toBe('10\u00a0ms and more');
  });
});

describe('a pasted or browser-styled size', () => {
  it('reads a px size as the pt the model and both formats count in', async () => {
    const { DOMParser } = await import('@tiptap/pm/model');
    const html = new window.DOMParser().parseFromString('<p><span style="font-size: 18.6667px">a</span><span style="font-size: 11pt">b</span></p>'
      + '<p data-block-font-size="0pt"><span style="font-size: 0px">c</span><span style="font-size: 0.01px">d</span></p>', 'text/html');
    const doc = DOMParser.fromSchema(schema).parse(html.body);
    const sizes: unknown[] = [];
    doc.descendants((n) => { if (n.isText) sizes.push(n.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize); });
    // No text is of size 0, as the browser styles what it joins out of a page gap.
    expect(sizes.map((s) => s ?? null)).toEqual(['14pt', '11pt', null, '1pt']);
    expect(doc.child(1).attrs.fontSize).toBeNull();
  });
});

// A copy here keeps what a picture holds for a save: the file's own metafile and a chart's
// parts, also for a group's member and a picture in a text box. Other HTML never has them.
describe('the editor’s own clipboard', () => {
  const original = `data:image/x-emf;base64,${btoa(' EMF'.repeat(2000))}`;
  const object = { format: 'docx', kind: 'chart', type: 't', parts: [{ path: 'word/charts/chart1.xml', type: 'x', data: 'AAAA' }] };
  const chart = { kind: 'bar', title: 'T', categories: ['a'], series: [{ name: 's', color: '#f00', values: [1] }], stacked: false, legend: false };
  const pic = (attrs: Record<string, unknown>) => schema.nodes.image.create({ src: 'data:image/png;base64,AA==', width: 40, height: 20, ...attrs });
  const kept = (n: { attrs: Record<string, unknown> }) => ({ original: n.attrs.original, object: n.attrs.object });
  const pictures = (f: Fragment) => {
    const out: Record<string, unknown>[] = [];
    f.descendants((n) => { if (n.type.name === 'image') out.push(kept(n)); });
    return out;
  };
  const content = Fragment.from(schema.nodes.paragraph.create(null, [
    pic({ original }), pic({ object, chart }),
    schema.nodes.frameGroup.create({ width: 80, height: 20 }, [pic({ original, wrap: 'through' }), pic({ wrap: 'through' })]),
    box({ width: 100, height: 50 }, [schema.nodes.paragraph.create(null, pic({ original }))]),
  ]));
  const want = [{ original, object: null }, { original: null, object }, { original, object: null }, { original: null, object: null }, { original, object: null }];

  it('carries them through a copy and a paste, into another tab too', async () => {
    const { selfContainedSerializer } = await import('../../src/lib/export/textExport');
    const { boxClipboardSerializer } = await import('../../src/lib/editor/extensions/textBox');
    const host = document.createElement('div');
    host.appendChild(selfContainedSerializer(boxClipboardSerializer(schema), () => null).serializeFragment(content));
    const body = new DOMParser().parseFromString(localPastedHtml(host.innerHTML), 'text/html').body;
    expect(pictures(PMDOMParser.fromSchema(schema).parse(body).content)).toEqual(want);
    expect(pictures(content)).toEqual(want);
    // A picture bullet's own metafile rides its list.
    const bulletImage = { src: 'data:image/png;base64,AA==', width: 9, height: 9, original };
    const list = schema.nodes.bulletList.create({ bulletImage }, schema.nodes.listItem.create(null, para('item')));
    const out = document.createElement('div');
    out.appendChild(selfContainedSerializer(boxClipboardSerializer(schema), () => null).serializeFragment(Fragment.from(list)));
    const back = PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(out.innerHTML, 'text/html').body);
    expect(back.firstChild!.attrs.bulletImage).toEqual(bulletImage);
    const plain = document.createElement('div');
    plain.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(Fragment.from(list)));
    expect(plain.innerHTML).not.toContain('x-emf');
  });

  // In a session the picture's original, a chart's large part and a bullet's picture are keys
  // (collab/pictures.ts); the clipboard gets their data.
  it('carries a session\'s keyed ones as data', async () => {
    const { selfContainedSerializer } = await import('../../src/lib/export/textExport');
    const { boxClipboardSerializer } = await import('../../src/lib/editor/extensions/textBox');
    const { mapSrcs, imageKey, holdImage, fetchImagesWith } = await import('../../src/lib/storage/imageStore');
    const big = { ...object, parts: [...object.parts, { path: 'word/embeddings/s.xlsx', type: 'x', data: 'UEsDB'.repeat(2000) }] };
    const bulletImage = { src: `data:image/png;base64,${'Q'.repeat(6000)}`, width: 9, height: 9, original };
    const plainDoc = [pic({ original, object: big }).toJSON(), schema.nodes.bulletList.create({ bulletImage }, schema.nodes.listItem.create(null, para('item'))).toJSON()];
    fetchImagesWith(() => {});
    const keyed = mapSrcs(plainDoc, (v) => { const k = imageKey(v); if (k) holdImage(k, v); return k ? `idb:${k}` : v; }) as typeof plainDoc;
    expect(JSON.stringify(keyed)).not.toContain('UEsDB');
    const frag = Fragment.from([schema.nodes.paragraph.create(null, schema.nodeFromJSON(keyed[0])), schema.nodeFromJSON(keyed[1])]);
    const host = document.createElement('div');
    host.appendChild(selfContainedSerializer(boxClipboardSerializer(schema), () => null).serializeFragment(frag));
    fetchImagesWith(null);
    const back = PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(localPastedHtml(host.innerHTML), 'text/html').body);
    expect(pictures(back.content)).toEqual([{ original, object: big }]);
    expect(back.lastChild!.attrs.bulletImage).toEqual(bulletImage);
  });

  it('leaves them out of every other HTML, and takes none that is not one', () => {
    const host = document.createElement('div');
    host.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(content));
    expect(host.innerHTML).not.toMatch(/data-original|data-object|x-emf/);
    const forged = `<p><img src="data:image/png;base64,AA==" data-original="data:image/png;base64,AA==" data-object="{&quot;format&quot;:&quot;docx&quot;}"></p>`;
    expect(pictures(PMDOMParser.fromSchema(schema).parse(new DOMParser().parseFromString(forged, 'text/html').body).content))
      .toEqual([{ original: null, object: null }]);
  });
});

it('a copied frame, field or formula comes back with the marks it had', () => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  const open = (content: object) => new Editor({ element: document.createElement('div'), extensions, content });
  const from = open(kitchenSinkDoc()), changed = new Set<string>();
  const marks = (n: PMNode) => n.marks.map((m) => m.type.name).sort().join();
  let copied = 0;
  from.state.doc.descendants((node, pos) => {
    if (!node.isInline || node.isText || !NodeSelection.isSelectable(node)) return;
    copied++;
    const { dom } = from.view.serializeForClipboard(NodeSelection.create(from.state.doc, pos).content());
    const to = open({ type: 'doc', content: [{ type: 'paragraph' }] });
    to.view.pasteHTML(dom.innerHTML, new Event('paste') as ClipboardEvent);
    to.state.doc.descendants((n) => {
      if (n.type.name !== node.type.name) return true;
      if (marks(n) !== marks(node)) changed.add(node.type.name);
      return false;
    });
    to.destroy();
  });
  expect(copied).toBeGreaterThan(20);
  expect([...changed]).toEqual([]);
});

describe('plain text of several lines', () => {
  // A paste at the `|` of the content with `size` chosen there, and each block then: its text, sizes and item.
  const pasted = (html: string, text: string, { size = '', zone = false } = {}) => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
    const editor = new Editor({ element: document.createElement('div'), extensions: zone ? zoneExtensions('', true) : extensions, content: html });
    let at = 0;
    editor.state.doc.descendants((n, pos) => { if (n.isText && n.text!.includes('|')) at = pos + n.text!.indexOf('|'); });
    editor.commands.deleteRange({ from: at, to: at + 1 });
    editor.commands.setTextSelection(at);
    if (size) editor.commands.setFontSize(size);
    const before = editor.state.doc;
    editor.commands.command(({ tr }) => { closeGroup(tr); return true; });
    editor.view.pasteText(text, new Event('paste') as ClipboardEvent);
    editor.state.doc.check();
    const blocks: { text: string; size: unknown; align: unknown; broken: unknown; parent: string }[] = [];
    editor.state.doc.descendants((n, _pos, parent) => {
      if (!n.isTextblock) return true;
      const run = n.firstChild && n.child(n.childCount > 1 && n.firstChild.text === 'a' ? 1 : 0);
      blocks.push({ text: n.textContent, size: (run ? run.marks.find((m) => m.type.name === 'textStyle')?.attrs.fontSize : n.attrs.fontSize) ?? null,
        align: n.attrs.textAlign, broken: n.attrs.breakBefore, parent: parent!.type.name });
      return false;
    });
    if (!zone) editor.commands.undo();
    if (!zone) expect(editor.state.doc.eq(before)).toBe(true);
    return blocks;
  };
  const html = { body: '<p>a|z</p>', 'an empty paragraph': '<p>|</p>', 'a cell': '<table><tr><td><p>a|</p></td></tr></table>', 'a list': '<ul><li><p>a|z</p></li></ul>' };

  it.each(Object.entries(html).flatMap(([name, h]) => [[name, h, false], [`${name}, in a header`, h, true]] as const))('takes the size chosen at the caret, blank lines kept: %s', (_name, content, zone) => {
    const out = pasted(content, 'One\r\n\r\nTwo\nThree', { size: '9pt', zone }).slice(0, 4);
    expect(out.map((b) => b.text.replace(/^a|z$/g, ''))).toEqual(['One', '', 'Two', 'Three']);
    expect(out.map((b) => b.size)).toEqual(['9pt', '9pt', '9pt', '9pt']);
  });

  it('has each line in the caret\'s paragraph format, a break before it once, in a list each an item', () => {
    const out = pasted('<p>s</p><p style="text-align: center" data-page-break-before="page">a|z</p>', 'One\n\nTwo').slice(1);
    expect(out.map((b) => [b.text, b.align, b.broken])).toEqual([['aOne', 'center', 'page'], ['', 'center', null], ['Twoz', 'center', null]]);
    const editor = new Editor({ element: document.createElement('div'), extensions, content: '<ol><li><p>a</p><ul><li><p>n</p></li></ul></li></ol>' });
    editor.commands.setTextSelection(4);
    editor.view.pasteText('1\n2', new Event('paste') as ClipboardEvent);
    expect(editor.state.doc.firstChild!.content.content.map((li) => li.textContent)).toEqual(['a1', '2n']);
  });

  it('keeps the size of the text after the caret, where the last line is blank', () => {
    expect(pasted('<p>a|z</p>', 'One\n', { size: '9pt' })).toMatchObject([{ text: 'aOne', size: '9pt' }, { text: 'z', size: null }]);
  });
});
