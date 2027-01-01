// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The assistant's coverage matrix: every schema node, mark and attribute and every ribbon
// command names the tool call that reaches it, or why the assistant leaves it alone. A new
// feature fails here until it is classified; each check also proves the model reads it back.
import { describe, it, expect, beforeEach } from 'vitest';
import { Editor, getSchema } from '@tiptap/core';
import { Mapping } from '@tiptap/pm/transform';
import type { Node as PMNode } from '@tiptap/pm/model';
import { extensions } from '../../src/lib/editor/extensions';
import { RIBBON_COMMANDS } from '../../src/lib/components/ribbon/commands';
import { blockTexts, serializeDoc } from '../../src/lib/ai/doc';
import { runTool, type AiHost, type TurnContext } from '../../src/lib/ai/tools';
import { EMPTY_HF_SET, loadExtraHfSections, saveDifferentFirstPage, saveDifferentOddEven, saveExtraHfSections, saveHfDoc } from '../../src/lib/storage/headerFooter';
import { savePageFormat } from '../../src/lib/storage/pageFormat';
import { saveOrientation } from '../../src/lib/storage/pageOrientation';
import { loadPageMargins, savePageMargins } from '../../src/lib/storage/pageMargins';
import { loadPageNumbering, savePageNumbering } from '../../src/lib/storage/pageNumbering';
import { saveDocumentLanguage } from '../../src/lib/storage/documentLanguage';
import { loadDocProperties, saveDocProperties } from '../../src/lib/storage/docProperties';
import { loadHyphenation, saveHyphenation } from '../../src/lib/storage/hyphenation';
import { loadLineNumbering, saveLineNumbering } from '../../src/lib/storage/lineNumbering';
import { loadPageDecor, savePageDecor } from '../../src/lib/storage/pageDecor';
import { loadFoldMarks, saveFoldMarks } from '../../src/lib/storage/foldMarks';
import { loadPageRtl, savePageRtl } from '../../src/lib/storage/writingMode';
import { noteSettings } from '../../src/lib/storage/notes.svelte';
import { TOOLS, chatSystemPrompt } from '../../src/lib/ai/tools';
import { putListStyle, setOutline } from '../../src/lib/styles/sheet.svelte';

type Call = [string, Record<string, unknown>];
/** A doc (default one paragraph), the calls, and what must hold afterwards. */
type Check = { doc?: string; calls: Call[]; ok: (doc: PMNode) => boolean };
type Entry = Check | { na: string } | { same: string } | { todo: string } | { browser: string };

const na = (why: string): Entry => ({ na: why });
const same = (key: string): Entry => ({ same: key });
const todo = (what: string): Entry => ({ todo: what });
// Reached, but only a browser parses the CSS that carries it.
const browser = (how: string): Entry => ({ browser: how });
const check = (calls: Call | Call[], ok: Check['ok'], doc?: string): Entry => ({ calls: Array.isArray(calls[0]) ? calls as Call[] : [calls as Call], ok, doc });

const UI = na('an app action or view setting, not document content');
const IMPORT = na('kept from imported files; the editor offers no control for it');
const ASIAN = na('Asian layout, kept from imported files');

// The first node of a type, its attrs, the marks on the first text.
function first(doc: PMNode, type: string): PMNode | null {
  let hit: PMNode | null = null;
  doc.descendants((n) => { hit ??= n.type.name === type ? n : null; return !hit; });
  return hit;
}
const attr = (type: string, key: string, want: unknown) => (doc: PMNode) => first(doc, type)?.attrs[key] === want;
const para = (key: string, want: unknown) => attr('paragraph', key, want);
const hasMark = (name: string, test: (attrs: Record<string, unknown>) => boolean = () => true) => (doc: PMNode) => {
  let found = false;
  doc.descendants((n) => { found ||= n.marks.some((m) => m.type.name === name && test(m.attrs)); });
  return found;
};
const fmt = (args: Record<string, unknown>): Call => ['format', { from: 1, ...args }];
const css = (value: string): Call => fmt({ css: value });
const insert = (html: string): Call => ['insert_paragraphs', { after: 1, html }];
const TABLE = '<table><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></table>';
const FRAME = '<p>x</p><p><img src="data:image/png;base64,AA==" width="100" height="100" data-wrap="right"> text</p>';
const LIST = '<p>x</p><ul><li><p>one</p></li><li><p>two</p></li></ul>';
const frame = (args: Record<string, unknown>): Call => ['frame', { paragraph: 2, ...args }];
const table = (action: string, args: Record<string, unknown> = {}): Call => ['table', { paragraph: 1, action, ...args }];
const box = (style: string): Call[] => [['insert_frame', { paragraph: 1, kind: 'text_box' }], ['frame', { paragraph: 1, css: style }]];
const page = (args: Record<string, unknown>): Call => ['set_page', args];

