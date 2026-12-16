// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { describe, it, expect } from 'vitest';
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';
import { buildOdt } from '../../src/lib/export/odt';
import { buildDocx } from '../../src/lib/export/docx';
import { importOdt } from '../../src/lib/import/odt';
import { importDocx } from '../../src/lib/import/docx';
import { readMacros, withMacros, keepsMacros, isMacroEnabledDocx } from '../../src/lib/export/macros';
import { DEFAULT_MARGINS } from '../../src/lib/storage/pageMargins';

const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Macro host' }] }] };
const VBA = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]);

// A .docm as Word writes one: the VBA project, its data part and their relationships.
async function syntheticDocm(): Promise<Uint8Array> {
  const files = unzipSync(await buildDocx(doc as never, DEFAULT_MARGINS, 'portrait'));
  files['word/vbaProject.bin'] = VBA;
  files['word/vbaData.xml'] = strToU8('<?xml version="1.0"?><wne:vbaSuppData xmlns:wne="http://schemas.microsoft.com/office/word/2006/wordml"/>');
  files['word/_rels/vbaProject.bin.rels'] = strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.microsoft.com/office/2006/relationships/wordVbaData" Target="vbaData.xml"/></Relationships>');
  files['word/_rels/document.xml.rels'] = strToU8(strFromU8(files['word/_rels/document.xml.rels']).replace('</Relationships>',
    '<Relationship Id="rId900" Type="http://schemas.microsoft.com/office/2006/relationships/vbaProject" Target="vbaProject.bin"/></Relationships>'));
  files['[Content_Types].xml'] = strToU8(strFromU8(files['[Content_Types].xml'])
    .replace('wordprocessingml.document.main+xml', 'XX').replace('application/vnd.openxmlformats-officedocument.XX', 'application/vnd.ms-word.document.macroEnabled.main+xml')
    .replace('</Types>', '<Default Extension="bin" ContentType="application/vnd.ms-office.vbaProject"/><Override PartName="/word/vbaData.xml" ContentType="application/vnd.ms-word.vbaData+xml"/></Types>'));
  return zipSync(files);
}

// An ODT with a Basic library and a document event bound to one of its macros.
async function syntheticOdtWithBasic(): Promise<Uint8Array> {
  const files = unzipSync(await buildOdt(doc as never, DEFAULT_MARGINS, 'portrait'));
  files['Basic/script-lc.xml'] = strToU8('<library:libraries xmlns:library="http://openoffice.org/2000/library"><library:library library:name="Standard" library:link="false"/></library:libraries>');
  files['Basic/Standard/Module1.xml'] = strToU8('<script:module xmlns:script="http://openoffice.org/2000/script" script:name="Module1" script:language="StarBasic">Sub Main\nEnd Sub</script:module>');
  files['META-INF/manifest.xml'] = strToU8(strFromU8(files['META-INF/manifest.xml']).replace('</manifest:manifest>',
    '<manifest:file-entry manifest:full-path="Basic/" manifest:media-type=""/><manifest:file-entry manifest:full-path="Basic/script-lc.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="Basic/Standard/Module1.xml" manifest:media-type="text/xml"/></manifest:manifest>'));
  const scripts = '<office:scripts><office:event-listeners><script:event-listener script:language="ooo:script" script:event-name="dom:load" xlink:href="vnd.sun.star.script:Standard.Module1.Main?language=Basic&amp;location=document" xlink:type="simple"/></office:event-listeners></office:scripts>';
  files['content.xml'] = strToU8(strFromU8(files['content.xml'])
    .replace(/<office:document-content\b[^>]*?>/, (r) => r.replace('>', ' xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0" xmlns:ooo="http://openoffice.org/2004/office" xmlns:dom="http://www.w3.org/2001/xml-events">') + scripts));
  return zipSync(files);
}

describe('macros are carried, never run', () => {
  it('a .docm keeps its VBA project through a .docm save and loses it in a .docx', async () => {
    const docm = await syntheticDocm();
    expect(isMacroEnabledDocx(docm)).toBe(true);
    expect(importDocx(docm).content).toBeTruthy();
    const macros = readMacros(docm)!;
    expect(macros.format).toBe('docx');
    expect(Object.keys(macros.parts).sort()).toEqual(['word/_rels/vbaProject.bin.rels', 'word/vbaData.xml', 'word/vbaProject.bin']);

    const built = await buildDocx(doc as never, DEFAULT_MARGINS, 'portrait');
    const saved = withMacros(built, 'docm', macros);
    expect(isMacroEnabledDocx(saved)).toBe(true);
    const files = unzipSync(saved);
    expect(files['word/vbaProject.bin']).toEqual(VBA);
    expect(strFromU8(files['[Content_Types].xml'])).toContain('PartName="/word/vbaProject.bin" ContentType="application/vnd.ms-office.vbaProject"');
    // Read again, the same parts come out, and the document still opens.
    expect(readMacros(saved)!.parts).toEqual(macros.parts);
    expect(importDocx(saved).content).toBeTruthy();

    const template = withMacros(built, 'dotm', macros);
    expect(strFromU8(unzipSync(template)['[Content_Types].xml'])).toContain('macroEnabledTemplate.main+xml');

    // Word's rule: a .docx holds no macros, nor does an ODT hold VBA.
    for (const kind of ['docx', 'dotx', 'odt']) {
      expect(keepsMacros(kind, macros)).toBe(false);
      expect(withMacros(built, kind, macros)).toBe(built);
    }
    expect(readMacros(built)).toBeNull();
  });

  it('an ODT keeps its Basic library and event bindings through an ODT save', async () => {
    const odt = await syntheticOdtWithBasic();
    const macros = readMacros(odt)!;
    expect(macros.format).toBe('odt');
    expect(Object.keys(macros.parts).sort()).toEqual(['Basic/Standard/Module1.xml', 'Basic/script-lc.xml']);
    expect(macros.scripts?.content).toContain('dom:load');

    const saved = withMacros(await buildOdt(doc as never, DEFAULT_MARGINS, 'portrait'), 'odt', macros);
    const files = unzipSync(saved);
    expect(Object.keys(files)[0]).toBe('mimetype');
    expect(strFromU8(files['META-INF/manifest.xml'])).toContain('manifest:full-path="Basic/Standard/Module1.xml"');
    const content = strFromU8(files['content.xml']);
    expect(content).toMatch(/xmlns:script="urn:oasis:names:tc:opendocument:xmlns:script:1.0"/);
    expect(content.match(/<office:scripts\b/g)).toHaveLength(1);
    expect(new DOMParser().parseFromString(content, 'application/xml').getElementsByTagName('parsererror')).toHaveLength(0);
    expect(readMacros(saved)).toEqual(macros);
    expect(importOdt(saved).content).toBeTruthy();

    expect(keepsMacros('docx', macros)).toBe(false);
    expect(keepsMacros('docm', macros)).toBe(false);
  });
});
