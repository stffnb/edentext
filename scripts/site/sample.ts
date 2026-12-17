// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The document the live editor on edentext.app/about opens: a short page about the editor
// with a heading, paragraphs, a list, a small table and some formatting. sample.mjs
// writes it to site/about/sample.odt with the app's own exporter.
import { builtinStyleSheet } from '../../src/lib/styles/styleSheet';
import { T, P, H, BOLD, ITALIC, UL, LI, styledTable, type N, type Showcase } from '../showcase/lib';

const MARK = { type: 'highlight', attrs: { color: '#FFF2A8' } };

export async function build(): Promise<Showcase> {
  const styles = builtinStyleSheet();
  const doc: N = { type: 'doc', content: [
    P({ styleName: 'Title' }, T('A page to try things out')),
    P(null, T('This page is open in a word processor that runs in your browser. '),
      T('Change a word, apply a style from the ribbon or add a row to the table below.', MARK),
      T(' Nothing you type here is stored: reload the page and this text comes back.')),
    H(1, T('What it does')),
    UL(
      LI(P(null, T('Opens and saves '), T('Word', ITALIC), T(' files and the '), T('Open Document Format', ITALIC), T('.'))),
      LI(P(null, T('Lays out real pages, with headers, footers, footnotes and columns.'))),
      LI(P(null, T('Tracks changes and keeps threaded comments in the margin.'))),
      LI(P(null, T('Works offline once you install it as an app.'))),
    ),
    H(1, T('Files in and out')),
    styledTable('Grid Table Accent', [
      ['Format', 'Open', 'Save or export'],
      ['Word', 'Yes', 'Yes'],
      ['Open Document Format', 'Yes', 'Yes'],
      ['Rich text, Markdown, HTML, plain text', 'Yes', 'Yes'],
      ['PDF and e-books', '–', 'Yes'],
    ], { widths: [5000, 2000, 3000] }),
    P(null),
    P(null, T('Your documents stay on your computer. ', BOLD),
      T('The editor has no server, and processing runs in the browser. To work on your own files, open the full editor with the button at the top of this page.')),
  ] };
  return {
    name: 'sample', doc, styles,
    language: { language: 'en', country: 'US' },
    props: { title: 'A page to try things out', subject: '', author: 'EdenText', keywords: '', description: '' },
    shots: [],
  };
}