const SCHEMA: Record<string, Entry> = {
  doc: na('the document itself'),
  text: check(insert('<p>New</p>'), (d) => d.textContent.includes('New')),
  paragraph: same('text'),
  'paragraph.indent': check(css('margin-left: 1cm'), para('indent', 1)),
  'paragraph.indentChars': ASIAN,
  'paragraph.indentRightChars': ASIAN,
  'paragraph.indentFirstChars': ASIAN,
  'paragraph.indentRight': check(css('margin-right: 2cm'), para('indentRight', 2)),
  'paragraph.indentFirst': check(css('text-indent: 1cm'), para('indentFirst', 1)),
  'paragraph.joinPrev': IMPORT,
  'paragraph.hiddenMark': IMPORT,
  'paragraph.markRun': IMPORT,
  'paragraph.framePr': IMPORT,
  'paragraph.docxParaRaw': IMPORT,
  'note.docxParaRaw': IMPORT,
  'paragraph.docxSdt': IMPORT,
  'note.docxSdt': IMPORT,
  'tableOfContents.docxSdt': IMPORT,
  'paragraph.revMark': same('mark:insertion'),
  'paragraph.revFormat': check(fmt({ align: 'center' }), (doc) => !!doc.firstChild?.attrs.revFormat),
  'table.joinPrev': IMPORT,
  'bulletList.joinPrev': IMPORT,
  'listItem.joinPrev': IMPORT,
  // A linked section's source: set by Insert ▸ Text from File or read from a file, never written by the model.
  'paragraph.linkSource': IMPORT,
  'bulletList.linkSource': same('paragraph.linkSource'),
  'table.linkSource': same('paragraph.linkSource'),
  'paragraph.lineHeight': check(css('line-height: 1.5'), para('lineHeight', '1.5')),
  'paragraph.snapToGrid': ASIAN,
  'paragraph.spaceBefore': check(css('margin-top: 6pt'), para('spaceBefore', 6)),
  'paragraph.spaceAfter': check(css('margin-bottom: 6pt'), para('spaceAfter', 6)),
  'paragraph.backgroundColor': check(css('background: #EEEEEE'), para('backgroundColor', '#EEEEEE')),
  'paragraph.borderTop': check(css('border: 1pt solid #000000'), para('borderTop', '1pt solid #000000')),
  'paragraph.borderRight': same('paragraph.borderTop'),
  'paragraph.borderBottom': same('paragraph.borderTop'),
  'paragraph.borderLeft': same('paragraph.borderTop'),
  'paragraph.borderJoin': todo('the lines between like ruled paragraphs (the border picker sets it); the dialect has no token for it'),
  'paragraph.contextualSpacing': todo('no space between paragraphs of the same style (the paragraph dialog sets it); the dialect has no token for it'),
  'paragraph.borderPadding': na('the gap to the rule: read from files, a rule drawn here sets one point'),
  'paragraph.fontSize': na('the paragraph mark\'s own font, which follows its text'),
  'paragraph.fontFamily': same('paragraph.fontSize'),
  'paragraph.fontFamilyAsian': ASIAN,
  'paragraph.styleName': check(fmt({ style: 'Quote' }), para('styleName', 'Quotations')),
  'paragraph.breakBefore': check(css('break-before: page'), para('breakBefore', 'page')),
  'paragraph.widowControl': check(css('widows: 1'), para('widowControl', false)),
  'paragraph.keepNext': check(css('break-after: avoid'), para('keepNext', true)),
  'paragraph.keepLines': check(css('break-inside: avoid'), para('keepLines', true)),
  'paragraph.dropCap': check(css('initial-letter: 3'), (d) => first(d, 'paragraph')?.attrs.dropCap?.lines === 3),
  'paragraph.noHyphenation': check(css('hyphens: none'), para('noHyphenation', true)),
  'paragraph.sectionBreak': check([['format', { from: 2, css: 'page: next' }], ['set_header_footer', { zone: 'header', section: 2, html: '<p>Two</p>' }]],
    (d) => d.child(1).attrs.sectionBreak === true && JSON.stringify(loadExtraHfSections()[0]?.header).includes('Two'), '<p>x</p><p>y</p>'),
  'paragraph.dir': check(css('direction: rtl'), para('dir', 'rtl')),
  'paragraph.lang': check(['set_language', { language: 'de-DE', from: 1 }], para('lang', 'de-DE')),
  'paragraph.langAsian': ASIAN,
  'paragraph.tabStops': check(css('tab-stops: 8cm center, 16cm right dotted'), para('tabStops', '8c;16r.')),
  'paragraph.textAlign': check(fmt({ align: 'center' }), para('textAlign', 'center')),
  heading: check(fmt({ style: 'Heading 2' }), attr('heading', 'level', 2)),
  'heading.level': same('heading'),
  'heading.numLevel': check([['set_style', { name: 'Heading 1', heading_numbers: '1.1' }], fmt({ list: 'none' })], attr('heading', 'numLevel', 0), '<h1>Preface</h1><h1>One</h1>'),
  hardBreak: check(insert('<p>a<br>b</p>'), (d) => !!first(d, 'hardBreak')),
  placeholderField: check(insert('<p><input placeholder="Name"></p>'), (d) => !!first(d, 'placeholderField')),
  'placeholderField.text': same('placeholderField'),
  // The model reads its shown text; a file's own field is no one to type anew.
  foreignField: IMPORT,
  'foreignField.format': same('foreignField'),
  'foreignField.code': same('foreignField'),
  'foreignField.decl': same('foreignField'),
  'foreignField.text': same('foreignField'),
  docInfoField: check(insert('<p>By {author}</p>'), attr('docInfoField', 'kind', 'author')),
  'docInfoField.kind': same('docInfoField'),
  'docInfoField.display': same('docInfoField'),
  'docInfoField.text': same('docInfoField'),
  variableField: todo('a user variable\'s value (Insert ▸ Field ▸ Variables…); the dialect shows its value as a field and no tool sets variables'),
  'variableField.name': same('variableField'),
  'variableField.text': same('variableField'),
  conditionalText: todo('text chosen by a condition over the user variables (Insert ▸ Field ▸ Conditional Text…); the dialect shows the result only'),
  'conditionalText.condition': same('conditionalText'),
  'conditionalText.then': same('conditionalText'),
  'conditionalText.else': same('conditionalText'),
  'conditionalText.text': same('conditionalText'), 'conditionalText.columns': same('conditionalText'), 'conditionalText.source': IMPORT,
  hiddenParagraph: todo('a paragraph hidden while a condition over the user variables holds (Insert ▸ Field ▸ Hidden Paragraph…); the dialect has no token for it'),
  'hiddenParagraph.condition': same('hiddenParagraph'), 'hiddenParagraph.source': IMPORT,
  mergeField: todo('a mail-merge field (References ▸ Mail Merge); the model reads it as {merge "Name"} but no tool inserts one yet'),
  'mergeField.name': same('mergeField'), 'mergeField.switches': IMPORT, 'mergeField.database': IMPORT, 'mergeField.table': IMPORT, 'mergeField.tableType': IMPORT,
  'docInfoField.locked': todo('a lock that keeps the field from updating (context menu Lock Field); the dialect has no token for it'),
  contentControl: check(insert('<p><input type="checkbox" checked> Done</p>'), attr('contentControl', 'checked', true)),
  'contentControl.kind': same('contentControl'),
  'contentControl.alias': same('contentControl'),
  'contentControl.tag': same('contentControl'),
  'contentControl.placeholder': same('contentControl'),
  'contentControl.text': same('contentControl'),
  'contentControl.checked': same('contentControl'),
  'contentControl.checkedChar': same('contentControl'),
  'contentControl.uncheckedChar': same('contentControl'),
  'contentControl.items': check(insert('<p><select><option>A</option><option>B</option></select></p>'), (d) => first(d, 'contentControl')!.attrs.items.length === 2),
  'contentControl.date': check(insert('<p><input type="date" value="2026-01-31"></p>'), attr('contentControl', 'date', '2026-01-31')),
  'contentControl.dateFormat': same('contentControl'),
  'contentControl.dateLang': same('contentControl'),
  'contentControl.legacy': IMPORT,
  'contentControl.legacyProps': IMPORT,
  'contentControl.docxSdt': IMPORT,
  'hardBreak.clear': IMPORT,
  dateTimeField: check(insert('<p><time></time></p>'), (d) => !!first(d, 'dateTimeField')),
  pageNumber: check(insert('<p>Page {page} of {pages}</p>'), (d) => !!first(d, 'pageNumber') && !!first(d, 'pageCount')),
  pageCount: same('pageNumber'),
  'dateTimeField.kind': same('dateTimeField'),
  'dateTimeField.format': check(insert('<p><time format="d MMMM yyyy"></time></p>'), attr('dateTimeField', 'format', 'd MMMM yyyy')),
  'dateTimeField.fixed': check(insert('<p><time datetime="2026-01-31"></time></p>'), attr('dateTimeField', 'fixed', true)),
  'dateTimeField.value': same('dateTimeField.fixed'),
  image: check(insert('<p><img alt="Logo" width="2cm" height="2cm"></p>'), (d) => !!first(d, 'image')),
  'image.src': na('the picture itself; the assistant inserts only placeholders'),
  'image.object': na('a chart kept whole from the file for its own format; nothing to edit'),
  'image.docxDrawing': na('DrawingML of a picture carried to the next DOCX save; nothing to edit'),
  'frameGroup.docxDrawing': na('DrawingML of a grouped picture carried to the next DOCX save'),
  'textBox.docxDrawing': na('DrawingML of a shape carried to the next DOCX save; nothing to edit'),
  'image.original': na('the file\'s own metafile bytes, written back on save; nothing to edit'),
  'image.linked': na('the address of a picture the file only links to, written back on save; never loaded, nothing to edit'),
  'frameGroup.linked': na('the address of a linked picture, which a group has only through its members'),
  'frameGroup.original': na('the file\'s own metafile bytes of a grouped picture, written back on save'),
  'image.chart': todo('a chart\'s data table (Insert ▸ Chart); no tool builds or edits one yet'),
  'image.alt': check(frame({ alt: 'A red logo' }), attr('image', 'alt', 'A red logo'), FRAME),
  'image.width': check(frame({ width_cm: 3 }), (d) => first(d, 'image')!.attrs.width === 113, FRAME),
  'image.height': same('image.width'),
  'image.rotation': check(frame({ rotation: 90 }), attr('image', 'rotation', 90), FRAME),
  'image.flipH': check(frame({ css: 'transform: scaleX(-1)' }), attr('image', 'flipH', true), FRAME),
  'image.flipV': same('image.flipH'),
  'image.wrap': check(frame({ wrap: 'top_bottom' }), attr('image', 'wrap', 'topBottom'), FRAME),
  'image.wrapOffset': check(frame({ x_cm: 2 }), attr('image', 'wrapOffset', 2), FRAME),
  'image.wrapOffsetY': check(frame({ y_cm: 1 }), attr('image', 'wrapOffsetY', 1), FRAME),
  'image.wrapDist': check(frame({ gap_cm: 1 }), (d) => !!first(d, 'image')!.attrs.wrapDist, FRAME),
  'image.anchorPage': na('a frame fixed to a page number; the assistant places frames from their paragraph or page top (y_from), which stays true as text moves'),
  'image.wrapSide': na('the sides an imported file lets text take; a wrap set by a tool names its own'),
  'image.frameAlign': na('the alignment words of an imported file, kept for its save'), 'textBox.frameAlign': same('image.frameAlign'),
  'image.wrapAlign': na('a picture\'s is set only where two imported frames share one band'),
  'image.crop': na('needs the picture, which the model does not see'),
  'image.colorMode': check(frame({ css: 'filter: grayscale(1)' }), attr('image', 'colorMode', 'greyscale'), FRAME),
  'image.border': check(frame({ css: 'border: 2pt solid #ff0000' }), (d) => first(d, 'image')!.attrs.border?.color === '#FF0000', FRAME),
  'image.opacity': check(frame({ css: 'opacity: 0.5' }), attr('image', 'opacity', 0.5), FRAME),
  'image.brightness': check(frame({ css: 'filter: brightness(1.2) contrast(0.8)' }), (d) => first(d, 'image')!.attrs.brightness === 20 && first(d, 'image')!.attrs.contrast === -20, FRAME),
  'image.contrast': same('image.brightness'),
  'image.shadow': check(frame({ css: 'box-shadow: 3px 3px 2px gray' }), (d) => first(d, 'image')!.attrs.shadow?.color === '#808080', FRAME),
  'image.vAlign': na('an in-line picture\'s place against the line, from imported files'),
  'image.wrapFromPage': check(frame({ y_cm: 1, y_from: 'page' }), attr('image', 'wrapFromPage', true), FRAME),
  'image.wrapFromBody': check(frame({ y_cm: 1, y_from: 'margin' }), attr('image', 'wrapFromBody', true), FRAME),
  'image.zIndex': check([frame({ wrap: 'in_front' }), frame({ stack: 'back' })], (d) => first(d, 'image')!.attrs.zIndex != null, FRAME),
  'image.inFront': check(frame({ wrap: 'in_front' }), attr('image', 'inFront', true), FRAME),
  textBox: check(['insert_frame', { paragraph: 1, kind: 'text_box', html: '<p>Box</p>' }], (d) => !!first(d, 'textBox')),
  'textBox.width': check([['insert_frame', { paragraph: 1, kind: 'text_box' }], ['frame', { paragraph: 1, width_cm: 3 }]], (d) => first(d, 'textBox')!.attrs.width === 113),
  'textBox.height': same('textBox.width'),
  'textBox.alt': check([['insert_frame', { paragraph: 1, kind: 'text_box' }], ['frame', { paragraph: 1, alt: 'Note' }]], attr('textBox', 'alt', 'Note')),
  'textBox.rotation': check([['insert_frame', { paragraph: 1, kind: 'text_box' }], ['frame', { paragraph: 1, rotation: 90 }]], attr('textBox', 'rotation', 90)),
  'textBox.wrap': same('image.wrap'),
  'textBox.wrapOffset': same('image.wrapOffset'),
  'textBox.wrapOffsetY': same('image.wrapOffsetY'),
  'textBox.inFront': same('image.inFront'),
  'textBox.zIndex': same('image.zIndex'),
  'textBox.wrapFromPage': same('image.wrapFromPage'),
  'textBox.wrapFromBody': same('image.wrapFromBody'),
  'image.wrapFromCarrier': IMPORT,
  'textBox.wrapFromCarrier': same('image.wrapFromCarrier'),
  frameGroup: todo('a group of frames (Group/Ungroup in the Arrange menu); the dialect lists frames one by one and has no group token'),
  // A group is placed as a picture is: its attrs are the picture's, reached once the group is.
  ...Object.fromEntries(['src', 'alt', 'width', 'height', 'rotation', 'flipH', 'flipV', 'wrap', 'wrapOffset', 'wrapOffsetY', 'wrapDist',
    'anchorPage', 'wrapAlign', 'wrapSide', 'frameAlign', 'crop', 'colorMode', 'border', 'opacity', 'brightness', 'contrast', 'shadow', 'vAlign', 'wrapFromPage',
    'wrapFromBody', 'wrapFromCarrier', 'zIndex', 'inFront', 'object', 'chart'].map((k) => [`frameGroup.${k}`, na('a group\'s placement, a picture\'s attrs; see frameGroup')])),
  'textBox.wrapDist': same('image.wrapDist'),
  'textBox.wrapSide': same('image.wrapSide'),
  'textBox.wrapAlign': todo('a box\'s alignment across its band (Shape Format ▸ Position); the frame tool places it by x_cm only'),
  'textBox.paddingCm': check(box('padding: 0.5cm'), attr('textBox', 'paddingCm', 0.5)),
  'textBox.paddingTopCm': same('textBox.paddingCm'),
  'textBox.paddingBottomCm': same('textBox.paddingCm'),
  'textBox.shapeKind': check(box('border-radius: 50%'), attr('textBox', 'shapeKind', 'ellipse')),
  'textBox.shapePath': same('textBox.shapeKind'),
  'textBox.shapeTextArea': same('textBox.shapeKind'),
  'textBox.shapePreset': same('textBox.shapeKind'),
  'textBox.arrowHeads': todo('arrow heads on a drawn outline; the frame tool has no outline drawing'),
  'textBox.flipV': todo('mirroring a line; the frame tool takes only its angle'),
  'textBox.flipH': same('textBox.flipV'),
  'textBox.textVertical': check(box('writing-mode: vertical-rl'), attr('textBox', 'textVertical', true)),
  'textBox.fixedHeight': check(box('overflow: hidden'), attr('textBox', 'fixedHeight', true)),
  'textBox.textWarp': todo('WordArt\'s warp (Insert ▸ WordArt, Shape Format ▸ Transform); the frame tool has no token for it'),
  'textBox.textVAlign': check(box('vertical-align: middle'), attr('textBox', 'textVAlign', 'middle')),
  'textBox.fillColor': check(box('background: #FFEEDD'), attr('textBox', 'fillColor', '#FFEEDD')),
  'textBox.strokeColor': check(box('border: 2pt solid #FF0000'), attr('textBox', 'strokeColor', '#FF0000')),
  'textBox.strokeWidthPt': same('textBox.strokeColor'),
  'textBox.strokeDash': check(box('border: 2pt dashed #FF0000'), attr('textBox', 'strokeDash', 'dash')),
  'textBox.fillGradient': check(box('background: linear-gradient(90deg, #ff0000, #0000ff)'), (d) => first(d, 'textBox')!.attrs.fillGradient?.stops.length === 2),
  'textBox.shadow': check(box('box-shadow: 4px 4px 3px #808080'), (d) => first(d, 'textBox')!.attrs.shadow?.x === 4),
  'textBox.fillOpacity': check(box('background: rgba(255, 0, 0, 0.5)'), attr('textBox', 'fillOpacity', 0.5)),
  sequenceField: check(insert('<p class="Caption">Figure {figure}: A chart</p>'), attr('sequenceField', 'category', 'figure')),
  'sequenceField.category': same('sequenceField'),
  'sequenceField.format': same('sequenceField'),
  'sequenceField.number': same('sequenceField'),
  'sequenceField.chapterLevel': todo('chapter-numbered captions: the dialect has no token for the chapter prefix yet'),
  'sequenceField.chapterSep': same('sequenceField.chapterLevel'),
  'sequenceField.chapter': same('sequenceField.number'),
  'sequenceField.name': na('the file\'s own counter name, kept for export; a new caption takes its category\'s'),
  indexEntry: check(insert('<p>An <dfn>apple</dfn> a day</p>'), attr('indexEntry', 'term', 'apple')),
  'indexEntry.term': same('indexEntry'),
  'indexEntry.key1': check(insert('<p>A <dfn key="Fruit" subkey="Red" see="See also Pear">apple</dfn></p>'), (d) => {
    const a = first(d, 'indexEntry')!.attrs;
    return a.key1 === 'Fruit' && a.key2 === 'Red' && a.seeAlso === 'See also Pear';
  }),
  'indexEntry.key2': same('indexEntry.key1'),
  'indexEntry.seeAlso': same('indexEntry.key1'),
  'indexEntry.switches': IMPORT,
  bibliographyEntry: check(insert('<p>As shown <cite author="Ada" title="Notes" year="1843">Ada1843</cite>.</p>'), attr('bibliographyEntry', 'identifier', 'Ada1843')),
  'bibliographyEntry.identifier': same('bibliographyEntry'),
  'bibliographyEntry.type': same('bibliographyEntry'),
  'bibliographyEntry.fields': same('bibliographyEntry'),
  'bibliographyEntry.text': same('bibliographyEntry'),
  crossRef: check([fmt({ bookmark: 'intro' }), insert('<p>See page <a href="#intro" class="page"></a>.</p>')], attr('crossRef', 'format', 'page')),
  'crossRef.name': same('crossRef'),
  'crossRef.format': same('crossRef'),
  'crossRef.kind': same('crossRef'),
  'crossRef.link': same('crossRef'),
  'crossRef.sep': same('crossRef'),
  'crossRef.text': same('crossRef'),
  'crossRef.locked': same('docInfoField.locked'),
  ruby: check(insert('<p><ruby>漢<rt>かん</rt></ruby></p>'), (d) => !!first(d, 'ruby')),
  'ruby.base': same('ruby'),
  'ruby.text': same('ruby'),
  formula: check(insert('<p>So \\(e^{i\\pi}+1=0\\).</p>'), attr('formula', 'latex', 'e^{i\\pi}+1=0')),
  'formula.latex': same('formula'),
  'formula.width': na('the box an imported file stores for a formula'),
  'formula.height': same('formula.width'),
  'formula.drop': same('formula.width'),
  'formula.wrapDist': same('formula.width'),
  'formula.displayStyle': na('the size an imported file draws a formula at'),
  'formula.spacing': na('the spacing the application of an imported file draws a formula with'),
  'formula.fonts': na('the fonts, base size and switches an imported formula object names'),
  'formula.textAlign': na('the alignment the text had before a display formula centred its line'),
  'formula.display': same('formula'),
  columns: check(['set_columns', { from: 1, count: 2 }], attr('columns', 'count', 2)),
  'columns.count': same('columns'),
  'columns.gapCm': check(insert('<section columns="2" style="column-gap: 1cm"><p>a</p><p>b</p></section>'), attr('columns', 'gapCm', 1)),
  'columns.widths': IMPORT,
  'columns.separator': check(insert('<section columns="2" style="column-rule: 1px solid"><p>a</p><p>b</p></section>'), attr('columns', 'separator', true)),
  tableOfContents: check(insert('<nav></nav>'), (d) => !!first(d, 'tableOfContents')),
  'tableOfContents.index': check(insert('<nav class="figures"></nav>'), attr('tableOfContents', 'index', 'figures')),
  'tableOfContents.title': check(insert('<nav title="Inhalt" levels="2"></nav>'), attr('tableOfContents', 'title', 'Inhalt')),
  'tableOfContents.maxLevel': check(insert('<nav levels="2"></nav>'), attr('tableOfContents', 'maxLevel', 2)),
  'tableOfContents.minLevel': IMPORT,
  'tableOfContents.outline': IMPORT,
  'tableOfContents.fieldSwitches': IMPORT,
  'tableOfContents.dir': IMPORT,
  'tableOfContents.breakBefore': same('paragraph.breakBefore'),
  'tableOfContents.sectionBreak': same('paragraph.sectionBreak'),
  'tableOfContents.leader': IMPORT,
  'tableOfContents.sourceStyles': check(insert('<nav styles="Quote:2"></nav>'), (d) => first(d, 'tableOfContents')!.attrs.sourceStyles?.[0]?.level === 2),
  'tableOfContents.links': check(insert('<nav links="off"></nav>'), attr('tableOfContents', 'links', false)),
  'tableOfContents.seqCategory': check(insert('<nav category="equation"></nav>'), attr('tableOfContents', 'seqCategory', 'equation')),
  'tableOfContents.tabPosCm': IMPORT,
  'tableOfContents.columns': IMPORT,
  'tableOfContents.columnWidths': IMPORT,
  'tableOfContents.columnGapCm': IMPORT,
  'pageNumber.format': IMPORT,
  'pageCount.format': IMPORT,
  'tableOfContents.pageNumbers': IMPORT,
  'tableOfContents.pagelessLevels': IMPORT,
  'tableOfContents.levelLeaders': IMPORT,
  'tableOfContents.levelTabs': IMPORT,
  'tableOfContents.numberlessLevels': IMPORT,
  'tableOfContents.levelStyles': IMPORT,
  'tableOfContents.levelFormats': IMPORT,
  'tableOfContents.titleStyle': IMPORT,
  'tableOfContents.citationStyle': same('bibliographyEntry'),
  'tableOfContents.citeBrackets': IMPORT,
  'tableOfContents.entries': na('built from the headings'),
  noteRef: check(['rewrite_paragraph', { paragraph: 1, html: 'Text<sup class="footnote">Note</sup>' }], (d) => !!first(d, 'noteRef')),
  'noteRef.id': same('noteRef'),
  'noteRef.kind': check(['rewrite_paragraph', { paragraph: 1, html: 'Text<sup class="endnote">Note</sup>' }], attr('noteRef', 'kind', 'endnote')),
  'noteRef.text': same('noteRef'),
  'noteRef.body': na('the clipboard\'s copy of the note, cleared as soon as it is pasted'),
  note: same('noteRef'),
  'note.id': same('noteRef'),
  'note.kind': same('noteRef.kind'),
  'note.label': todo('a note\'s own mark in place of its number; the insert html has no form for one'),
  'note.text': same('noteRef'),
  'note.styleName': IMPORT,
  'note.markerTab': IMPORT,
  ...Object.fromEntries(['indent', 'indentChars', 'indentRight', 'indentRightChars', 'indentFirst', 'indentFirstChars', 'lineHeight', 'snapToGrid', 'spaceBefore', 'spaceAfter', 'contextualSpacing',
    'backgroundColor', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'borderPadding', 'borderJoin', 'widowControl', 'keepNext', 'keepLines', 'dir', 'tabStops', 'textAlign']
    .map((k) => [`note.${k}`, IMPORT])),
  noteSection: na('the container of the notes'),
  bulletList: check(fmt({ list: 'bullet' }), (d) => !!first(d, 'bulletList')),
  orderedList: check(fmt({ list: 'number' }), (d) => !!first(d, 'orderedList')),
  listItem: same('bulletList'),
  'bulletList.indent': same('paragraph.indent'),
  'bulletList.indentChars': ASIAN,
  'bulletList.indentRightChars': ASIAN,
  'bulletList.indentRight': IMPORT,
  'bulletList.indentFirst': IMPORT,
  'bulletList.indentFirstChars': ASIAN,
  'bulletList.markerAlign': IMPORT,
  'bulletList.hanging': IMPORT,
  'bulletList.bulletImage': todo('a picture as the bullet (the bullet menu picks one); the assistant has no way to pass a picture'),
  'bulletList.markerFormat': IMPORT,
  'bulletList.markerSuffix': IMPORT,
  'bulletList.docxLevel': IMPORT,
  'bulletList.listStyleName': check(['format', { from: 2, style: 'Dashes' }], attr('bulletList', 'listStyleName', 'Dashes'), LIST),
  'bulletList.bulletChar': check(fmt({ from: 2, css: 'list-style-type: "–"' }), attr('bulletList', 'bulletChar', '–'), LIST),
  'orderedList.start': check([fmt({ from: 2, to: 3, list: 'number' }), fmt({ from: 2, css: 'start: 4' })], attr('orderedList', 'start', 4), LIST),
  'orderedList.type': same('orderedList.listStyleType'),
  'orderedList.numPrefix': check([fmt({ from: 2, to: 3, list: 'number' }), fmt({ from: 2, css: 'prefix: "("; suffix: ")"' })], (d) => first(d, 'orderedList')!.attrs.numPrefix === '(' && first(d, 'orderedList')!.attrs.numSuffix === ')', LIST),
  'orderedList.numSuffix': same('orderedList.numPrefix'),
  'orderedList.chainTop': IMPORT,
  'orderedList.numChain': IMPORT,
  'orderedList.chainFormat': IMPORT,
  'orderedList.continueNumbering': na('set where a table splits a list, which counts on past it'),
  'orderedList.numberingId': na('tells the numberings over a table\'s cells apart; set with them'),
  'orderedList.listStyleType': check([fmt({ from: 2, to: 3, list: 'number' }), fmt({ from: 2, css: 'list-style-type: lower-roman' })], attr('orderedList', 'listStyleType', 'lower-roman'), LIST),
  table: check(insert(TABLE), (d) => !!first(d, 'table')),
  'table.breakBefore': same('paragraph.breakBefore'),
  'table.sectionBreak': same('paragraph.sectionBreak'),
  'table.keepRows': check(table('keep_together'), attr('table', 'keepRows', true), TABLE),
  'table.altTitle': IMPORT,
  'table.altText': todo('a table\'s alternative text (Table Properties sets it); no tool writes it yet'),
  'tableCell.noWrap': IMPORT,
  'table.docxRaw': IMPORT,
  'tableRow.docxRaw': IMPORT,
  'tableCell.docxRaw': IMPORT,
  'table.docxSdt': IMPORT,
  'tableRow.docxSdt': IMPORT,
  'tableCell.docxSdt': IMPORT,
  'tableCell.fitText': IMPORT,
  'table.keepNext': check(table('css', { value: 'break-after: avoid' }), attr('table', 'keepNext', true), TABLE),
  'table.repeatHeader': check(table('repeat_header', { value: 'on' }), attr('table', 'repeatHeader', true), TABLE),
  'table.marginLeft': IMPORT,
  'table.marginRight': IMPORT,
  'table.autofit': todo('a lasting AutoFit (Table Layout ▸ AutoFit); the table tool has no layout mode yet, and a fit needs the laid-out page'),
  'table.align': check(table('css', { value: 'margin: 0 auto' }), attr('table', 'align', 'center'), TABLE),
  'table.dir': check(table('css', { value: 'direction: rtl' }), attr('table', 'dir', 'rtl'), TABLE),
  'table.marginTop': check(table('css', { value: 'margin-top: 0.5cm; margin-bottom: 1cm' }), (d) => first(d, 'table')!.attrs.marginTop === 0.5 && first(d, 'table')!.attrs.marginBottom === 1, TABLE),
  'table.marginBottom': same('table.marginTop'),
  'table.cellPadding': check(table('css', { value: 'padding: 0.3cm' }), (d) => JSON.stringify(first(d, 'tableCell')!.attrs.cellPadding) === '[0.3,0.3,0.3,0.3]', TABLE),
  'table.tableStyle': check(table('style', { style: 'Simple Grid' }), (d) => !!first(d, 'table')!.attrs.tableStyle, TABLE),
  'table.tableLook': check(table('header_row', { value: 'on' }), (d) => first(d, 'tableCell')!.attrs.backgroundColor != null, TABLE),
  tableRow: check(table('row_below', { cells: ['x', 'y'] }), (d) => first(d, 'table')!.childCount === 3, TABLE),
  'tableRow.rowHeight': check(table('css', { value: 'height: 1cm' }), (d) => !!first(d, 'tableRow')!.attrs.rowHeight, TABLE),
  'tableRow.cantSplit': check(table('css', { value: 'break-inside: avoid' }), attr('tableRow', 'cantSplit', true), TABLE),
  'tableRow.fixedHeight': check(table('css', { value: 'height: 1cm; overflow: hidden' }), attr('tableRow', 'fixedHeight', true), TABLE),
  'paragraph.revFont': same('paragraph.revFormat'),
  'table.revFormat': same('paragraph.revFormat'),
  'tableRow.revFormat': same('paragraph.revFormat'),
  'tableCell.revFormat': same('paragraph.revFormat'),
  'tableRow.revMark': same('mark:insertion'),
  'tableCell.revMark': same('mark:insertion'),
  tableCell: same('table'),
  tableHeader: check(insert('<table><tr><th>h</th></tr><tr><td>c</td></tr></table>'), (d) => !!first(d, 'tableHeader')),
  'tableCell.formula': check(table('formula', { value: '=SUM(<A1:B1>)' }), (d) => !!first(d, 'tableCell')!.attrs.formula, TABLE),
  'tableCell.cellFormat': todo('a cell\'s number format (the table properties dialog sets it)'),
  'tableCell.textFlow': check(table('css', { value: 'writing-mode: sideways-lr' }), attr('tableCell', 'textFlow', 'btLr'), TABLE),
  'tableCell.backgroundColor': check(table('shade', { color: '#EEEEEE' }), attr('tableCell', 'backgroundColor', '#EEEEEE'), TABLE),
  'tableCell.verticalAlign': check(table('css', { value: 'vertical-align: middle' }), attr('tableCell', 'verticalAlign', 'middle'), TABLE),
  'tableCell.borderTop': check(table('borders', { borders: 'none' }), (d) => first(d, 'tableCell')!.attrs.borderTop != null, TABLE),
  'tableCell.borderRight': same('tableCell.borderTop'),
  'tableCell.borderBottom': same('tableCell.borderTop'),
  'tableCell.borderLeft': same('tableCell.borderTop'),
  'tableCell.diagonalDown': todo('a cell\'s diagonal line (the table properties dialog\'s borders tab sets it)'),
  'tableCell.diagonalUp': same('tableCell.diagonalDown'),
  'tableCell.cellPadding': same('table.cellPadding'),
  'tableCell.region': na('set by the table style'),
  'tableCell.colspan': check(table('merge_right'), attr('tableCell', 'colspan', 2), TABLE),
  'tableCell.rowspan': check(table('merge_down'), attr('tableCell', 'rowspan', 2), TABLE),
  'tableCell.colwidth': check(table('widths', { widths: [30, 70] }), (d) => JSON.stringify(first(d, 'tableCell')!.attrs.colwidth) === '[30]', TABLE),
  'tableCell.align': IMPORT,
  'mark:link': check(['rewrite_paragraph', { paragraph: 1, html: '<a href="https://example.org">site</a>' }], hasMark('link')),
  'mark:link.href': check(fmt({ find: 'world', link: 'https://example.org' }), hasMark('link', (a) => a.href === 'https://example.org')),
  'mark:link.frame': IMPORT,
  'mark:link.location': IMPORT,
  'mark:link.target': IMPORT,
  'mark:link.rel': IMPORT,
  'mark:link.class': IMPORT,
  'mark:link.title': IMPORT,
  'mark:link.plain': IMPORT,
  'mark:charStyle': check(fmt({ find: 'world', style: 'Emphasis' }), hasMark('charStyle')),
  'mark:charStyle.name': same('mark:charStyle'),
  'mark:textStyle': same('mark:textStyle.fontFamily'),
  'mark:textStyle.fontFamily': check(fmt({ font: 'Arial' }), hasMark('textStyle', (a) => a.fontFamily === 'Arial')),
  'mark:textStyle.fontFamilyAsian': ASIAN,
  'mark:textStyle.fontSize': check(fmt({ size_pt: 14 }), hasMark('textStyle', (a) => a.fontSize === '14pt')),
  'mark:textStyle.fontWeight': IMPORT,
  'mark:textStyle.fontStyle': IMPORT,
  'mark:textStyle.noUnderline': IMPORT,
  'mark:textStyle.noStrike': IMPORT,
  'mark:textStyle.color': check(fmt({ color: '#C00000' }), hasMark('textStyle', (a) => !!a.color)),
  'mark:textStyle.caps': check(css('font-variant: small-caps'), hasMark('textStyle', (a) => a.caps === 'smallCaps')),
  'mark:textStyle.textPosition': check(css('vertical-align: 3pt'), hasMark('textStyle', (a) => a.textPosition === 3)),
  'mark:textStyle.letterSpacing': check(css('letter-spacing: 2pt'), hasMark('textStyle', (a) => a.letterSpacing === 2)),
  'mark:textStyle.textBorder': check(insert('<p><span style="border: 1pt solid #000000; padding: 1pt">boxed</span></p>'), hasMark('textStyle', (a) => a.textBorder === '1pt solid #000000' && a.textBorderPadding === 1)),
  'mark:textStyle.kerning': check(css('font-kerning: none'), hasMark('textStyle', (a) => a.kerning === false)),
  'mark:textStyle.kernFromPt': IMPORT,
  'mark:textStyle.fitTextWidth': IMPORT,
  'mark:textStyle.fitTextId': IMPORT,
  'mark:textStyle.bidiEmbed': IMPORT,
  'mark:textStyle.textCombine': IMPORT,
  'mark:textStyle.textCombineId': IMPORT,
  'mark:textStyle.textRotation': IMPORT,
  'mark:textStyle.textRotationFit': IMPORT,
  'mark:textStyle.textAnimation': IMPORT,
  'mark:textStyle.docxRunRaw': IMPORT,
  'mark:textStyle.fontFeatures': check(css('font-feature-settings: "onum" 1, "liga" 0'), hasMark('textStyle', (a) => a.fontFeatures === '-liga&onum')),
  'mark:textStyle.textScale': check(css('font-stretch: 150%'), hasMark('textStyle', (a) => a.textScale === 150)),
  'mark:textStyle.textBorderPadding': same('mark:textStyle.textBorder'),
  'mark:textStyle.emphasis': check(css('text-emphasis: filled dot'), hasMark('textStyle', (a) => a.emphasis === 'dot above')),
  'mark:textStyle.outline': check(css('-webkit-text-stroke: 1px'), hasMark('textStyle', (a) => a.outline === true)),
  'mark:textStyle.shadow': check(css('text-shadow: 1px 1px gray'), hasMark('textStyle', (a) => a.shadow === true)),
  'mark:textStyle.relief': check(css('font-relief: engraved'), hasMark('textStyle', (a) => a.relief === 'engraved')),
  'mark:textStyle.textOutline': check(css('-webkit-text-stroke: 1pt #ff0000'), hasMark('textStyle', (a) => (a.textOutline as { color?: string })?.color === '#FF0000')),
  'mark:textStyle.textShadow': check(css('text-shadow: 2px 2px 3px #808080'), hasMark('textStyle', (a) => (a.textShadow as { blurPt?: number })?.blurPt === 2.25)),
  'mark:textStyle.textGlow': check(css('text-shadow: 0 0 8pt gold'), hasMark('textStyle', (a) => (a.textGlow as { radiusPt?: number })?.radiusPt === 8)),
  'mark:textStyle.textFxRaw': IMPORT,
  'mark:textStyle.hidden': check(css('display: none'), hasMark('textStyle', (a) => a.hidden === true)),
  'mark:textStyle.lang': same('paragraph.lang'),
  'mark:textStyle.langAsian': ASIAN,
  'mark:bold': check(fmt({ bold: true }), hasMark('bold')),
  'mark:italic': check(fmt({ italic: true }), hasMark('italic')),
  'mark:underline': check(fmt({ underline: true }), hasMark('underline')),
  'mark:underline.lineStyle': browser('format css text-decoration-style, which jsdom does not parse'),
  'mark:underline.lineColor': same('mark:underline.lineStyle'),
  'mark:underline.lineBold': same('mark:underline.lineStyle'),
  'mark:underline.lineWords': todo('words-only underline: CSS has no form for it the format tool could state'),
  'mark:strike': check(css('text-decoration: line-through'), hasMark('strike')),
  'mark:strike.lineStyle': same('mark:underline.lineStyle'),
  'mark:docxSdt': IMPORT,
  'mark:docxSdt.docxSdt': IMPORT,
  'mark:symbol': IMPORT,
  'mark:symbol.font': IMPORT,
  'mark:symbol.char': IMPORT,
  'mark:bookmark': check(fmt({ find: 'world', bookmark: 'here' }), hasMark('bookmark', (a) => a.name === 'here')),
  'mark:bookmark.name': same('mark:bookmark'),
  'mark:comment': check(['add_comment', { paragraph: 1, text: 'Why?' }], hasMark('comment')),
  'mark:comment.id': same('mark:comment'),
  'mark:comment.author': same('mark:comment'),
  'mark:comment.date': same('mark:comment'),
  'mark:comment.text': same('mark:comment'),
  'mark:comment.replies': check([['add_comment', { paragraph: 1, text: 'Why?' }], ['reply_comment', { comment: 1, text: 'Because' }]], hasMark('comment', (a) => (a.replies as unknown[]).length === 1)),
  'mark:comment.resolved': check([['add_comment', { paragraph: 1, text: 'Why?' }], ['resolve_comment', { comment: 1 }]], hasMark('comment', (a) => a.resolved === true)),
  'mark:subscript': check(css('vertical-align: sub'), hasMark('subscript')),
  'mark:superscript': check(css('vertical-align: super'), hasMark('superscript')),
  'mark:highlight': check(fmt({ highlight: '#FFFF00' }), hasMark('highlight')),
  'mark:highlight.color': same('mark:highlight'),
  'mark:insertion': check(['replace_text', { paragraph: 1, find: 'world', replace: 'there' }], hasMark('insertion')),
  'mark:insertion.id': same('mark:insertion'),
  'mark:insertion.author': same('mark:insertion'),
  'mark:insertion.date': same('mark:insertion'),
  'mark:insertion.moveId': na('a move is the user\'s: the assistant replaces text, it does not carry it over'),
  'mark:deletion.moveId': same('mark:insertion.moveId'),
  'mark:deletion.cell': na('what a cell counted by, recorded with a paste over it: the assistant pastes over no cell'),
  'mark:formatChange.moveId': same('mark:insertion.moveId'),
  'mark:insertion.comment': na('a reviewer\'s note beside the change, written in the card'),
  'mark:deletion.comment': same('mark:insertion.comment'),
  'mark:formatChange.comment': same('mark:insertion.comment'),
  'mark:deletion': same('mark:insertion'),
  'mark:deletion.id': same('mark:insertion'),
  'mark:deletion.author': same('mark:insertion'),
  'mark:deletion.date': same('mark:insertion'),
  'mark:formatChange': check(fmt({ bold: true }), hasMark('formatChange')),
  'mark:formatChange.id': same('mark:formatChange'),
  'mark:formatChange.author': same('mark:formatChange'),
  'mark:formatChange.date': same('mark:formatChange'),
  'mark:formatChange.old': same('mark:formatChange'),
};

