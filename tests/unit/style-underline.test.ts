// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A run looking different from the style it sits under: both importers suppress a run
// that only repeats its style, and what differs rides along with it.
import { describe, it, expect } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { importOdt } from '../../src/lib/import/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importDocx } from '../../src/lib/import/docx';
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { docxOf, roundTrips } from '../docxFixture';

const sheet = builtinStyleSheet();
sheet.paragraph['Unterstrichen'] = {
  name: 'Unterstrichen', parent: 'Standard', next: 'Standard', para: {}, text: { underline: true },
};

const doc = {
  type: 'doc',
  content: [{
    type: 'paragraph',
    attrs: { styleName: 'Unterstrichen' },
    content: [
      { type: 'text', text: 'rot', marks: [{ type: 'underline', attrs: { lineColor: '#FF0000' } }] },
      { type: 'text', text: 'wellig', marks: [{ type: 'underline', attrs: { lineStyle: 'wavy' } }] },
      { type: 'text', text: 'wie der Stil', marks: [{ type: 'underline' }] },
    ],
  }],
} as any;

const runs = (n: any) => n.content[0].content.map((c: any) => c.marks?.find((m: any) => m.type === 'underline')?.attrs ?? null);

describe.each([
  ['odt', async () => importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, sheet)).content],
  ['docx', async () => importDocx(await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, sheet)).content],
] as const)('a run under an underlining style (%s)', (_fmt, read) => {
  it('keeps its own colour and shape, and drops what the style already draws', async () => {
    expect(runs(await read())).toEqual([{ lineColor: '#FF0000' }, { lineStyle: 'wavy' }, null]);
  });
});

// A style's line kinds (shape, colour, thick, words only, double strike) through both formats;
// a run drawing the same line as its style adds no mark, a plain line under a thick one does.
describe.each([
  ['double', { underline: { style: 'double' } }, { lineStyle: 'double' }],
  ['dotted red', { underline: { style: 'dotted', color: '#FF0000' } }, { lineStyle: 'dotted', lineColor: '#FF0000' }],
  ['dash', { underline: { style: 'dashed' } }, { lineStyle: 'dashed' }],
  ['wave', { underline: { style: 'wavy' } }, { lineStyle: 'wavy' }],
  ['thick', { underline: { bold: true } }, null],
  ['thick dotted', { underline: { style: 'dotted', bold: true } }, null],
  ['words', { underline: { words: true } }, null],
  ['double strike', { strike: { style: 'double' } }, null],
] as const)('a style\'s %s line', (_name, text, sameMark) => {
  const kind = 'underline' in text ? 'underline' : 'strike';
  const lined = builtinStyleSheet();
  lined.paragraph.Lined = { name: 'Lined', parent: 'Standard', next: null, para: {}, text: text as any };
  const line = (attrs: unknown) => ({ type: kind, ...(attrs ? { attrs } : {}) });
  const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Lined' }, content: [
    { type: 'text', text: 'styled ' },
    { type: 'text', text: 'same ', marks: sameMark ? [line(sameMark)] : [] },
    { type: 'text', text: 'plain', marks: sameMark ? [] : [line(null)] },
  ] }] } as any;
  it.each([
    ['odt', async () => importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, lined))],
    ['docx', async () => importDocx(await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, lined))],
  ] as const)('%s', async (_fmt, read) => {
    const back: any = await read();
    expect(back.styles.paragraph.Lined.text[kind]).toEqual((text as any)[kind]);
    const lined = back.content.content[0].content.filter((c: any) => c.marks?.some((m: any) => m.type === kind));
    // Only a plain single line under a thick, words-only or double one stays the run's own.
    expect(lined.map((c: any) => c.text)).toEqual(sameMark ? [] : ['plain']);
  });
});

