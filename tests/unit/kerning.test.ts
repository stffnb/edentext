// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { styleCss, builtinStyleSheet, resolveStyle, type StyleSheet } from '../../src/lib/styles/styleSheet';
import { importDocx } from '../../src/lib/import/docx';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { runKerns } from '../../src/lib/editor/extensions/textEffects';

// ODF kerns by default and Word does not, so only the off state is ever stored.
describe('pair kerning', () => {
  it('renders font-kerning only where a style turns it off', () => {
    const sheet = builtinStyleSheet();
    expect(styleCss(sheet)).not.toContain('font-kerning');
    sheet.paragraph.Standard.text = { ...sheet.paragraph.Standard.text, kerning: false };
    expect(styleCss(sheet)).toContain('font-kerning: none');
  });

  it('inherits the off state down the parent chain', () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Standard.text = { ...sheet.paragraph.Standard.text, kerning: false };
    const css = styleCss(sheet);
    const heading = css.slice(css.indexOf('[data-style="Heading 1"]'));
    expect(heading.slice(0, heading.indexOf('}'))).toContain('font-kerning: none');
  });

  it('lets a style turn it back on under one that turns it off', () => {
    const sheet = builtinStyleSheet();
    sheet.paragraph.Standard.text = { ...sheet.paragraph.Standard.text, kerning: false };
    sheet.paragraph.Title.text = { ...sheet.paragraph.Title.text, kerning: true };
    const css = styleCss(sheet);
    const title = css.slice(css.indexOf('[data-style="Title"]'));
    expect(title.slice(0, title.indexOf('}'))).toContain('font-kerning: normal');
  });
});

// w:kern names the smallest size pair kerning applies to. A file that declares it on the
// Title style alone kerns the title and nothing else — LibreOffice sets that title 0.34mm
// narrower, which is a line break where the text fills its column.
const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

const STYLES = `<?xml version="1.0"?>
<w:styles xmlns:w="${W}">
  <w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
  <w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/>
    <w:rPr><w:kern w:val="28"/><w:sz w:val="52"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Small"><w:name w:val="Small"/><w:basedOn w:val="Normal"/>
    <w:rPr><w:kern w:val="28"/><w:sz w:val="20"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="TitleFlat"><w:name w:val="TitleFlat"/><w:basedOn w:val="Title"/>
    <w:rPr><w:kern w:val="0"/></w:rPr>
  </w:style>
  <w:style w:type="character" w:styleId="KernOn"><w:name w:val="KernOn"/><w:rPr><w:kern w:val="2"/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="KernOff"><w:name w:val="KernOff"/><w:rPr><w:kern w:val="0"/></w:rPr></w:style>
  <w:style w:type="character" w:styleId="KernUnset"><w:name w:val="KernUnset"/><w:rPr><w:b/></w:rPr></w:style>
</w:styles>`;

const docx = () =>
  zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>` +
      `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t>Title</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:pStyle w:val="Small"/></w:pPr><w:r><w:t>small</w:t></w:r></w:p>` +
      `<w:p><w:pPr><w:pStyle w:val="TitleFlat"/></w:pPr>${['KernOn', 'KernOff', 'KernUnset'].map((c) => `<w:r><w:rPr><w:rStyle w:val="${c}"/></w:rPr><w:t>${c}</w:t></w:r>`).join('')}</w:p>` +
      `<w:p><w:r><w:t>body</w:t></w:r></w:p></w:body></w:document>`),
    'word/styles.xml': strToU8(STYLES),
  });

describe('a Word style’s own w:kern', () => {
  const sheet = importDocx(docx()).styles!;

  it('kerns a style set at or above the size it names', () => {
    expect(sheet.paragraph.Title.text.kerning).toBe(true);
  });

  it('leaves the body and a style set below that size unkerned', () => {
    expect(sheet.paragraph.Standard.text.kerning).toBe(false);
    expect(resolveStyle(sheet, 'Small').text.kerning).toBe(false);
  });

  // LibreOffice reads w:kern 0 as off and a character style without one as unchanged (probed).
  const states = (sheet: StyleSheet) => [
    sheet.paragraph.Title.text.kerning, sheet.paragraph.Standard.text.kerning, resolveStyle(sheet, 'TitleFlat').text.kerning,
    ...['KernOn', 'KernOff', 'KernUnset'].map((c) => sheet.character[c].text.kerning)];
  const want = [true, false, false, true, false, undefined];

  it('keeps an explicit off against a kerned parent, and a character style\'s own state', () => {
    expect(states(sheet)).toEqual(want);
  });

  it('survives a round trip through the DOCX export', async () => {
    const doc = importDocx(docx());
    const out = await buildDocx(doc.content as never, undefined, 'portrait', undefined, null, 'A4', doc.styles);
    expect(states(importDocx(out).styles!)).toEqual(want);
  });

  // The file's own sizes go back as they came, half-points; a style that kerns nothing under
  // docDefaults that kern nothing says nothing, and off is a plain 0.
  it('writes each style\'s w:kern back as the file had it', async () => {
    const doc = importDocx(docx());
    const xml = strFromU8(unzipSync(await buildDocx(doc.content as never, undefined, 'portrait', undefined, null, 'A4', doc.styles))['word/styles.xml']);
    const kern = (id: string) => /<w:kern w:val="([^"]*)"\/>/.exec(new RegExp(`<w:style [^>]*w:styleId="${id}"[\\s\\S]*?</w:style>`).exec(xml)?.[0] ?? '')?.[1] ?? null;
    expect(['Normal', 'Title', 'Small', 'TitleFlat', 'KernOn', 'KernOff'].map(kern)).toEqual([null, '28', '28', '0', '2', '0']);
    expect(xml).not.toContain('0pt');
  });
});

// ST_HpsMeasure and ST_SignedTwipsMeasure may carry a unit: "14pt" is 28 half-points, and
// "1pt" of letter spacing 20 twips, not the bare number in front of the unit.
describe('half-point and twip measures with a unit', () => {
  const styles = `<?xml version="1.0"?>