// Ribbon commands: the document features the schema covers point there; the rest says why not.
const RIBBON: Record<string, Entry> = {
  newDocument: UI, newFromTemplate: UI, open: UI, browserDocuments: UI, versionHistory: UI, save: UI, saveAs: UI, saveMyTemplate: UI,
  export: UI, pdfOptions: UI, exportText: UI, exportMarkdown: UI, exportHtml: UI, exportRtf: UI, exportEpub: UI, print: UI, printPreview: UI, about: UI,
  protect: na('a password is the user\'s to choose; the assistant never sees or sets it'),
  collab: na('sharing a document is the user\'s decision, and its link carries the key'),
  docProperties: check(page({ title: 'Report', keywords: 'a, b' }), () => loadDocProperties().title === 'Report'),
  fieldDocProperties: same('docProperties'),
  paste: same('text'), cut: same('mark:deletion'), copy: UI, formatPainter: UI, clipboardHistory: na('this tab\'s own copies, kept from the model on purpose'), pastePlain: same('text'),
  growFont: same('mark:textStyle.fontSize'), shrinkFont: same('mark:textStyle.fontSize'),
  fontFamily: same('mark:textStyle.fontFamily'), fontSize: same('mark:textStyle.fontSize'),
  ...Object.fromEntries(['changeCase', 'case-sentence', 'case-lower', 'case-upper', 'case-capitalize', 'case-toggle']
    .map((id) => [id, na('rewrites the letters themselves; the model writes text in the case it wants')])),
  bold: same('mark:bold'), italic: same('mark:italic'), underline: same('mark:underline'), strike: same('mark:strike'),
  subscript: same('mark:subscript'), superscript: same('mark:superscript'), emphasis: same('mark:textStyle.emphasis'),
  textEffects: same('mark:textStyle.shadow'),
  'textEffects-outline': same('mark:textStyle.textOutline'), 'textEffects-shadow': same('mark:textStyle.textShadow'),
  'textEffects-glow': same('mark:textStyle.textGlow'), 'textEffects-relief': same('mark:textStyle.relief'), 'textEffects-hidden': same('mark:textStyle.hidden'),
  'textEffects-clear': same('clearFormatting'),
  highlight: same('mark:highlight'), fontColor: same('mark:textStyle.color'), underlineColor: same('mark:underline.lineColor'),
  clearFormatting: check([fmt({ bold: true }), fmt({ clear: true })], (d) => !hasMark('bold')(d)),
  bulletList: same('bulletList'), orderedList: same('orderedList'), checklist: same('contentControl'), setNumberingValue: same('orderedList.start'),
  numberFormat: same('orderedList.numPrefix'),
  indentMore: check(fmt({ from: 3, list: 'deeper' }), (d) => !!first(first(d, 'listItem')!, 'bulletList'), LIST), indentLess: check([fmt({ from: 3, list: 'deeper' }), fmt({ from: 3, list: 'shallower' })], (d) => !first(first(d, 'listItem')!, 'bulletList'), LIST),
  sortParagraphs: check(fmt({ from: 2, to: 3, sort: 'desc' }), (d) => first(d, 'listItem')!.textContent === 'two', LIST), ...Object.fromEntries(['sort-asc', 'sort-desc', 'sort-options'].map((k) => [k, same('sortParagraphs')])),
  formattingMarks: UI, lineSpacing: same('paragraph.lineHeight'), lineSpacingOptions: same('paragraph.lineHeight'),
  'align-left': same('paragraph.textAlign'), 'align-center': same('paragraph.textAlign'), 'align-right': same('paragraph.textAlign'), 'align-justify': same('paragraph.textAlign'),
  'textDir-ltr': same('paragraph.dir'), 'textDir-rtl': same('paragraph.dir'),
  paragraphShading: same('paragraph.backgroundColor'), paragraphBorders: same('paragraph.borderTop'),
  find: na('the model reads the whole document'), replace: same('mark:insertion'),
  aiPane: UI, dictate: na('speech typed at the cursor; the model writes text itself'),
  coverPage: todo('cover page gallery: no tool inserts a design; the model can write a title page with insert_paragraphs'),
  ...Object.fromEntries(['classic', 'banner', 'sidebar', 'minimal', 'framed', 'photo', 'remove'].map((k) => [`coverPage-${k}`, same('coverPage')])),
  pageBreak: same('paragraph.breakBefore'), blankPage: same('paragraph.breakBefore'), linesBetween: same('paragraph.borderJoin'), horizontalLine: same('paragraph.borderTop'), table: same('table'), picture: same('image'), textBox: same('textBox'),
  link: same('mark:link.href'), bookmark: same('mark:bookmark'), crossRef: same('crossRef'),
  header: check(['set_header_footer', { zone: 'header', html: '<p>Head</p>' }], () => true),
  footer: check(['set_header_footer', { zone: 'footer', html: '<p>Foot</p>' }], () => true),
  pageNumber: check(['set_header_footer', { zone: 'footer', html: '<p>{page} / {pages}</p>' }], () => true),
  hfOptions: check(['set_header_footer', { zone: 'header', pages: 'first', html: '<p>Title page</p>' }], () => true),
  autoText: na('the user\'s saved snippets; the model writes text itself'),
  autoTextSave: same('autoText'), autoTextManage: same('autoText'), textLibrary: same('autoText'),
  insertTextFromFile: na('reads a file or a stored document the user picks; the model has no access to either'),
  formControl: same('contentControl'),
  dropCap: same('paragraph.dropCap'), 'dropCap-none': same('paragraph.dropCap'), 'dropCap-dropped': same('paragraph.dropCap'), 'dropCap-options': same('paragraph.dropCap'),
  docInfoField: same('docInfoField'), indexOptions: same('tableOfContents.title'), 'docInfo-title': same('docInfoField'), 'docInfo-author': same('docInfoField'), 'docInfo-subject': same('docInfoField'),
  'docInfo-keywords': same('docInfoField'), 'docInfo-description': same('docInfoField'), 'docInfo-fileName': same('docInfoField'), placeholderField: same('placeholderField'),
  userVariables: same('variableField'), conditionalText: same('conditionalText'), hiddenParagraph: same('hiddenParagraph'),
  ruby: same('ruby'), dateTime: same('dateTimeField'), symbol: same('text'), equation: same('formula'),
  margins: check(['set_page', { margins_cm: 3 }], () => loadPageMargins().top === 3),
  'margins-normal': same('margins'), 'margins-narrow': same('margins'), 'margins-wide': same('margins'),
  orientation: check(['set_page', { orientation: 'landscape' }], () => true),
  'orientation-portrait': same('orientation'), 'orientation-landscape': same('orientation'),
  pageSize: check(['set_page', { size: 'A5' }], () => true),
  pageVAlign: todo('set_page has no vertical page alignment yet'),
  'pageVAlign-top': same('pageVAlign'), 'pageVAlign-center': same('pageVAlign'), 'pageVAlign-bottom': same('pageVAlign'), 'pageVAlign-both': same('pageVAlign'),
  columns: same('columns'), 'columns-1': same('columns'), 'columns-2': same('columns'), 'columns-3': same('columns'), columnCount: same('columns'), columnSeparator: same('columns.separator'),
  breaks: same('paragraph.breakBefore'),
  columnBreak: check(['format', { from: 2, css: 'break-before: column' }], (d) => d.child(1).attrs.breakBefore === 'column', '<p>x</p><p>y</p>'),
  'sectionBreak-nextPage': same('paragraph.sectionBreak'), 'sectionBreak-continuous': same('paragraph.sectionBreak'),
  'sectionBreak-odd': check(['format', { from: 2, css: 'break-before: right' }], (d) => d.child(1).attrs.sectionBreak === true && loadExtraHfSections()[0]?.startsOn === 'odd', '<p>x</p><p>y</p>'),
  'sectionBreak-even': check(['format', { from: 2, css: 'break-before: left' }], () => loadExtraHfSections()[0]?.startsOn === 'even', '<p>x</p><p>y</p>'),
  hyphenation: check(page({ hyphenation: true }), () => loadHyphenation()),
  pageNumberFormat: check(page({ page_numbers: 'i' }), () => loadPageNumbering().format === 'i'),
  lineNumbers: check(page({ line_numbers: true }), () => loadLineNumbering().on),
  pageDecor: check(page({ border: '1pt solid #333333', background: '#FFFFEE', watermark: 'DRAFT' }), () => { const d = loadPageDecor(); return !!d.border && d.background?.toUpperCase() === '#FFFFEE' && d.watermark?.text === 'DRAFT'; }),
  foldMarks: check(page({ fold_marks: true }), () => loadFoldMarks()),
  pageRtl: check(page({ rtl: true }), () => loadPageRtl()),
  indentLeft: same('paragraph.indent'), indentRight: same('paragraph.indentRight'),
  spaceBefore: same('paragraph.spaceBefore'), spaceAfter: same('paragraph.spaceAfter'),
  // Aligning frames moves each by its offsets, which the frame tool sets.
  alignObjects: same('image.wrapOffset'),
  ...Object.fromEntries(['left', 'center', 'right', 'top', 'middle', 'bottom', 'horizontal', 'vertical'].map((k) => [`alignObjects-${k}`, same('image.wrapOffset')])),
  groupObjects: todo('Group and Ungroup (frameGroup.ts); the dialect has no group token'),
  'groupObjects-group': todo('joins the selected frames into a group; the dialect has no group token'),
  'groupObjects-ungroup': todo('splits a group into its frames; the dialect has no group token'),
  toc: same('tableOfContents'), 'toc-toc': same('tableOfContents'), 'toc-figures': same('tableOfContents.index'), 'toc-tables': same('tableOfContents.index'),
  'toc-alphabetical': same('tableOfContents.index'), 'toc-bibliography': same('tableOfContents.index'),
  tocOptions: same('tableOfContents.title'), tocUpdate: na('indexes update with the document'), updateFields: na('fields update with the document'),
  headingNumbering: check(['set_style', { name: 'Heading 1', heading_numbers: '1.1' }], () => true, '<h1>Title</h1>'),
  footnote: same('noteRef'), endnote: same('noteRef.kind'), noteOptions: check(page({ footnote_numbers: 'a' }), () => noteSettings().footnote.numFormat === 'a'),
  mailMergeSource: na('the data source is the app\'s, outside the document'), mailMergeField: same('mergeField'),
  mailMergePreview: UI, mailMergeNext: UI, mailMergePrevious: UI, mailMergeToDocument: na('builds a new document from the data source; an app action'), mailMergeLabels: na('makes a new document; an app action'),
  citation: same('bibliographyEntry'), citationStyle: same('bibliographyEntry'), manageSources: same('bibliographyEntry'),
  importSources: na('reads reference-manager files into the app\'s source library, which is no part of the document'),
  caption: same('sequenceField'), indexEntry: same('indexEntry'),
  thesaurus: na('the model knows synonyms itself'), wordCount: na('the model reads the text and the page count'),
  accessibilityCheck: todo('the accessibility check (utils/accessibility.ts); no tool reads its findings yet, the model sees alt text, headings and tables itself'),
  autoCorrect: UI, newComment: same('mark:comment'), commentPlace: UI, prevComment: UI, nextComment: UI,
  commentsAll: UI, resolveAllComments: same('mark:comment.resolved'),
  deleteAllComments: check([['add_comment', { paragraph: 1, text: 'A' }], ['add_comment', { paragraph: 1, find: 'world', text: 'B' }], ['resolve_comment', { comment: 1, delete: true }]],
    (d) => hasMark('comment', (a) => a.text === 'B')(d) && !hasMark('comment', (a) => a.text === 'A')(d)), deleteResolvedComments: same('deleteAllComments'),
  changePlace: UI, prevChange: UI, nextChange: UI,
  trackChanges: na('recording is the user\'s; the assistant\'s own edits are tracked always'), markupDisplay: UI,
  protectChanges: same('protect'), restrictEditing: same('protect'),
  compareDocument: UI, mergeDocument: UI,
  accept: check(['review', { accept: true, author: 'Ada' }], (d) => d.textContent === 'Hello Ada world', '<p>Hello <span data-insertion="r1" data-rev-author="Ada">Ada </span>world</p>'), acceptAll: same('accept'), reject: same('accept'), rejectAll: same('accept'),
  reviewSettings: UI, checkSpelling: UI, spellLanguage: same('paragraph.lang'),
  'view-print': UI, 'view-web': UI, 'view-draft': UI, 'view-outline': UI, focusMode: UI, focusDim: UI,
  navigator: UI, ruler: UI, fieldShadings: UI, fieldCodes: UI, splitView: UI, pagesAcross: UI, zoomOut: UI, zoomIn: UI, zoomReset: UI,
  zoomPageWidth: UI, zoomWholePage: UI, shortcutsHelp: UI, customizeQuickAccess: UI, customizeFavorites: UI, backupSettings: UI, restoreSettings: UI, goToPage: UI,
  nextSpellingError: na('the model reads the text and fixes spelling itself'),
  tableStyle: same('table.tableStyle'), cellShading: same('tableCell.backgroundColor'), tableBorders: same('tableCell.borderTop'),
  headerRow: same('table.tableLook'), firstColumn: same('table.tableLook'), repeatHeaderRow: same('table.repeatHeader'),
  tableDelete: same('tableDelete-deleteRow'),
  'tableDelete-deleteRow': check(table('delete_row'), (d) => first(d, 'table')!.childCount === 1, TABLE),
  'tableDelete-deleteColumn': check(table('delete_column'), (d) => first(d, 'tableRow')!.childCount === 1, TABLE),
  'tableDelete-deleteTable': check(['table', { paragraph: 2, action: 'delete_table' }], (d) => !first(d, 'table'), `<p>x</p>${TABLE}`),
  tableSelect: UI, 'tableSelect-cell': UI, 'tableSelect-row': UI, 'tableSelect-column': UI, 'tableSelect-table': UI,
  tableMove: check(table('move', { value: 'down' }), (d) => first(d, 'tableCell')!.textContent === 'c', TABLE), 'tableMove-rowUp': same('tableMove'), 'tableMove-rowDown': same('tableMove'),
  'tableMove-columnLeft': same('tableMove'), 'tableMove-columnRight': same('tableMove'),
  insertAbove: same('tableRow'), insertBelow: same('tableRow'),
  insertLeft: check(table('column_left', { cells: ['x', 'y'] }), (d) => first(d, 'tableRow')!.childCount === 3, TABLE), insertRight: same('insertLeft'),
  splitTable: check(['table', { paragraph: 3, action: 'split_table' }], (d) => { let n = 0; d.descendants((x) => { if (x.type.name === 'table') n++; }); return n === 2; }, TABLE),
  drawTable: na('a pointer mode for drawing on the page; the assistant inserts and splits tables with its table tool'),
  tableEraser: na('a pointer mode; the assistant merges cells with its table tool'),
  textToTable: na('the assistant writes the table itself and deletes the paragraphs it came from'), tableToText: check(table('to_text'), (d) => !first(d, 'table'), TABLE),
  mergeCells: same('tableCell.colspan'), splitCells: check([table('merge_right'), table('split')], (d) => first(d, 'tableRow')!.childCount === 2, TABLE),
  ...Object.fromEntries(['Top', 'Middle', 'Bottom'].flatMap((v) => ['Left', 'Center', 'Right'].map((h) => [`cellAlign-${v}${h}`, same('tableCell.verticalAlign')]))),
  cellTextFlow: same('tableCell.textFlow'), 'cellTextFlow-textDirectionNone': same('tableCell.textFlow'),
  'cellTextFlow-textDirection': same('tableCell.textFlow'), 'cellTextFlow-textDirectionUp': same('tableCell.textFlow'),
  cellMargins: same('table.cellPadding'), sort: check(table('sort', { value: 'desc' }), (d) => first(d, 'tableCell')!.textContent === 'c', TABLE), tableFormula: same('tableCell.formula'),
  distributeColumns: same('tableCell.colwidth'), distributeRows: same('tableRow.rowHeight'), rowBreak: same('tableRow.cantSplit'),
  rowHeight: same('tableRow.rowHeight'), columnWidth: same('tableCell.colwidth'),
  tableProperties: na('a dialog; each of its fields is classified by its attribute'),
  'tableAlign-Left': same('table.align'), 'tableAlign-Center': same('table.align'), 'tableAlign-Right': same('table.align'),
  tableWidth: same('table.marginRight'), tableIndent: same('table.marginLeft'),
  autofitWindow: same('table.autofit'), autofitContent: same('table.autofit'), fixedColumnWidth: same('table.autofit'),
  numberRecognition: UI,
  wrapMenu: same('image.wrap'), 'wrap-inline': same('image.wrap'), 'wrap-left': same('image.wrap'), 'wrap-right': same('image.wrap'), 'wrap-topBottom': same('image.wrap'),
  'wrap-behind': same('image.inFront'), 'wrap-front': same('image.inFront'),
  'wrapGap-top': same('image.wrapDist'), 'wrapGap-bottom': same('image.wrapDist'), 'wrapGap-left': same('image.wrapDist'), 'wrapGap-right': same('image.wrapDist'),
  'order-forward': same('image.zIndex'), 'order-backward': same('image.zIndex'), 'order-front': same('image.zIndex'), 'order-back': same('image.zIndex'),
  'order-textFront': same('image.inFront'), 'order-textBehind': same('image.inFront'),
  positionMenu: same('image.anchorPage'), frameAnchor: same('image.anchorPage'), 'framePos-x': same('image.wrapOffset'), 'framePos-y': same('image.wrapOffsetY'), 'framePos-from': same('image.wrapFromPage'), frameAlign: same('textBox.wrapAlign'),
  'picture-rotateRight': same('image.rotation'), 'picture-rotateLeft': same('image.rotation'), 'picture-rotation': same('image.rotation'),
  'picture-brightness': same('image.brightness'), 'picture-contrast': same('image.contrast'), 'picture-transparency': same('image.opacity'),
  pictureCorrections: same('image.brightness'), pictureTransparency: same('image.opacity'),
  'picture-colorMode': same('image.colorMode'), 'picture-borderColor': same('image.border'), 'picture-borderWidth': same('image.border'),
  'picture-borderDash': same('image.border'), 'picture-shadow': same('image.shadow'),
  'picture-cropMode': same('image.crop'), cropMenu: same('image.crop'),
  'crop-top': same('image.crop'), 'crop-bottom': same('image.crop'), 'crop-left': same('image.crop'), 'crop-right': same('image.crop'),
  'picture-flipVertical': same('image.flipH'), 'picture-flipHorizontal': same('image.flipH'),
  altText: same('image.alt'), shapeAltText: same('textBox.alt'), 'shapeFlip-flipVertical': same('textBox.flipV'), 'shapeFlip-flipHorizontal': same('textBox.flipV'), shapeArrows: same('textBox.arrowHeads'), pictureFromUrl: na('a picture from the web; the assistant inserts only placeholders'), chart: same('image.chart'),
  'picture-scale': same('image.width'), 'picture-reset': same('image.crop'), 'picture-originalSize': same('image.width'),
  'picture-replace': na('another file from the user\'s disk; the assistant inserts only placeholders'), 'picture-save': UI, shape: same('textBox.shapeKind'), fillColor: same('textBox.fillColor'), borderColor: same('textBox.strokeColor'),
  borderWidth: same('textBox.strokeColor'), borderDash: same('textBox.strokeDash'), verticalText: same('textBox.textVertical'),
  shapeWidth: same('textBox.width'), shapeHeight: same('textBox.height'), shapeRotation: same('textBox.rotation'),
  verticalTextUp: check(box('writing-mode: sideways-lr'), attr('textBox', 'textVertical', 'up')),
  shapes: same('textBox.shapeKind'),
  wordArt: todo('WordArt (Insert ▸ WordArt): a box of large text with effects; the frame tool inserts the box and CSS text effects style its text, but no tool picks a gallery look'),
  textWarp: same('textBox.textWarp'),
  shapeGradient: same('textBox.fillGradient'), shapeTransparency: same('textBox.fillOpacity'), shapeShadow: same('textBox.shadow'),
  shapePadding: same('textBox.paddingCm'), shapeGrow: same('textBox.fixedHeight'),
  shapeTextDirection: same('textBox.textVertical'), shapeAlignText: same('textBox.textVAlign'),
  'textAlign-Top': same('textBox.textVAlign'), 'textAlign-Middle': same('textBox.textVAlign'), 'textAlign-Bottom': same('textBox.textVAlign'),
  hfPageCount: same('pageNumber'), hfChapter: check(['set_header_footer', { zone: 'header', html: '<p>{chapter}</p>' }], () => true),
  differentFirstPage: same('hfOptions'), differentOddEven: check(['set_header_footer', { zone: 'footer', pages: 'even', html: '<p>Even</p>' }], () => true),
  hfTabs: na('tabs in a header are typed as tabs'), closeHf: UI, hfLinkPrevious: todo('linking a later section\'s header or footer to the previous one\'s; set_header_footer writes each section\'s zone itself'), hfRemove: na('set_header_footer with empty html empties a zone; an empty zone leaves nothing to compare'),
  ...Object.fromEntries(RIBBON_COMMANDS.filter((c) => c.id.startsWith('pageSize-')).map((c) => [c.id, same('pageSize')])),
};

