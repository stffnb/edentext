// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Document names: the file name a title derives and the one an opened file reduces to.
import { describe, it, expect } from 'vitest';
import { getSchema } from '@tiptap/core';
import { extensions } from '../../src/lib/editor/extensions';
import { deriveFilename, stripOdtExtension } from '../../src/lib/storage/documentName';

const doc = (...content: any[]) => ({ type: 'doc', content }) as any;
const heading = (text: string) => ({ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text }] });
const para = (text: string) => ({ type: 'paragraph', content: [{ type: 'text', text }] });

describe('deriveFilename', () => {
  it('derives the name from the first non-empty heading', () => {
    expect(deriveFilename(doc(heading('Invoice Report 2026')))).toBe('Invoice-Report-2026.odt');
  });

  it('skips leading paragraphs and uses the first heading', () => {
    expect(deriveFilename(doc(para('intro'), heading('Annual Summary')))).toBe('Annual-Summary.odt');
  });

  it('takes the paragraph in the Title style before any heading, from the live document too', () => {
    const picture = { type: 'image', attrs: { src: 'data:image/png;base64,AA==' } };
    const title = (...content: any[]) => ({ type: 'paragraph', attrs: { styleName: 'Title' }, content });
    const text = (t: string, ...marks: any[]) => ({ type: 'text', text: t, marks });
    const cv = doc(heading('Profile'), title(), title(picture, text('Ann '), text('Smith', { type: 'bold' })));
    expect(deriveFilename(cv)).toBe('Ann-Smith.odt');
    expect(deriveFilename(getSchema(extensions).nodeFromJSON(cv))).toBe('Ann-Smith.odt');
    expect(deriveFilename(doc(title(), heading('Profile')))).toBe('Profile.odt');
  });

  it('strips disallowed characters and collapses whitespace', () => {
    expect(deriveFilename(doc(heading('Hä?llo / World!')))).toBe('Hällo-World.odt');
    expect(deriveFilename(doc(heading('年度报告 2026')))).toBe('年度报告-2026.odt');
    expect(deriveFilename(doc(heading('हिन्दी')))).toBe('हिन्दी.odt');
  });

  it('truncates to 50 characters before sanitizing', () => {
    const long = 'a'.repeat(80);
    expect(deriveFilename(doc(heading(long)))).toBe(`${'a'.repeat(50)}.odt`);
  });

  it('falls back to document.odt when there is no heading', () => {
    expect(deriveFilename(doc(para('just a paragraph')))).toBe('document.odt');
  });

  it('falls back to document.odt when the heading sanitizes to empty', () => {
    expect(deriveFilename(doc(heading('???')))).toBe('document.odt');
  });

  it('falls back to document.odt for an empty document', () => {
    expect(deriveFilename(doc())).toBe('document.odt');
  });
});

describe('stripOdtExtension', () => {
  it('drops a trailing .odt or .ott (case-insensitive)', () => {
    expect(stripOdtExtension('Foo.odt')).toBe('Foo');
    expect(stripOdtExtension('Foo.ott')).toBe('Foo');
    expect(stripOdtExtension('Report.ODT')).toBe('Report');
    expect(stripOdtExtension('Report.OTT')).toBe('Report');
  });

  it('leaves other names and extensions untouched', () => {
    expect(stripOdtExtension('Foo.docx')).toBe('Foo.docx');
    expect(stripOdtExtension('my.odt.notes')).toBe('my.odt.notes');
    expect(stripOdtExtension('plain')).toBe('plain');
  });
});