<w:styles xmlns:w="${W}">
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:rPr><w:sz w:val="11pt"/></w:rPr></w:style>
  <w:style w:type="paragraph" w:styleId="Big"><w:name w:val="Big"/><w:basedOn w:val="Normal"/>
    <w:rPr><w:kern w:val="14pt"/><w:sz w:val="0.25in"/><w:spacing w:val="1pt"/></w:rPr>
  </w:style>
</w:styles>`;
  const file = () => zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body>`
      + '<w:p><w:pPr><w:pStyle w:val="Big"/></w:pPr><w:r><w:t>Big</w:t></w:r></w:p>'
      + '<w:p><w:r><w:rPr><w:kern w:val="2"/></w:rPr><w:t>kerned</w:t></w:r><w:r><w:rPr><w:spacing w:val="0"/></w:rPr><w:t>flat</w:t></w:r></w:p>'
      + '</w:body></w:document>'),
    'word/styles.xml': strToU8(styles),
  });

  it('reads the unit', () => {
    const sheet = importDocx(file()).styles!;
    expect(sheet.paragraph.Standard.text.fontSizePt).toBe(11);
    expect(sheet.paragraph.Big.text).toMatchObject({ fontSizePt: 18, kernFromPt: 14, kerning: true, letterSpacingPt: 1 });
  });

  it('writes plain half-points and twips back, never a unit', async () => {
    const doc = importDocx(file());
    const files = unzipSync(await buildDocx(doc.content as never, undefined, 'portrait', undefined, null, 'A4', doc.styles));
    const styles = strFromU8(files['word/styles.xml']), body = strFromU8(files['word/document.xml']);
    const big = /<w:style [^>]*w:styleId="Big"[\s\S]*?<\/w:style>/.exec(styles)![0];
    expect(big).toContain('<w:kern w:val="28"/>');
    expect(big).toContain('<w:sz w:val="36"/>');
    expect(big).toContain('<w:spacing w:val="20"/>');
    expect(body).toContain('<w:kern w:val="2"/>');
    expect(styles + body).not.toMatch(/w:val="-?[\d.]+(?:pt|mm|cm|in|pc|pi)"/);
  });
});

// A run's own w:kern is a starting size too: it kerns the run only at or above it, keeps the
// size through a DOCX round trip and goes to ODF as the state drawn at the run's size.
describe('a run’s own w:kern', () => {
  const file = () => zipSync({
    'word/document.xml': strToU8(`<?xml version="1.0"?><w:document xmlns:w="${W}"><w:body><w:p>`
      + '<w:r><w:rPr><w:kern w:val="28"/><w:sz w:val="24"/></w:rPr><w:t>small</w:t></w:r>'
      + '<w:r><w:rPr><w:kern w:val="28"/><w:sz w:val="32"/></w:rPr><w:t>large</w:t></w:r>'
      + '<w:r><w:rPr><w:kern w:val="28"/></w:rPr><w:t>body</w:t></w:r>'
      + '</w:p></w:body></w:document>'),
    'word/styles.xml': strToU8(STYLES),
  });
  type Run = { text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[] };
  const runs = (content: unknown) => ((content as { content: { content: Run[] }[] }).content[0].content);
  const kern = (content: unknown) => runs(content).map((r) => {
    const a = r.marks?.find((m) => m.type === 'textStyle')?.attrs ?? {};
    return [a.kerning, a.kernFromPt];
  });
  const want = [[false, 14], [true, 14], [false, 14]];

  it('keeps the size and draws the state at the run’s size', () => {
    expect(kern(importDocx(file()).content)).toEqual(want);
  });

  it('goes back to DOCX with its size and to ODF on or off', async () => {
    const doc = importDocx(file());
    const out = await buildDocx(doc.content as never, undefined, 'portrait', undefined, null, 'A4', doc.styles);
    expect(kern(importDocx(out).content)).toEqual(want);
    expect(strFromU8(unzipSync(out)['word/document.xml']).match(/<w:kern w:val="[^"]*"\/>/g)).toEqual(Array(3).fill('<w:kern w:val="28"/>'));
    const odt = strFromU8(unzipSync(await buildOdt(doc.content as never, undefined, 'portrait', undefined, null, 'A4', doc.styles))['content.xml']);
    expect([...odt.matchAll(/style:letter-kerning="(\w+)"/g)].map((m) => m[1]).sort()).toEqual(['false', 'false', 'true']);
  });

  it('kerns by the run’s size once that changes', () => {
    expect(runKerns({ kerning: false, kernFromPt: 14, fontSize: '16pt' })).toBe(true);
    expect(runKerns({ kerning: true, kernFromPt: 14, fontSize: '10pt' })).toBe(false);
    expect(runKerns({ kerning: true, kernFromPt: 14 })).toBe(true);
  });
});
