// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { buildOdt } from '../src/lib/export/odt';
import { buildDocx } from '../src/lib/export/docx';
import { importOdt } from '../src/lib/import/odt';
import { importDocx } from '../src/lib/import/docx';
import { hasXmllint, validateDocx } from './schemaValidate';
import { builtinStyleSheet } from '../src/lib/styles/styleSheet';
import type { EmbeddedFont } from '../src/lib/fonts/embeddedFonts';

const ttf = (name: string) => new Uint8Array(readFileSync(`src/assets/fonts/${name}`));
const fonts = (): EmbeddedFont[] => [
  { family: 'Probe & Co', weight: 'normal', style: 'normal', data: ttf('LiberationSans-Regular.ttf') },
  { family: 'Probe & Co', weight: 'bold', style: 'italic', data: ttf('LiberationSans-BoldItalic.ttf') },
  { family: 'Zweite', weight: 'normal', style: 'italic', data: ttf('LiberationSerif-Italic.ttf') },
];

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hallo' }] }] } as any;
// The fonts ride the last positional argument, after the 18 the two builders share.
const args = (list: EmbeddedFont[]) => [...new Array(18).fill(undefined), list] as any;

const same = (got: EmbeddedFont[], want: EmbeddedFont[]) => {
  expect(got.map((f) => `${f.family}|${f.weight}|${f.style}|${f.data.length}`))
    .toEqual(want.map((f) => `${f.family}|${f.weight}|${f.style}|${f.data.length}`));
  for (let i = 0; i < want.length; i++) expect(Array.from(got[i].data.slice(0, 64))).toEqual(Array.from(want[i].data.slice(0, 64)));
};

describe('embedded fonts survive a save', () => {
  it('round-trips through .odt', async () => {
    const want = fonts();
    const bytes = await buildOdt(doc, ...args(fonts()));
    same(importOdt(bytes).fonts, want);

    // Our own importer reads the package by path; LibreOffice needs the manifest entry.
    const manifest = strFromU8(unzipSync(bytes)['META-INF/manifest.xml']);
    for (let i = 1; i <= want.length; i++) expect(manifest).toContain(`manifest:full-path="Fonts/font${i}.ttf"`);
  });

  it('round-trips through .docx', async () => {
    const want = fonts();
    const bytes = await buildDocx(doc, ...args(fonts()));
    same(importDocx(bytes).fonts, want);

    const files = unzipSync(bytes);
    // Word obfuscates a font part, so the stored bytes are not the font's own header.
    expect(Array.from(files['word/fonts/font1.odttf'].slice(0, 4))).not.toEqual(Array.from(want[0].data.slice(0, 4)));
    expect(strFromU8(files['[Content_Types].xml'])).toContain('Extension="odttf"');
  });

  it('carries a document opened as .docx into an .odt', async () => {
    const want = fonts();
    const read = importDocx(await buildDocx(doc, ...args(fonts())));
    same(importOdt(await buildOdt(read.content as any, ...args(read.fonts))).fonts, want);
  });
});

// A font table entry rides along beside the embedded files and the class the sheet declares.
it('carries what a DOCX font table says of the fonts still named, once per font', async () => {
  const sig = '<w:sig w:usb0="00000001" w:usb1="00000002" w:usb2="00000003" w:usb3="00000000" w:csb0="0000019F" w:csb1="00000000"/>';
  const probe = `<w:font w:name="Probe &amp; Co"><w:altName w:val="Probe Alt"/><w:panose1 w:val="020F0502020204030204"/><w:charset w:val="80"/><w:family w:val="roman"/>${sig}</w:font>`;
  const entries = [probe, '<w:font w:name="Gone"><w:altName w:val="Other"/></w:font>', '<w:font w:name="Zweite"><w:altName w:val="file:///etc"/><w:pitch w:val="fixed"/><w:embedRegular r:id="rId1"/></w:font>',
    '<w:font w:name="Zweite"><w:pitch w:val="variable"/></w:font>'];
  const run = (text: string, fontFamily: string) => ({ type: 'text', text, marks: [{ type: 'textStyle', attrs: { fontFamily } }] });
  const body = { type: 'doc', content: [{ type: 'paragraph', content: [run('a', 'Probe & Co'), run('b', 'Zweite')] }] } as any;
  const sheet = { ...builtinStyleSheet(), fontClasses: { 'Probe & Co': 'sans' } } as any;
  const rest = [...new Array(5).fill(undefined), sheet, ...new Array(12).fill(undefined), fonts(), ...new Array(5).fill(undefined), entries];
  const bytes = await (buildDocx as any)(body, ...rest);
  const files = unzipSync(bytes);
  if (hasXmllint) expect(validateDocx(files).join('\n\n')).toBe('');
  const read = importDocx(bytes) as any;
  // The declared class is the family's, whatever the opened file said.
  const kept = [probe.replace('roman', 'swiss').replace('<w:sig', '<w:pitch w:val="variable"/><w:sig'), '<w:font w:name="Zweite"><w:pitch w:val="variable"/></w:font>'];
  const fontsOf = (r: any) => r.docxCompat.filter((e: string) => e.startsWith('<w:font '));
  expect(fontsOf(read)).toEqual(kept);
  same(read.fonts, fonts());
  const again = importDocx(await (buildDocx as any)(read.content, ...new Array(5).fill(undefined), read.styles, ...new Array(18).fill(undefined), read.docxCompat));
  expect(fontsOf(again)).toEqual(kept);
});