// A run's own line kinds (thick shapes, words only, colour) through all three formats, bare and
// under a style drawing another line: the run's line is absolute, nothing of the style's reaches it.
describe.each([
  ['thick', { lineBold: true }],
  ['thick dotted', { lineStyle: 'dotted', lineBold: true }],
  ['thick dashed', { lineStyle: 'dashed', lineBold: true }],
  ['thick wavy red', { lineStyle: 'wavy', lineBold: true, lineColor: '#FF0000' }],
  ['words only', { lineWords: true }],
  ['plain', null],
] as const)('a run\'s own %s underline', (_name, attrs) => {
  const sheet = builtinStyleSheet();
  sheet.paragraph.Other = { name: 'Other', parent: 'Standard', next: null, para: {},
    text: { underline: { style: 'double', color: '#0000FF', bold: true, words: true } } };
  const docOf = (styleName: string | null) => ({ type: 'doc', content: [{ type: 'paragraph', attrs: { styleName }, content: [
    { type: 'text', text: 'one two', marks: [{ type: 'underline', ...(attrs ? { attrs } : {}) }] }] }] }) as any;
  const mark = (d: any) => d.content[0].content[0].marks?.find((m: any) => m.type === 'underline')?.attrs ?? null;
  it.each([
    ['odt', null], ['odt', 'Other'], ['docx', null], ['docx', 'Other'], ['rtf', null],
  ] as const)('%s, paragraph style %s', async (fmt, styleName) => {
    const doc = docOf(styleName);
    let back: any;
    if (fmt === 'odt') back = importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, sheet)).content;
    else if (fmt === 'docx') back = importDocx(await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, sheet)).content;
    else {
      const { getSchema } = await import('@tiptap/core');
      const { extensions } = await import('../../src/lib/editor/extensions');
      const { rtfDocument } = await import('../../src/lib/export/rtf');
      const { importRtf } = await import('../../src/lib/import/rtf');
      const rtf = rtfDocument(getSchema(extensions).nodeFromJSON(doc), { widthCm: 21, heightCm: 29.7, margins: { top: 2, bottom: 2, left: 2, right: 2 } }, { title: 'T' });
      back = importRtf(new TextEncoder().encode(rtf)).content;
    }
    const got = Object.fromEntries(Object.entries(mark(back) ?? {}).filter(([, v]) => v != null));
    expect(got).toEqual(attrs ?? {});
    expect(back.content[0].content[0].marks?.some((m: any) => m.type === 'underline')).toBe(true);
  });
});

// A child style's plain line replaces the whole line of its parent (ODF attributes inherit one
// by one, so the export states every one of them).
describe.each(['odt', 'docx'] as const)('a child style\'s plain line under a decorated parent (%s)', (fmt) => {
  it('stays plain', async () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Fancy = { name: 'Fancy', parent: 'Standard', next: null, para: {},
      // DOCX's words-only line has no shape.
      text: { underline: { style: 'dotted', color: '#FF0000', bold: true, ...(fmt === 'odt' ? { words: true } : {}) }, strike: { style: 'double' } } };
    sheet.paragraph.Plain = { name: 'Plain', parent: 'Fancy', next: null, para: {}, text: { underline: true, strike: true } };
    const doc = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Plain' }, content: [{ type: 'text', text: 'x' }] }] } as any;
    const back = fmt === 'odt' ? importOdt(await buildOdt(doc, undefined, undefined, undefined, undefined, undefined, sheet))
      : importDocx(await buildDocx(doc, undefined, undefined, undefined, undefined, undefined, sheet));
    expect(back.styles.paragraph.Plain.text).toMatchObject({ underline: true, strike: true });
    expect(back.styles.paragraph.Fancy.text).toMatchObject(sheet.paragraph.Fancy.text);
  });
});

