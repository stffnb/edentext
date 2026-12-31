// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// One deterministic document using every authorable feature, in labeled sections —
// the fixture behind the schema-validation leg and the manual Word/LO smoke files.
import {
  DEFAULT_TABLE_LOOK, builtinTableStyles, resolveTableCell, tableLookAttr,
} from '../src/lib/styles/tableStyles';
import { chartDataSvgUrl } from '../src/lib/import/chart';
import type { ChartData } from '../src/lib/utils/chartData';
import { builtinStyleSheet, type StyleSheet } from '../src/lib/styles/styleSheet';
import type { HfExport } from '../src/lib/export/odt';
import { DEFAULT_NOTE_SETTINGS, type NoteSettings } from '../src/lib/storage/noteSettings';
import type { DocProperties } from '../src/lib/storage/docProperties';
import type { PageNumbering } from '../src/lib/storage/pageNumbering';
import type { PageDecor } from '../src/lib/storage/pageDecor';
import type { LineNumbering } from '../src/lib/storage/lineNumbering';

type N = any;

// A tiny PNG with correct CRCs — this file is also opened by real word processors.
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNwaDgAAAKEAYEml6crAAAAAElFTkSuQmCC';
// An editable chart (Insert ▸ Chart): its table rides the picture drawn from it.
const CHART: ChartData = { kind: 'column', stacked: false, title: 'Umsatz & <Kosten>', legend: true, categories: ['Nord', 'Süd', ''],
  series: [{ name: 'Q1', color: '#4472C4', values: [4.5, -1.25, 3] }, { name: 'Q2', color: '#ED7D31', values: [2, null, 0.5] }],
  axis: { log: 2, min: 0.25, max: 8, cross: 0.5, minor: true } };
const chart = (width: number, height: number, attrs: Record<string, unknown> = {}) =>
  ({ type: 'image', attrs: { src: chartDataSvgUrl(CHART, width, height), width, height, chart: CHART, alt: CHART.title, ...attrs } });

const t = (text: string, ...marks: N[]): N =>
  ({ type: 'text', text, ...(marks.length ? { marks } : {}) });
const p = (content: N[], attrs?: N): N =>
  ({ type: 'paragraph', ...(attrs ? { attrs } : {}), content });
const h = (level: number, text: string): N =>
  ({ type: 'heading', attrs: { level }, content: [t(text)] });
const li = (...c: N[]): N => ({ type: 'listItem', content: c });

// A table in a cell: one row of two, the first cell holding `inner`.
const cell = (...content: N[]): N => ({ type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null }, content });
const nestedTable = (inner: N): N => ({ type: 'table', content: [
  { type: 'tableRow', content: [cell(inner, p([])), cell(p([t('daneben '), { type: 'mergeField', attrs: { name: 'Straße' } }]))] }] });

function styledTable(): N {
  const name = 'Box List Blue';
  const style = builtinTableStyles()[name];
  const look = { ...DEFAULT_TABLE_LOOK, ...(style.look ?? {}) };
  const cols = 2, nRows = 3;
  const rows = Array.from({ length: nRows }, (_, ri) => ({
    type: 'tableRow',
    ...(ri === 1 ? { attrs: { cantSplit: true } } : {}),
    content: Array.from({ length: cols }, (_, ci) => {
      const paint = resolveTableCell(style, { row: ri, col: ci, rows: nRows, cols }, look);
      const attrs: N = { colspan: 1, rowspan: 1, colwidth: null };
      if (paint.fill) attrs.backgroundColor = paint.fill;
      for (const [k, v] of Object.entries(paint.borders)) if (v !== null) attrs[k] = v;
      if (paint.regions.length) attrs.region = paint.regions.join(' ');
      // The first row repeats over a page break (<table:table-header-rows> / w:tblHeader):
      // a row property only, its cells stay plain.
      return { type: 'tableCell', attrs,
        content: [p([t(`Zelle ${ri + 1}.${ci + 1}`)])] };
    }),
  }));
  return { type: 'table', attrs: { tableStyle: name, tableLook: tableLookAttr(look), repeatHeader: true }, content: rows };
}

