// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The title of a contents without a style of its own looks like the document's Heading 1,
// on the page (whose rules the print shares) as in both files: bold only where that is.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { buildDocx } from '../../src/lib/export/docx';
import { buildOdt } from '../../src/lib/export/odt';
import { builtinStyleSheet, styleCss } from '../../src/lib/styles/styleSheet';

const MARGINS = { top: 2, bottom: 2, left: 2, right: 2 };
const doc: any = { type: 'doc', content: [{ type: 'tableOfContents', attrs: { index: 'toc', title: 'Contents', entries: [{ text: 'One', level: 1, page: 1 }] } }] };

describe('the title of an index', () => {
  it.each([true, false])('follows Heading 1, bold: %s', async (bold) => {
    const styles: any = builtinStyleSheet();
    styles.paragraph['Heading 1'] = { ...styles.paragraph['Heading 1'], parent: null, text: { fontSizePt: 20, ...(bold ? { bold } : {}) } };
    const save = async (build: any, part: string) => strFromU8(unzipSync(await build(doc, MARGINS, 'portrait', undefined, null, 'A4', styles))[part]);
    const run = /<w:r>(?:(?!<\/w:r>).)*>Contents</.exec(await save(buildDocx, 'word/document.xml'))![0];
    const odf = /<style:style style:name="Contents_20_Heading".*?<\/style:style>/.exec(await save(buildOdt, 'content.xml'))![0];
    const page = styleCss(styles).split('}').find((r) => r.includes('.toc-title'))!;
    expect([/<w:b\/>/.test(run), /fo:font-weight="bold"/.test(odf), /font-weight: var\(--bold-weight/.test(page)]).toEqual([bold, bold, bold]);
    expect([/<w:sz w:val="40"\/>/.test(run), /fo:font-size="20pt"/.test(odf), /font-size: 20pt/.test(page)]).toEqual([true, true, true]);
  });

  it('gets no look of its own from the page', () => {
    const css = readFileSync('src/styles/editor.css', 'utf8');
    const rules = [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(([, sel, body]) => /\.toc-title(?![^,]*::before)/.test(sel) && /font-(size|weight)\s*:/.test(body));
    expect(rules.map((r) => r[1].trim())).toEqual([]);
  });
});