const schema = getSchema(extensions);
// Heading and ordered-list attributes shared with the paragraph and the bullet list, and
// header cells' with body cells', are one feature each.
const sharedAttr = (type: string, key: string) =>
  (type === 'heading' && key in schema.nodes.paragraph.spec.attrs!) || (type === 'orderedList' && key in schema.nodes.bulletList.spec.attrs!) || type === 'tableHeader';
const schemaKeys = [
  ...Object.entries(schema.nodes).flatMap(([n, t]) => [n, ...Object.keys(t.spec.attrs ?? {}).filter((k) => !sharedAttr(n, k)).map((k) => `${n}.${k}`)]),
  ...Object.entries(schema.marks).flatMap(([n, t]) => [`mark:${n}`, ...Object.keys(t.spec.attrs ?? {}).map((k) => `mark:${n}.${k}`)]),
];

const host: AiHost = {
  setZone: (zone, variant, doc, section = 1) => {
    if (section > 1) {
      const sets = loadExtraHfSections();
      while (sets.length < section - 1) sets.push({ ...EMPTY_HF_SET });
      sets[section - 2] = { ...sets[section - 2], [zone]: doc };
      return saveExtraHfSections(sets);
    }
    if (variant === 'first') saveDifferentFirstPage(true);
    if (variant === 'even') saveDifferentOddEven(true);
    saveHfDoc(zone, doc, variant);
  },
  setPage: ({ format, orientation, margins, start, numberFormat, lineNumbers, hyphenation, foldMarks, decor, properties, rtl, section, startsOn }) => {
    if (section) {
      const sets = loadExtraHfSections();
      while (sets.length < section - 1) sets.push({ ...EMPTY_HF_SET });
      if (section > 1) sets[section - 2] = { ...sets[section - 2], ...(margins ? { margins: { ...loadPageMargins(), ...margins } } : {}), ...(startsOn !== undefined ? { startsOn } : {}), ...(format ? { format } : {}), ...(orientation ? { orientation } : {}) };
      return saveExtraHfSections(sets);
    }
    if (rtl != null) savePageRtl(rtl);
    if (format) savePageFormat(format);
    if (orientation) saveOrientation(orientation);
    if (margins) savePageMargins({ ...loadPageMargins(), ...margins });
    if (start != null) savePageNumbering({ ...loadPageNumbering(), start });
    if (numberFormat) savePageNumbering({ ...loadPageNumbering(), format: numberFormat });
    if (lineNumbers != null) saveLineNumbering({ ...loadLineNumbering(), on: lineNumbers });
    if (hyphenation != null) saveHyphenation(hyphenation);
    if (foldMarks != null) saveFoldMarks(foldMarks);
    if (decor) savePageDecor({ ...loadPageDecor(), ...decor });
    if (properties) saveDocProperties({ ...loadDocProperties(), ...properties });
  },
  setLanguage: saveDocumentLanguage,
};