export function kitchenSinkDoc(): N {
  return { type: 'doc', content: [
    p([t('Alle Funktionen')], { styleName: 'Title' }),
    p([t('Das Grenzdokument')], { styleName: 'Subtitle' }),

    h(1, 'Zeichenformatierung'),
    p([
      t('fett', { type: 'bold' }), t(' '),
      t('kursiv', { type: 'italic' }), t(' '),
      // One word in three underlines: single, words only, thick wavy (the same width as one).
      t('unter', { type: 'underline' }), t('stri', { type: 'underline', attrs: { lineWords: true } }),
      t('chen', { type: 'underline', attrs: { lineStyle: 'wavy', lineBold: true } }), t(' '),
      t('doppelt', { type: 'underline', attrs: { lineStyle: 'double', lineColor: '#FF0000' } }), t(' '),
      t('gestrichen', { type: 'strike' }), t(' '),
      t('hoch', { type: 'superscript' }), t('tief', { type: 'subscript' }), t(' '),
      t('markiert', { type: 'highlight', attrs: { color: '#FFFF00' } }), t(' '),
      t('farbig', { type: 'textStyle', attrs: { color: '#C00000' } }), t(' '),
      t('Arial 14', { type: 'textStyle', attrs: { fontFamily: 'Arial', fontSize: '14pt' } }), t(' '),
      t('Kapitälchen', { type: 'textStyle', attrs: { caps: 'smallCaps' } }), t(' '),
      t('versal', { type: 'textStyle', attrs: { caps: 'uppercase' } }), t(' '),
      t('gehoben', { type: 'textStyle', attrs: { textPosition: 3 } }), t(' '),
      t('Kontur', { type: 'textStyle', attrs: { outline: true, shadow: true } }), t(' '),
      t('erhaben', { type: 'textStyle', attrs: { relief: 'embossed' } }), t(' '),
      t('eingebettet', { type: 'textStyle', attrs: { bidiEmbed: 'rtl-override' } }), t(' '),
      t('二行', { type: 'textStyle', attrs: { textCombine: 'round', textCombineId: 1, textAnimation: 'blinkBackground' } }), t(' '),
      t('leuchtend', { type: 'textStyle', attrs: { textGlow: { color: '#FFC000', alpha: 0.6, radiusPt: 5 }, textOutline: { color: '#C00000', widthPt: 0.75 } } }), t(' '),
      t('betont', { type: 'charStyle', attrs: { name: 'Emphasis' } }), t(' '),
      t('Quelltext', { type: 'charStyle', attrs: { name: 'Source Text' } }), t(' '),
      t('markiert', { type: 'charStyle', attrs: { name: 'Markiert' } }), t(' '),
      t('aus', { type: 'charStyle', attrs: { name: 'Markiert' } }, { type: 'textStyle', attrs: { textBorder: 'none' } }, { type: 'highlight', attrs: { color: 'transparent' } }), t(' '),
      t('laut', { type: 'charStyle', attrs: { name: 'Laut' } }), t(' '),
      t('leise', { type: 'charStyle', attrs: { name: 'Laut' } }, { type: 'textStyle', attrs: { noUnderline: true, noStrike: true, caps: false, shadow: false } }), t(' '),
      t('h', { type: 'charStyle', attrs: { name: 'Hochgestellt' } }), t(' '),
      t('α', { type: 'symbol', attrs: { font: 'Symbol', char: 'F061' } }), t('\u{1F86A}', { type: 'symbol', attrs: { font: 'Wingdings', char: 'F0E0' } }),
      t('\ufffd', { type: 'symbol', attrs: { font: 'Wingdings', char: 'F0FF' } }), t(' '),
      t('Link', { type: 'link', attrs: { href: 'https://example.com/x?a=1&b=2' } }),
    ]),

    h(1, 'Absatzformatierung'),
    p([t('zentriert, anderthalbzeilig')], { textAlign: 'center', lineHeight: '1.5' }),
    p([t('Blocksatz mit Einzügen und Abständen')],
      { textAlign: 'justify', indent: 1.25, indentFirst: -0.75, indentRight: 1.5, spaceBefore: 6, spaceAfter: 12 }),
    p([t('Absatzbox mit Schattierung und Linien')],
      { backgroundColor: '#CCFFFF', borderBottom: '2pt solid #FF0000', borderTop: '1pt dotted #00B050' }),
    p([t('Tabulatoren'), { type: 'hardBreak' }, t('mit\tFüllzeichen\tund harter Zeile')],
      { tabStops: '3c.;9r_' }),
    p([t('Zusammenhalten, Zeilen halten, ohne Schusterjungen')],
      { keepNext: true, keepLines: true, widowControl: false, lang: 'en-US' }),
    p([t('نص من اليمين إلى اليسار')], { dir: 'rtl' }),
    p([t('Ein Zitat mit eigenem Einzug.')], { styleName: 'Quotations' }),
    p([t('Ein Merksatz '), t('im eigenen', { type: 'textStyle', attrs: { textAnimation: 'none' } }), t(' Stil.')], { styleName: 'Merksatz' }),

    h(1, 'Listen'),
    { type: 'bulletList', content: [
      li(p([t('Aufzählung Ebene 1')]),
        { type: 'bulletList', content: [
          li(p([t('Ebene 2')]),
            { type: 'bulletList', attrs: { bulletChar: '❖' }, content: [li(p([t('Ebene 3, eigenes Zeichen')]))] }),
        ] }),
      li(p([t('rot und groß', { type: 'textStyle', attrs: { color: '#FF0000', fontSize: '18pt', lang: 'fr-FR' } })])),
    ] },
    p([]),
    { type: 'orderedList', attrs: { start: 3, listStyleType: 'upper-roman' }, content: [
      li(p([t('Nummerierung ab III')]),
        { type: 'orderedList', attrs: { listStyleType: 'lower-alpha-paren' }, content: [li(p([t('a) darunter')]))] }),
      li(p([t('weiter')])),
    ] },
    p([t('unterbrochen')]),
    { type: 'orderedList', attrs: { start: 5, continueNumbering: true, listStyleType: 'upper-roman' },
      content: [li(p([t('zählt weiter mit V')]),
        { type: 'orderedList', attrs: { listStyleType: 'lower-alpha-paren' }, content: [li(p([t('a) vor der Tabelle')]))] })] },
    nestedTable(p([t('Tabelle in der Liste')])),
    { type: 'orderedList', attrs: { start: 6, continueNumbering: true, listStyleType: 'upper-roman' }, content: [
      li({ type: 'orderedList', attrs: { listStyleType: 'lower-alpha-paren' }, content: [li(p([t('b) nach der Tabelle')]))] }),
      li(p([t('VI')]))] },
    // Counts on past a list whose item of sub-lists only has no label.
    p([t('wieder unterbrochen')]),
    { type: 'orderedList', attrs: { start: 7, continueNumbering: true, listStyleType: 'upper-roman' }, content: [li(p([t('VII')]))] },
    p([]),
    { type: 'orderedList', attrs: { listStyleName: 'Outline I.A.1' }, content: [
      li(p([t('Gliederung I.')]),
        { type: 'orderedList', content: [li(p([t('Gliederung A.')]),
          { type: 'orderedList', content: [li(p([t('Gliederung 1.')]))] })] }),
    ] },
    p([]),
    { type: 'orderedList', attrs: { listStyleName: 'Prüfliste' }, content: [
      li(p([t('eigene Listenvorlage')]), { type: 'bulletList', content: [li(p([t('Haken darunter')]))] }),
    ] },

    h(1, 'Tabellen'),
    { type: 'table', attrs: { marginLeft: 1.5, cellPadding: [0.1, 0.3, 0.1, 0.3] }, content: [
      { type: 'tableRow', content: [
        { type: 'tableCell', attrs: { colspan: 2, rowspan: 1, colwidth: null, backgroundColor: '#DDEEFF' },
          content: [p([t('verbunden über zwei Spalten')])] },
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 2, colwidth: null, verticalAlign: 'middle' },
          content: [p([t('über zwei Zeilen')]), nestedTable(nestedTable(p([t('zwei Ebenen tief')]))), p([])] },
      ] },
      { type: 'tableRow', attrs: { rowHeight: 64 }, content: [
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null, borderBottom: '1.5pt double #FF0000' },
          content: [p([t('42')])] },
        { type: 'tableCell', attrs: { colspan: 1, rowspan: 1, colwidth: null, formula: 'A2*2', cellFormat: 'dec2' },
          content: [p([t('84')])] },
      ] },
    ] },
    p([]),
    styledTable(),

    h(1, 'Bilder'),
    p([{ type: 'image', attrs: { src: PNG, width: 96, height: 48, alt: 'inline' } },
      t(' im Lauftext, gedreht daneben: '),
      { type: 'image', attrs: { src: PNG, width: 72, height: 36, rotation: 90 } }]),
    p([{ type: 'image', attrs: { src: PNG, width: 144, height: 96, wrap: 'left', wrapOffset: 1.5, wrapDist: 0.5 } },
      t('Text umfließt das links gesetzte Bild.')]),
    p([{ type: 'image', attrs: { src: PNG, width: 144, height: 48, wrap: 'topBottom', wrapOffsetY: 1.5 } },
      t('Bild über dem Text.')]),

    h(1, 'Textrahmen und Formen'),
    p([{ type: 'textBox', attrs: { width: 240, height: 96, fillColor: '#FFE0A0', strokeColor: '#0070C0', strokeWidthPt: 2 }, content: [
      p([t('Ein Rahmen mit Liste und Bild:')]),
      { type: 'bulletList', content: [li(p([t('Punkt im Rahmen')]))] },
      nestedTable(p([t('Tabelle im Rahmen')])),
      p([{ type: 'image', attrs: { src: PNG, width: 48, height: 24 } }]),
    ] }]),
    p([{ type: 'textBox', attrs: { strokeColor: null, width: 192, height: 96, shapeKind: 'roundRect', fillColor: '#DDEEFF', wrap: 'right', wrapOffset: 1.5 }, content: [
      p([t('Form mit Text')]),
    ] }]),
    p([{ type: 'textBox', attrs: { fillColor: null, width: 200, height: 60, shapeKind: 'line', strokeColor: '#000000', wrap: 'topBottom', wrapOffset: 2, wrapOffsetY: 0.5 }, content: [p([])] },
      t('Linie, vom Anker versetzt.')]),
    p([{ type: 'textBox', attrs: { fillColor: null, strokeColor: null, width: 96, height: 144, textVertical: true }, content: [
      p([t('senkrecht')]),
    ] }]),
    p([{ type: 'textBox', attrs: { fillColor: null, width: 144, height: 72, shapeKind: 'ellipse', strokeColor: '#C00000', strokeWidthPt: 1.5, strokeDash: 'dash' }, content: [p([t('gestrichelt')])] }]),
    p([{ type: 'textBox', attrs: { fillColor: null, strokeColor: null, width: 144, height: 72, rotation: 30, fixedHeight: true }, content: [p([t('gedreht, fest')])] },
      { type: 'textBox', attrs: { fillColor: null, strokeColor: null, width: 144, height: 72, rotation: 300 }, content: [p([t('gedreht, wachsend')])] }]),
    p([t('Gruppe: '), { type: 'frameGroup', attrs: { width: 240, height: 120 }, content: [
      { type: 'textBox', attrs: { strokeColor: null, width: 144, height: 72, wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 0, fillColor: '#DDEEFF' }, content: [p([t('in der Gruppe')])] },
      { type: 'image', attrs: { src: PNG, width: 96, height: 48, wrap: 'through', inFront: true, wrapOffset: 3.81, wrapOffsetY: 1.905 } },
      chart(96, 48, { wrap: 'through', inFront: true, wrapOffset: 0, wrapOffsetY: 1.905 }),
    ] }]),
    p([t('Diagramm: '), chart(288, 192)]),
    p([{ type: 'textBox', attrs: { fillColor: null, strokeColor: null, width: 288, height: 96, fixedHeight: true, textWarp: 'textArchUp' }, content: [
      { type: 'paragraph', attrs: { textAlign: 'center' }, content: [{ type: 'text', text: 'WordArt', marks: [{ type: 'bold' },
        { type: 'textStyle', attrs: { color: '#4472C4', fontSize: '36pt', textOutline: { color: '#1F3864', widthPt: 0.75 } } }] }] },
    ] }]),

    h(1, 'Formeln'),
    p([t('Inline: '), { type: 'formula', attrs: { latex: 'x^{2}+1', display: false } }, t(' im Satz.')]),
    p([{ type: 'formula', attrs: { latex: '\\frac{a}{b}+\\sqrt{x+1}', display: true } }]),

    h(1, 'Noten und Anmerkungen'),
    p([t('Eine Fußnote'), { type: 'noteRef', attrs: { id: 'f1', kind: 'footnote', text: '1' } },
      t(' und eine Endnote'), { type: 'noteRef', attrs: { id: 'e1', kind: 'endnote', text: 'i' } },
      t(' und ein Stern'), { type: 'noteRef', attrs: { id: 'f2', kind: 'footnote', text: '*' } }, t('.')]),
    p([t('kommentiert', { type: 'comment', attrs: { id: 'c1', author: 'Test Autor',
      date: '2026-03-04T05:06:07', text: 'Check & <this> "here"', resolved: false } }),
      t(' und erledigt', { type: 'comment', attrs: { id: 'c2', author: 'Test Autor',
        date: '2026-03-04T05:06:08', text: 'done', resolved: true } })]),
    p((() => {
      const mark = (id: string, text: string) => ({ type: 'comment', attrs: { id, author: 'Test Autor', date: '2026-03-04T05:06:09', text, resolved: false } });
      const [outer, inner] = [mark('c3', 'outer'), mark('c4', 'inner')];
      return [t('Kommentare ', outer), t('überlappen', outer, inner), t(' sich', inner)];
    })()),
    p([t('eingefügt', { type: 'insertion', attrs: { id: 'rv1', author: 'Rev Autor', date: '2026-05-06T07:08:09' } }),
      t(' und '),
      t('gestrichen', { type: 'deletion', attrs: { id: 'rv2', author: 'Rev Autor', date: '2026-05-06T07:08:10' } })]),

    h(1, 'Verweise und Felder'),
    p([t('Ziel mit Lesezeichen', { type: 'bookmark', attrs: { name: 'ziel1' } })]),
    p([t('Siehe '), { type: 'crossRef', attrs: { name: 'ziel1', format: 'text', text: 'Ziel mit Lesezeichen' } },
      t(' auf Seite '), { type: 'crossRef', attrs: { name: 'ziel1', format: 'page', text: '1' } }, t('.')]),
    p([t('Abbildung '), { type: 'sequenceField', attrs: { category: 'figure', format: '1', number: 1 } },
      t(' und Tabelle '), { type: 'sequenceField', attrs: { category: 'table', format: 'a', number: 1 } }, t('.')]),
    p([t('Stichwort'), { type: 'indexEntry', attrs: { term: 'Größe & <term>', key1: 'Key "1"' } },
      t(' im Text, zitiert nach '),
      { type: 'bibliographyEntry', attrs: { identifier: 'src1', type: 'book',
        fields: { author: 'Knuth, Donald', title: 'Art & <of> "CS"', year: '1986' }, text: '' } }, t('.')]),
    p([t('Heute: '), { type: 'dateTimeField', attrs: { kind: 'date', format: 'dmy_dots', fixed: false, value: '2026-08-16T10:30:00' } },
      t(' um '), { type: 'dateTimeField', attrs: { kind: 'time', format: 'hm24', fixed: false, value: '2026-08-16T10:30:00' } }]),
    p([t('Diese Seite: '), { type: 'pageNumber' }, t(' von '), { type: 'pageCount' }]),
    p([t('An '), { type: 'placeholderField', attrs: { text: 'Empfängername' } }, t(', '),
      { type: 'ruby', attrs: { base: '漢字', text: 'かんじ' } }]),
    p([t('Formular: '), { type: 'contentControl', attrs: { kind: 'checkbox', checked: true, alias: 'Zustimmung' } }, t(' '),
      { type: 'contentControl', attrs: { kind: 'dropdown', items: [{ display: 'Rot', value: 'r' }, { display: 'Grün & <blau>', value: 'g' }], text: 'Rot' } }, t(' '),
      { type: 'contentControl', attrs: { kind: 'date', date: '2026-08-16', dateFormat: 'dd.MM.yyyy', text: '16.08.2026' } }, t(' '),
      { type: 'contentControl', attrs: { kind: 'text', placeholder: 'Name' } }, t(' '),
      { type: 'contentControl', attrs: { kind: 'checkbox', legacy: true, tag: 'Haken1', checked: true }, marks: [{ type: 'bookmark', attrs: { name: 'Haken1' } }] }, t(' '),
      { type: 'contentControl', attrs: { kind: 'text', legacy: true, tag: 'Text1', text: 'Alt', placeholder: 'Vorgabe' }, marks: [{ type: 'bookmark', attrs: { name: 'Text1' } }] }]),
    p([t('Ein '), { type: 'contentControl', attrs: { kind: 'dropdown', legacy: true, tag: 'Liste1',
      items: [{ display: 'Ja', value: 'Ja' }, { display: 'Nein & <x>', value: 'Nein & <x>' }], text: 'Nein & <x>' },
      marks: [{ type: 'bookmark', attrs: { name: 'Liste1' } }] }, t(' Altfeld.')]),
    p([{ type: 'contentControl', attrs: { kind: 'checkbox', checked: false } }, t(' Prüfpunkt einer Checkliste')]),
    p([t('Formel '), { type: 'sequenceField', attrs: { category: 'equation', format: '1', number: 1, chapterLevel: 1, chapterSep: '-', chapter: '6' } },
      t(', Listing '), { type: 'sequenceField', attrs: { category: 'listing', format: 'I', number: 1 } },
      t(', Schema '), { type: 'sequenceField', attrs: { category: 'Schema', format: '1', number: 1 } }], { styleName: 'Caption' }),
    p([t('Wieder '), { type: 'crossRef', attrs: { name: 'ziel1', format: 'direction', text: 'oben' } },
      t(', Seite '), { type: 'crossRef', attrs: { name: 'ziel1', format: 'page', text: '1' } },
      t(', '), t('zum Ziel', { type: 'link', attrs: { href: '#ziel1' } }), t('.')]),
    p([t('Titel '), { type: 'docInfoField', attrs: { kind: 'title', text: 'Grenzdokument' } },
      t(' von '), { type: 'docInfoField', attrs: { kind: 'author', text: 'Test Autor' } },
      t(', fest: '), { type: 'docInfoField', attrs: { kind: 'keywords', text: 'Alt', locked: true } },
      t(', Stichwort '), { type: 'indexEntry', attrs: { term: 'Unterbegriff', key1: 'Ober', key2: 'Mitte' } },
      { type: 'indexEntry', attrs: { term: 'Verweis', seeAlso: 'siehe Größe' } }]),
    // document assembly: a mail-merge field, a user variable, conditional text, a paragraph
    // a condition hides (ODF only) and a run of blocks linked to another file
    p([t('Liebe '), { type: 'mergeField', attrs: { name: 'First Name' }, marks: [{ type: 'bold' }] },
      t(' von '), { type: 'variableField', attrs: { name: 'firma', text: 'Muster & <Co>' } }, t(': '),
      { type: 'conditionalText', attrs: { condition: 'anzahl > 2 and firma != "x"', then: 'viele "Grüße"', else: 'Gruß', text: 'viele "Grüße"' } }]),
    p([{ type: 'hiddenParagraph', attrs: { condition: 'anzahl == 7' } }, t('Nur bei sieben verborgen.')]),
    { type: 'heading', attrs: { level: 2, linkSource: 'Teil B.odt' }, content: [t('Verknüpft')] },
    { type: 'bulletList', attrs: { linkSource: 'Teil B.odt' }, content: [li(p([t('aus der Quelle')]))] },
    p([t('Ende der Verknüpfung')], { linkSource: 'Teil B.odt' }),
    p([t('Initiale vor dem Text, der daneben umbricht.')], { dropCap: { lines: 2, length: 1, distance: 0.5, style: null } }),
    p([t('Weg ', { type: 'deletion', attrs: { id: 'rv7', author: 'Rev Autor', date: '2026-05-06T07:08:10' } }), t('gestrichenes Initialwort.')],
      { dropCap: { lines: 2, length: 0, distance: 0, style: null } }),
    p([t('Sichtbar, '), t('verborgen', { type: 'textStyle', attrs: { hidden: true } }), t(' und wieder sichtbar.')]),
    p([t('Kontextabstand eins')], { contextualSpacing: true, spaceAfter: 12 }),
    p([t('Kontextabstand zwei')], { contextualSpacing: true, spaceBefore: 12 }),
    { type: 'heading', attrs: { level: 2, styleName: 'Standard', keepNext: false }, content: [t('Gliederungsebene auf Fließtext')] },
    { type: 'bulletList', attrs: { bulletImage: { src: PNG, width: 12.5, height: 8 } }, content: [li(p([t('Bildaufzählung')]))] },
    p([t('Mehrteilige Fußnote'), { type: 'noteRef', attrs: { id: 'f3', kind: 'footnote', text: '3' } }]),
    { type: 'tableOfContents', attrs: { entries: [], title: '', index: 'toc', leader: '.', tabPosCm: null, maxLevel: 3,
      links: false, sourceStyles: [{ style: 'Merksatz', level: 2 }] } },
    { type: 'tableOfContents', attrs: { entries: [], title: '', index: 'figures', leader: '.', tabPosCm: null, maxLevel: 10, seqCategory: 'equation' } },
    { type: 'tableOfContents', attrs: { entries: [], title: '', index: 'toc',
      leader: '.', tabPosCm: null, maxLevel: 3 } },
    { type: 'tableOfContents', attrs: { entries: [], title: '', index: 'alphabetical',
      leader: '.', tabPosCm: null, maxLevel: 10 } },
    { type: 'tableOfContents', attrs: { entries: [], title: '', index: 'bibliography',
      leader: '.', tabPosCm: null, maxLevel: 10, citationStyle: 'apa' } },

    h(1, 'Layout'),
    { type: 'columns', attrs: { count: 2, gapCm: 1 }, content: [
      p([t('Erste Spalte mit etwas Text, der umbricht.')]),
      // Its margin is measured against the column, not the page's text width.
      { type: 'table', attrs: { marginLeft: 0.5 }, content: [
        { type: 'tableRow', content: [cell(p([t('Spalte')])), cell(p([t('Tabelle')]))] },
        { type: 'tableRow', content: [cell(p([t('zweite')])), cell(p([t('Zeile')]))] },
      ] },
      p([t('Und noch ein Absatz im Spaltensatz.')]),
    ] },
    p([t('Nach einem Seitenumbruch.')], { breakBefore: 'page' }),
    // ODF has no section that does not also break the page: naming a master page is
    // one, so a section start carries both here.
    p([t('Nach einem Abschnittswechsel.')], { sectionBreak: true, breakBefore: 'page' }),
    h(2, 'Unterkapitel'),
    h(3, 'Tiefer'),
    p([t('Word 与中文', { type: 'textStyle', attrs: { fontFamily: 'Arial', fontFamilyAsian: 'SimHei', lang: 'en-GB', langAsian: 'ja-JP' } }), t(' '),
      t('只有中文字体', { type: 'textStyle', attrs: { fontFamilyAsian: 'KaiTi' } })]),
    // Shape effects and aligned tables sit on the last, short page: the pages above
    // end near their foot, where the formats' older layout differences tip pagination.
    p([{ type: 'textBox', attrs: { strokeColor: null, width: 96, height: 72, fillColor: '#FFC000', fillGradient: { angle: 135, stops: [{ pos: 0, color: '#FFC000' }, { pos: 1, color: '#0070C0' }] }, shadow: { x: 4.8, y: 4.8, blur: 0, color: '#808080', opacity: 1 } }, content: [p([t('Verlauf')])] },
      { type: 'textBox', attrs: { width: 96, height: 72, shapeKind: 'ellipse', fillColor: '#DDEEFF', strokeColor: '#000000', shadow: { x: 9.6, y: 9.6, blur: 4.8, color: '#404040', opacity: 0.5 } }, content: [p([t('Schatten')])] },
      { type: 'textBox', attrs: { strokeColor: null, width: 96, height: 72, fillColor: '#00B050', fillOpacity: 0.4 }, content: [p([t('durchsichtig')])] },
      { type: 'textBox', attrs: { strokeColor: null, width: 96, height: 72, shapeKind: 'hexagon', fillColor: '#C00000', fillGradient: { angle: 90, stops: [{ pos: 0.2, color: '#C00000' }, { pos: 1, color: '#FFFFFF' }] } }, content: [p([t('Sechseck')])] }]),
    p([]),
    // Aligned in the text width: centred between equal margins, right-aligned after one.
    { type: 'table', attrs: { marginLeft: 3, marginRight: 3, align: 'center' }, content: [
      { type: 'tableRow', content: [cell(p([t('zentriert')])), cell(p([t('schmal')]))] }] },
    p([]),
    { type: 'table', attrs: { marginLeft: 6, align: 'right' }, content: [
      { type: 'tableRow', content: [cell(p([t('rechts')])), cell(p([t('bündig')]))] }] },
    p([]),
    { type: 'noteSection', content: [
      { type: 'note', attrs: { id: 'f1', kind: 'footnote', label: null, text: '1' },
        content: [t('Der Fußnotentext von '), { type: 'variableField', attrs: { name: 'firma', text: 'Muster & <Co>' } }] },
      { type: 'note', attrs: { id: 'e1', kind: 'endnote', label: null, text: 'i' },
        content: [t('Der Endnotentext.')] },
      { type: 'note', attrs: { id: 'f2', kind: 'footnote', label: '*', text: '*' },
        content: [t('Die Sternnote.')] },
      { type: 'note', attrs: { id: 'f3', kind: 'footnote', label: null, text: '3', textAlign: 'center', spaceBefore: 6, spaceAfter: 3, indent: 1.5, indentFirst: -0.5, keepLines: true },
        content: [t('Erster Absatz der Note.')] },
      { type: 'note', attrs: { id: 'f3', kind: 'footnote', label: null, text: '' },
        content: [t('Zweiter Absatz mit Feld '), { type: 'contentControl', attrs: { kind: 'text', text: 'in der Note' } }] },
    ] },
  ] };
}

