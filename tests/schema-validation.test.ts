// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The kitchen-sink exports (every feature at once) against the format schemas —
// tests/schemaValidate.ts does the work; the fuzz leg runs the same check over seeds.
import { describe, it, expect, beforeAll } from 'vitest';
import { strFromU8, unzipSync } from 'fflate';
import { buildOdt } from '../src/lib/export/odt';
import { buildDocx } from '../src/lib/export/docx';
import { kitchenSinkDoc, kitchenSinkSheet, kitchenSinkOptions } from './kitchenSink';
import { hasXmllint, validateOdt, validateDocx } from './schemaValidate';

const DOCX_SECT = '<w:footnotePr><w:pos w:val="beneathText"/><w:numFmt w:val="custom" w:format="001, 002"/><w:numStart w:val="4"/><w:numRestart w:val="eachPage"/></w:footnotePr>'
  + '<w:endnotePr><w:pos w:val="sectEnd"/><w:numFmt w:val="decimal"/></w:endnotePr><w:type w:val="nextColumn"/><w:paperSrc w:first="7" w:other="4"/>'
  + '<w:lnNumType w:start="9" w:restart="newSection"/><w:pgNumType w:fmt="numberInDash" w:chapStyle="1" w:chapSep="colon"/><w:formProt w:val="0"/><w:noEndnote/>'
  + '<w:textDirection w:val="tbRl"/><w:rtlGutter/><w:docGrid w:type="linesAndChars" w:charSpace="-820"/>';
const DOCX_SETTINGS = ['<w:writeProtection w:recommended="1"/>', '<w:printFormsData/>', '<w:documentType w:val="letter"/>', '<w:drawingGridVerticalSpacing w:val="120"/>',
  '<w:noLineBreaksAfter w:lang="ja-JP" w:val="$("/>', '<w:updateFields/>', '<m:mathPr><m:brkBin m:val="after"/><m:smallFrac/><m:wrapIndent m:val="720"/></m:mathPr>',
  '<w:clrSchemeMapping w:bg1="dark1" w:t1="light1"/>', '<w:captions><w:caption w:name="Figure" w:pos="above"/></w:captions>', '<w:doNotEmbedSmartTags/>', 'hyphenationZone=425', 'spaceForUL'];

describe.skipIf(!hasXmllint)('exported XML validates against the format schemas', () => {
  const opts = kitchenSinkOptions();
  let odt: Record<string, Uint8Array>;
  let docx: Record<string, Uint8Array>;

  beforeAll(async () => {
    const doc = kitchenSinkDoc();
    const sheet = kitchenSinkSheet();
    odt = unzipSync(await buildOdt(doc, undefined, 'portrait', opts.hf, opts.language, 'A4',
      sheet, undefined, 'add', false, opts.notesSettings, opts.props, true,
      opts.pageNumbering, opts.decor, opts.lineNumbering, true, true));
    // With what an opened DOCX carries through besides, in its settings and both sections.
    const sections = opts.hf.sections.map((s) => ({ ...s, docxSect: DOCX_SECT }));
    docx = unzipSync(await buildDocx(doc, undefined, 'portrait', { ...opts.hf, sections } as typeof opts.hf, opts.language, 'A4',
      sheet, undefined, 'add', false, opts.notesSettings, opts.props, true,
      opts.pageNumbering, opts.decor, opts.lineNumbering, true, true, undefined, undefined, { on: true, pitchPt: 18 },
      undefined, undefined, undefined, undefined, DOCX_SETTINGS));
  });

  it('every ODF part is schema-valid (foreign namespaces stripped, as extended conformance allows)', () => {
    expect(Object.keys(odt)).toContain('content.xml');
    expect(validateOdt(odt).join('\n\n')).toBe('');
  });

  it('every DOCX part is schema-valid after MCE resolution, as Word reads it', () => {
    expect(Object.keys(docx)).toContain('word/document.xml');
    expect(strFromU8(docx['word/document.xml'])).toContain('linesAndChars');
    expect(strFromU8(docx['word/settings.xml'])).toContain('m:brkBin');
    expect(validateDocx(docx).join('\n\n')).toBe('');
  });
});