// A ribbon command named like a schema feature points to that feature.
function resolve(key: string, seen: string[] = []): Entry {
  const e = SCHEMA[key] ?? RIBBON[key];
  if (!e) throw new Error(`${seen.at(-1) ?? key} points to unknown "${key}"`);
  if (!('same' in e)) return e;
  if (seen.includes(key)) throw new Error(`cycle at ${key}`);
  return resolve(e.same, [...seen, key]);
}

function runCheck(c: Check): void {
  const el = document.createElement('div');
  document.body.appendChild(el);
  const editor = new Editor({ element: el, extensions, content: c.doc ?? '<p>Hello world</p>' });
  try {
    const before = serializeDoc(editor.state);
    for (const [name, args] of c.calls) {
      const ctx: TurnContext = { editor, blocks: blockTexts(editor.state.doc), mapping: new Mapping(), author: 'AI', host, confirm: () => true };
      editor.on('transaction', ({ transaction }) => ctx.mapping.appendMapping(transaction.mapping));
      expect(runTool(ctx, { id: name, name, args: JSON.stringify(args) }).result, `${name} ${JSON.stringify(args)}`).toMatch(/^ok/);
    }
    expect(c.ok(editor.state.doc)).toBe(true);
    // What the assistant can set, it must also be able to read.
    expect(serializeDoc(editor.state)).not.toBe(before);
  } finally {
    editor.destroy();
  }
}