// A custom style in every family, over the built-ins.
export function kitchenSinkSheet(): StyleSheet {
  const sheet = builtinStyleSheet();
  sheet.paragraph['Merksatz'] = { name: 'Merksatz', parent: 'Standard',
    para: { spaceBefore: 6, spaceAfter: 6, indent: 1 },
    text: { bold: true, color: '#004080', textAnimation: 'blinkBackground', textScale: 110, highlight: '#E0F0FF' } };
  sheet.character['Laut'] = { name: 'Laut', parent: null, next: null, para: {}, text: { underline: { style: 'dotted', color: '#C00000', bold: true }, strike: { style: 'double' }, caps: 'smallCaps', shadow: true } };
  sheet.character['Markiert'] = { name: 'Markiert', parent: null, next: null, para: {},
    text: { textScale: 90, textPosition: 2, textBorder: '0.5pt solid #C00000', textBorderPadding: 1, highlight: '#FFFF00' } };
  sheet.character['Hochgestellt'] = { name: 'Hochgestellt', parent: 'Markiert', next: null, para: {},
    text: { vertAlign: 'superscript', textScale: 100, textBorder: 'none' } };
  sheet.list['Prüfliste'] = { name: 'Prüfliste', levels: [
    { kind: 'number', numType: 'upper-roman-paren', markerAlign: 'right', indentCm: 0.5 },
    { kind: 'bullet', bulletChar: '✓' },
    { kind: 'number', numType: 'lower-alpha', startAt: 3 },
  ] };
  return sheet;
}