// A run opting out of its style's colour or italic (w:color auto, w:i 0; ODF
// use-window-font-color, fo:font-style normal) stays out through both formats.
describe('a run opting out of its style', () => {
  const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + '<w:style w:type="paragraph" w:styleId="Lilac"><w:name w:val="Lilac"/><w:basedOn w:val="Normal"/>'
    + '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:i/><w:color w:val="592C82"/></w:rPr></w:style>'
    + '<w:style w:type="character" w:styleId="Plain"><w:name w:val="Plain"/><w:rPr><w:color w:val="auto"/></w:rPr></w:style>'
    + '<w:style w:type="character" w:styleId="Code"><w:name w:val="Code"/><w:rPr><w:rFonts w:ascii="Courier New" w:hAnsi="Courier New"/></w:rPr></w:style>';
  const font = (f: string) => `<w:rFonts w:ascii="${f}" w:hAnsi="${f}"/>`;
  const run = (rPr: string, text: string) => `<w:r><w:rPr>${rPr}</w:rPr><w:t>${text}</w:t></w:r>`;
  const src = importDocx(docxOf(`<w:p><w:pPr><w:pStyle w:val="Lilac"/></w:pPr>${run('<w:color w:val="auto"/><w:i w:val="0"/>', 'a')}`
    + `${run('', 'b')}${run('<w:rStyle w:val="Plain"/>', 'c')}`
    + `${run(`<w:rStyle w:val="Code"/>${font('Arial')}`, 'd')}${run(font('Times New Roman'), 'e')}</w:p>`, { styles }));
  const looks = (doc: any) => doc.content[0].content.map((c: any) => {
    const ts = c.marks?.find((m: any) => m.type === 'textStyle')?.attrs ?? {};
    return [ts.color ?? null, ts.fontStyle ?? null, c.marks?.find((m: any) => m.type === 'charStyle')?.attrs.name ?? null, ts.fontFamily ?? null];
  });
  // d leaves its character style's font for the paragraph's, e the paragraph's for the default.
  const want = [['auto', 'normal', null, null], [null, null, null, null], [null, null, 'Plain', null],
    [null, null, 'Code', 'Arial'], [null, null, null, 'Times New Roman']];

  it('reads it, and the character style keeps the automatic colour', () => {
    expect(looks(src.content)).toEqual(want);
    expect(src.styles.character.Plain.text.color).toBe('auto');
  });

  it('writes it back out in both formats', async () => {
    for (const back of await roundTrips(src.content, src.styles)) expect(looks(back)).toEqual(want);
  });

  // LibreOffice takes a file that names no colour at all for black, which stays black on a dark fill.
  it('names the colour of text without one automatic in ODT, and reads none back', async () => {
    const cell = { type: 'tableCell', attrs: { backgroundColor: '#1F3864' }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x' }] }] };
    const bytes = await buildOdt({ type: 'doc', content: [{ type: 'table', content: [{ type: 'tableRow', content: [cell] }] }] } as any);
    const xml = new DOMParser().parseFromString(strFromU8(unzipSync(bytes)['styles.xml']), 'text/xml');
    const base = [...xml.getElementsByTagName('style:default-style')].find((e) => e.getAttribute('style:family') === 'paragraph')!;
    expect(base.getElementsByTagName('style:text-properties')[0]?.getAttribute('style:use-window-font-color')).toBe('true');
    const back = importOdt(bytes);
    expect(JSON.stringify([back.content, back.styles.paragraph])).not.toMatch(/"color":"(auto|#0{6})"/);
  });
});

// A Word file's run taking off a double strikethrough (w:dstrike 0), an underline (w:u none)
// and its style's w14 effects in the forms Word documents carry them (glow radius 0, a shadow
// scaled to nothing, an outline without fill): each is read as the run's off.
describe('a run taking off its style\'s double strike and w14 effects', () => {
  const W14 = 'xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"';
  const fx = '<w14:glow w14:rad="101600"><w14:srgbClr w14:val="FFC000"/></w14:glow>'
    + '<w14:shadow w14:blurRad="50800" w14:dist="25400" w14:dir="2700000" w14:sx="100000" w14:sy="100000" w14:kx="0" w14:ky="0" w14:algn="tl"><w14:srgbClr w14:val="000000"/></w14:shadow>'
    + '<w14:textOutline w14:w="12700" w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"><w14:solidFill><w14:srgbClr w14:val="4472C4"/></w14:solidFill><w14:prstDash w14:val="solid"/><w14:round/></w14:textOutline>';
  const offs = '<w14:glow w14:rad="0"><w14:srgbClr w14:val="000000"/></w14:glow>'
    + '<w14:shadow w14:blurRad="0" w14:dist="0" w14:dir="0" w14:sx="0" w14:sy="0" w14:kx="0" w14:ky="0" w14:algn="none"><w14:srgbClr w14:val="000000"/></w14:shadow>'
    + '<w14:textOutline w14:w="0" w14:cap="flat" w14:cmpd="sng" w14:algn="ctr"><w14:noFill/><w14:prstDash w14:val="solid"/><w14:round/></w14:textOutline>';
  const styles = '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'
    + `<w:style w:type="paragraph" w:styleId="Fx"><w:name w:val="Fx"/><w:basedOn w:val="Normal"/><w:rPr ${W14}><w:dstrike/><w:u w:val="single"/>${fx}</w:rPr></w:style>`;
  const run = (rPr: string, text: string) => `<w:r><w:rPr ${W14}>${rPr}</w:rPr><w:t>${text}</w:t></w:r>`;
  const src = importDocx(docxOf(`<w:p><w:pPr><w:pStyle w:val="Fx"/></w:pPr>${run(`<w:dstrike w:val="0"/><w:u w:val="none"/>${offs}`, 'a')}${run('', 'b')}</w:p>`, { styles }));
  const own = (doc: any) => doc.content[0].content.map((c: any) => {
    const ts = c.marks?.find((m: any) => m.type === 'textStyle')?.attrs ?? {};
    return [ts.noStrike ?? null, ts.noUnderline ?? null, ts.textGlow ?? null, ts.textShadow ?? null, ts.textOutline ?? null];
  });
  it('reads the offs where the style draws them', () => {
    expect(own(src.content)).toEqual([[true, true, false, false, false], [null, null, null, null, null]]);
    expect(src.styles.paragraph.Fx.text).toMatchObject({ strike: { style: 'double' }, underline: true, textGlow: { radiusPt: 8 } });
  });
  it('writes them back to DOCX', async () => {
    const [docx] = await roundTrips(src.content, src.styles);
    expect(own(docx)).toEqual(own(src.content));
  });
});

// The underline menus' colour keeps the line style and, at a bare caret, recolours the whole run.
describe('underline colour command', () => {
  it('sets and clears the colour without losing the line style', async () => {
    const { open, select } = await import('../trackChangesCases');
    const { setLineStyle, setUnderlineColor } = await import('../../src/lib/components/formatCommands');
    const e = open('<p>one two</p>');
    select(e, 1, 4);
    setLineStyle(e, 'underline', 'wavy');
    select(e, 2);
    setUnderlineColor(e, '#FF0000');
    select(e, 1, 4);
    expect(e.getAttributes('underline')).toMatchObject({ lineStyle: 'wavy', lineColor: '#FF0000' });
    setUnderlineColor(e, null);
    expect(e.getAttributes('underline')).toMatchObject({ lineStyle: 'wavy', lineColor: null });
    e.destroy();
  });
});

// Toggling a property its style draws takes it off with the run's off and back on by
// dropping the off, as both word processors do; on plain text it is the mark. One undo each.
describe.each([
  ['bold', { bold: true }, 'toggleBold', (ts: any) => ts.fontWeight === 'normal'],
  ['italic', { italic: true }, 'toggleItalic', (ts: any) => ts.fontStyle === 'normal'],
  ['underline', { underline: { style: 'dotted' } }, 'toggleUnderline', (ts: any) => ts.noUnderline === true],
  ['strike', { strike: true }, 'toggleStrike', (ts: any) => ts.noStrike === true],
  ['superscript', { vertAlign: 'superscript' }, 'toggleSuperscript', (ts: any) => ts.textPosition === 0],
] as const)('toggling %s over a style', (kind, text, command, isOff) => {
  it('switches the style\'s off, then back, and marks plain text', async () => {
    const { open, select } = await import('../trackChangesCases');
    const { formatActive } = await import('../../src/lib/editor/styleToggle');
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Drawn = { name: 'Drawn', parent: 'Standard', next: null, para: {}, text: text as any };
    setStyleSheet(sheet);
    try {
      const e = open({ type: 'doc', content: [
        { type: 'paragraph', attrs: { styleName: 'Drawn' }, content: [{ type: 'text', text: 'styled' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'plain' }] }] });
      const run = () => e.state.doc.child(0).child(0);
      const own = () => run().marks.find((m) => m.type.name === 'textStyle')?.attrs ?? {};
      const marked = () => run().marks.some((m) => m.type.name === kind);
      const toggle = () => (e.commands as any)[command]();
      select(e, 1, 7);
      expect(formatActive(e.state, kind)).toBe(true);
      toggle();
      expect([formatActive(e.state, kind), isOff(own()), marked()]).toEqual([false, true, false]);
      e.commands.undo();
      expect([isOff(own()), marked()]).toEqual([false, false]);
      e.commands.redo();
      toggle();
      expect([formatActive(e.state, kind), isOff(own()), marked()]).toEqual([true, false, false]);
      // A caret takes the same off for what it types next.
      select(e, 4);
      toggle();
      expect(formatActive(e.state, kind)).toBe(false);
      select(e, 9, 14);
      expect(formatActive(e.state, kind)).toBe(false);
      toggle();
      expect(e.state.doc.child(1).child(0).marks.some((m) => m.type.name === kind)).toBe(true);
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

// Repeat (F4) after a toggle toggles again on the new selection, as judged there: on plain
// text it turns the property on, on text whose style draws it, off.
describe('repeating a toggle', () => {
  it('judges the new selection afresh', async () => {
    const { open, select } = await import('../trackChangesCases');
    const { formatActive } = await import('../../src/lib/editor/styleToggle');
    const { repeatLast } = await import('../../src/lib/editor/repeat');
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Drawn = { name: 'Drawn', parent: 'Standard', next: null, para: {}, text: { bold: true, underline: true } };
    setStyleSheet(sheet);
    try {
      const e = open({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'plain' }] },
        { type: 'paragraph', attrs: { styleName: 'Drawn' }, content: [{ type: 'text', text: 'styled' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'again' }] }] });
      for (const kind of ['bold', 'underline'] as const) {
        select(e, 1, 6);
        (e.commands as any)[kind === 'bold' ? 'toggleBold' : 'toggleUnderline']();
        expect(formatActive(e.state, kind)).toBe(true);
        select(e, 8, 14);
        expect(repeatLast(e)).toBe(true);
        expect(formatActive(e.state, kind)).toBe(false);
        select(e, 16, 21);
        repeatLast(e);
        expect(formatActive(e.state, kind)).toBe(true);
      }
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

// The dialog's and the menus' fields change what the text shows: a value the style draws drops
// the run's own, switching off what only the style draws writes the run's off, a line changes
// from the style's (its colour and kinds kept). One undo each; both formats keep the result.
describe.each([
  ['thick off', (e: any, f: any) => f.setUnderlineKind(e, 'lineBold', false), (s: any, r: any) => r.shownUnderline(s), { style: 'dotted', color: '#FF0000', bold: false, words: false }],
  // DOCX's words-only line has no shape or weight, so only ODF keeps this one whole.
  ['words only on', (e: any, f: any) => f.setUnderlineKind(e, 'lineWords', true), (s: any, r: any) => r.shownUnderline(s), { style: 'dotted', color: '#FF0000', bold: true, words: true }, 'odt'],
  ['another colour', (e: any, f: any) => f.setUnderlineColor(e, '#0000FF'), (s: any, r: any) => r.shownUnderline(s), { style: 'dotted', color: '#0000FF', bold: true, words: false }],
  ['a wave', (e: any, f: any) => f.setLineStyle(e, 'underline', 'wavy'), (s: any, r: any) => r.shownUnderline(s), { style: 'wavy', color: '#FF0000', bold: true, words: false }],
  ['no line', (e: any, _f: any, r: any) => e.chain().command(r.setShownUnderline(null)).run(), (s: any, r: any) => r.shownUnderline(s).style, 'none'],
  ['no case', (e: any, _f: any, r: any) => e.chain().command(r.setShown({ caps: false })).run(), (s: any, r: any) => r.shownRun(s, 'caps'), false],
  ['all caps', (e: any, _f: any, r: any) => e.chain().command(r.setShown({ caps: 'uppercase' })).run(), (s: any, r: any) => r.shownRun(s, 'caps'), 'uppercase'],
  ['hidden off', (e: any) => e.commands.toggleHiddenText(), (s: any, r: any) => r.shownRun(s, 'hidden'), false],
  ['no outline', (e: any, _f: any, r: any) => e.chain().command(r.setShown({ outline: false })).run(), (s: any, r: any) => r.shownEffect(s), false],
  ['no spacing, full width', (e: any, _f: any, r: any) => e.chain().command(r.setShown({ letterSpacing: 0, textScale: 100 })).run(),
    (s: any, r: any) => [r.shownRun(s, 'letterSpacing'), r.shownRun(s, 'textScale')], [0, 100]],
  ['no box', (e: any, _f: any, r: any) => e.chain().command(r.setShown({ textBorder: 'none' })).run(), (s: any, r: any) => r.shownRun(s, 'textBorder'), 'none'],
] as const)('setting %s over a style', (_name, act, read, want, only?: 'odt') => {
  it('shows it, undoes in one step and keeps it in both formats', async () => {
    const { open, select } = await import('../trackChangesCases');
    const f = await import('../../src/lib/components/formatCommands');
    const r = await import('../../src/lib/editor/shownFormat');
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Drawn = { name: 'Drawn', parent: 'Standard', next: null, para: {}, text: {
      underline: { style: 'dotted', color: '#FF0000', bold: true }, caps: 'smallCaps', hidden: true, outline: true,
      letterSpacingPt: 2, textScale: 80, textBorder: '0.5pt solid #000000' } };
    setStyleSheet(sheet);
    try {
      const content = { type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Drawn' }, content: [{ type: 'text', text: 'styled' }] }] };
      const e = open(content);
      select(e, 1, 7);
      const before = read(e.state, r);
      act(e, f, r);
      expect(read(e.state, r)).toEqual(want);
      e.commands.undo();
      expect(read(e.state, r)).toEqual(before);
      e.commands.redo();
      const [docx, odt] = await roundTrips(e.getJSON(), sheet);
      for (const back of only ? [odt] : [docx, odt]) {
        const b = open(back);
        select(b, 1, 7);
        expect(read(b.state, r)).toEqual(want);
        b.destroy();
      }
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

describe('a line set back to its style\'s', () => {
  it('drops the run\'s own mark and off', async () => {
    const { open, select } = await import('../trackChangesCases');
    const f = await import('../../src/lib/components/formatCommands');
    const { setStyleSheet, styleSheet } = await import('../../src/lib/styles/sheet.svelte');
    const was = styleSheet();
    const sheet = builtinStyleSheet();
    sheet.paragraph.Drawn = { name: 'Drawn', parent: 'Standard', next: null, para: {}, text: { underline: { style: 'dotted', bold: true }, caps: 'smallCaps' } };
    setStyleSheet(sheet);
    try {
      const e = open({ type: 'doc', content: [{ type: 'paragraph', attrs: { styleName: 'Drawn' }, content: [{ type: 'text', text: 'styled' }] }] });
      const { setShown } = await import('../../src/lib/editor/shownFormat');
      select(e, 1, 7);
      f.setUnderlineKind(e, 'lineBold', false);
      f.setUnderlineKind(e, 'lineBold', true);
      e.chain().command(setShown({ caps: false })).run();
      e.chain().command(setShown({ caps: 'smallCaps' })).run();
      expect(e.state.doc.child(0).child(0).marks).toEqual([]);
      e.destroy();
    } finally { setStyleSheet(was); }
  });
});

it.each([[0, null], [0.5, true]])('writes a shadow of opacity %s to ODT as %s', async (alpha, shadow) => {
  const textShadow = { color: '#000000', alpha, dxPt: 2, dyPt: 2, blurPt: 4 };
  const own: any = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'x', marks: [{ type: 'textStyle', attrs: { textShadow } }] }] }] };
  const back = importOdt(await buildOdt(own)).content as any;
  expect(back.content[0].content[0].marks?.[0].attrs.shadow || null).toBe(shadow);
});