beforeEach(() => { localStorage.clear(); setOutline(null); });
// The built-in sheet has no named list style to assign.
putListStyle({ name: 'Dashes', levels: [{ kind: 'bullet', bulletChar: '–' }] });
// A text box's view measures itself.
(globalThis as { ResizeObserver?: unknown }).ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };

describe('assistant coverage', () => {
  it('classifies every schema node, mark and attribute', () => {
    expect(schemaKeys.filter((k) => !(k in SCHEMA))).toEqual([]);
    expect(Object.keys(SCHEMA).filter((k) => !schemaKeys.includes(k))).toEqual([]);
  });

  it('classifies every ribbon command', () => {
    const ids = RIBBON_COMMANDS.map((c) => c.id);
    expect(ids.filter((k) => !(k in RIBBON))).toEqual([]);
    expect(Object.keys(RIBBON).filter((k) => !ids.includes(k))).toEqual([]);
  });

  for (const [group, table] of [['schema', SCHEMA], ['ribbon', RIBBON]] as const) {
    for (const [key, entry] of Object.entries(table)) {
      if ('na' in entry) continue;
      if ('browser' in entry) { it.skip(`${group} ${key}: ${entry.browser}`); continue; }
      if ('todo' in entry) { it.todo(`${group} ${key}: ${entry.todo}`); continue; }
      if ('same' in entry) { it(`${group} ${key} → ${entry.same}`, () => void resolve(entry.same, [key])); continue; }
      it(`${group} ${key}`, () => runCheck(entry));
    }
  }
});

// Every feature reached through CSS and HTML a model already knows, so the request stays
// small enough for a small local model: tool schemas and system prompt share one budget.
describe('assistant prompt size', () => {
  it('keeps the tools and the system prompt within budget', () => {
    const size = JSON.stringify(TOOLS).length + chatSystemPrompt('edit').length;
    expect(size).toBeLessThanOrEqual(15_500);
  });
});