export function kitchenSinkOptions(): {
  hf: HfExport; language: { language: string; country: string };
  notesSettings: NoteSettings; props: DocProperties; pageNumbering: PageNumbering;
  decor: PageDecor; lineNumbering: LineNumbering;
} {
  const hfDoc = (kind: 'header' | 'footer'): N => ({ type: 'doc', content: [p([
    { type: 'chapterField', attrs: { level: 1, text: 'Zeichenformatierung', ...(kind === 'footer' ? { display: 'number-and-name' } : {}) } },
    t('\t'), t(kind === 'header' ? 'Kopfzeile ' : 'Fußzeile '), { type: 'variableField', attrs: { name: 'firma', text: 'Muster & <Co>' } }, t('\tSeite '),
    { type: 'pageNumber' }, t(' von '), { type: 'pageCount' },
  ])] });
  return {
    hf: { header: hfDoc('header'), footer: hfDoc('footer'),
      headerFirst: null, footerFirst: null, differentFirstPage: true,
      headerEven: null, footerEven: null, differentOddEven: false,
      // The body's `sectionBreak` opens the second set: without one it switches to nothing.
      sections: [
        { header: hfDoc('header'), footer: hfDoc('footer'), differentFirstPage: true },
        { header: hfDoc('header'), footer: null },
      ],
      pageCount: 3, headerDistanceCm: 1, footerDistanceCm: 1 },
    language: { language: 'de', country: 'DE' },
    notesSettings: (() => {
      const s = structuredClone(DEFAULT_NOTE_SETTINGS);
      s.footnote.suffix = ')';
      return s;
    })(),
    props: { title: 'Grenzdokument', subject: 'Exportprüfung', author: 'Test Autor',
      keywords: 'Test, Export, Schema', description: 'Ein Dokument mit allen Funktionen.',
      custom: [{ name: 'Projekt & <Nr>', type: 'text', value: 'Grenze' }, { name: 'Umfang', type: 'number', value: '42' },
        { name: 'Geprüft', type: 'boolean', value: 'true' }, { name: 'Stichtag', type: 'date', value: '2026-08-16' }],
      variables: [{ name: 'firma', value: 'Muster & <Co>' }, { name: 'anzahl', value: '3' }] },
    pageNumbering: { format: '1', start: 1 },
    decor: { background: '#FFFDF5',
      border: { widthPt: 0.5, color: '#000000', paddingCm: 0.2 },
      watermark: { text: 'ENTWURF', font: 'Liberation Sans', color: '#C0C0C0', angle: 45, transparency: 50 } },
    lineNumbering: { on: true, interval: 5, distanceCm: 0.5, restart: 'page', countEmpty: true },
  };
}
