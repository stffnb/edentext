// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Ribbon glyphs on a 16-unit canvas, as bare path data so one <svg> wrapper can
// own stroke, colour and size. STROKED paints outlines, FILLED solid shapes.

export type IconName = keyof typeof STROKED | keyof typeof FILLED;

const CHECK = ['M3.5 8.5 6.5 11.5 12.5 5'];
const CROSS = ['M3.5 3.5 12.5 12.5M12.5 3.5 3.5 12.5'];

const DOC_OUTLINE = [
  'M9 1.75H4.5A1.25 1.25 0 0 0 3.25 3v10A1.25 1.25 0 0 0 4.5 14.25h7A1.25 1.25 0 0 0 12.75 13V5.5L9 1.75z',
  'M9 1.75V5.5h3.75',
];

export const STROKED = {
  chevronDown: ['M3.5 6 8 10.5 12.5 6'],
  chevronRight: ['M6 3.5 10.5 8 6 12.5'],
  chevronLeft: ['M10 3.5 5.5 8 10 12.5'],
  check: CHECK,
  // A tick and a cross of their own, so only these commands take a colour (TINTS).
  accept: CHECK,
  reject: CROSS,
  spellCheck: CHECK,
  doc: DOC_OUTLINE,
  newDoc: [...DOC_OUTLINE, 'M8 8v3.5M6.25 9.75h3.5'],
  folder: ['M1.75 12.5V4a1 1 0 0 1 1-1h3.2a1 1 0 0 1 .8.4l.7.95a1 1 0 0 0 .8.4h4.2a1 1 0 0 1 1 1v6.75a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z'],
  save: [
    'M2.75 2.5h7.65L13.5 5.6V12.75a.75.75 0 0 1-.75.75H3.25a.75.75 0 0 1-.75-.75V3.25a.75.75 0 0 1 .25-.75z',
    'M5 2.5v3h4.5v-3',
    'M4.75 8.75h6.5v4.75h-6.5z',
  ],
  print: [
    'M4.5 6V2.25h7V6',
    'M4.5 12H3.25A1.25 1.25 0 0 1 2 10.75V7.25A1.25 1.25 0 0 1 3.25 6h9.5A1.25 1.25 0 0 1 14 7.25v3.5A1.25 1.25 0 0 1 12.75 12H11.5',
    'M4.5 10h7v4h-7z',
  ],
  // A page under a magnifier.
  printPreview: ['M8 14.25H3.25V1.75h6.5l3 3V7', 'M9.75 1.75v3h3', 'M10.75 13.75a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z', 'M12.4 13.4l1.85 1.85'],
  export: ['M8 2v7', 'M5 6.25 8 9.25l3-3', 'M2.75 11.5v1.75h10.5V11.5'],
  undo: ['M2.5 6.5h6.75a3.75 3.75 0 0 1 0 7.5H5.5', 'M5.25 3.5 2.5 6.5l2.75 3'],
  redo: ['M13.5 6.5H6.75a3.75 3.75 0 0 0 0 7.5H10.5', 'M10.75 3.5 13.5 6.5l-2.75 3'],
  info: ['M8 14.5A6.5 6.5 0 1 0 8 1.5a6.5 6.5 0 0 0 0 13z', 'M8 7.25v4'],
  compare: ['M2.5 3h4.75v10H2.5z', 'M8.75 3h4.75v10H8.75z'],
  mergeDocument: ['M3.5 2.5V6c0 2 4.5 2 4.5 4v3.5', 'M12.5 2.5V6c0 2-4.5 2-4.5 4'],
  people: ['M6 7.25a2.25 2.25 0 1 0 0-4.5 2.25 2.25 0 0 0 0 4.5z', 'M2 13.5a4 4 0 0 1 8 0', 'M10.5 7a1.9 1.9 0 1 0 0-3.8', 'M11.5 9.6A3.6 3.6 0 0 1 14 13.5'],
  lock: ['M5.75 7.25V5a2.25 2.25 0 0 1 4.5 0v2.25', 'M3.75 7.25h8.5v6.25h-8.5z'],
  // The assistant: a round speech bubble, open where a star sits in its corner — round,
  // so it never reads as the comment's square one.
  sparkle: [
    'M13.98 9.02A6 6 0 0 1 5 13.7L2 14.25 2.8 11.5A6 6 0 0 1 5.95 2.86',
    'M10.5 2.25C10.92 4.49 11.76 5.33 14 5.75C11.76 6.17 10.92 7.01 10.5 9.25C10.08 7.01 9.24 6.17 7 5.75C9.24 5.33 10.08 4.49 10.5 2.25z',
  ],
  // The four themes, as the appearance button shows the current one. Auto is a disc split
  // on the diagonal like its swatch in Settings, its dark half in FILLED.
  themeLight: [
    'M8 10.8a2.8 2.8 0 1 0 0-5.6 2.8 2.8 0 0 0 0 5.6z',
    'M8 1v2M8 13v2M1 8h2M13 8h2M2.93 2.93l1.41 1.41M11.66 11.66l1.41 1.41M2.93 13.07l1.41-1.41M11.66 4.34l1.41-1.41',
  ],
  themeDark: ['M13.5 10A6 6 0 0 1 6 2.5a6 6 0 1 0 7.5 7.5z'],
  themeAuto: ['M8 13.75a5.75 5.75 0 1 0 0-11.5 5.75 5.75 0 0 0 0 11.5z'],

  cut: ['M4 2.5 11 12', 'M12 2.5 5 12', 'M3.6 13.9a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z', 'M12.4 13.9a1.6 1.6 0 1 0 0-3.2 1.6 1.6 0 0 0 0 3.2z'],
  copy: ['M5.5 5.5h7.25v8.25H5.5z', 'M10.5 5.5V2.25H3.25V10.5H5.5'],
  formatPainter: ['M3.25 5.75v1.5a1 1 0 0 0 1 1h2.5v4a1.25 1.25 0 0 0 2.5 0v-4h2.5a1 1 0 0 0 1-1v-1.5', 'M6.25 2.25v1.5M9 2.25v2', 'M3.25 2.25h9.5v3.5h-9.5z'],
  pencil: ['M10.75 2.75 13.25 5.25 5.5 13H3v-2.5z', 'M9.25 4.25l2.5 2.5'],
  trash: ['M2.5 4h11', 'M6 4V2.5h4V4', 'M3.75 4l.75 9.5h7l.75-9.5', 'M6.5 6.5v4.5M9.5 6.5v4.5'],
  attach: ['M13 7.75 8.1 12.65a3.25 3.25 0 0 1-4.6-4.6l5.3-5.3a2.17 2.17 0 0 1 3.07 3.07L6.6 11.08a1.08 1.08 0 0 1-1.53-1.53L9.75 4.88'],
  paste: ['M4.25 3.25H3v10.5h10V3.25h-1.25', 'M6 2h4v2.25H6z', 'M5.5 7.75h5M5.5 10.5h3.5'],
  // The clipboard with a T: its text alone.
  pasteText: ['M4.25 3.25H3v10.5h10V3.25h-1.25', 'M6 2h4v2.25H6z', 'M5.75 7.25h4.5M8 7.25v4.25'],

  clearFormat: ['M6 4.15h7.5', 'M9.75 4.15v7.35', 'M2 8.5 5 11.5M5 8.5 2 11.5'],
  changeCase: ['M2.1 11.5 4.8 4.5l2.7 7M3.05 9.4h3.5', 'M11.8 11.5a2.15 2.15 0 1 0 0-4.3 2.15 2.15 0 0 0 0 4.3z', 'M13.95 7.2v4.3'],

  bulletList: ['M6 4h8.5M6 8h8.5M6 12h8.5', 'M2.5 5.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z', 'M2.5 9.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z', 'M2.5 13.2a1.2 1.2 0 1 0 0-2.4 1.2 1.2 0 0 0 0 2.4z'],
  orderedList: ['M6 4h8.5M6 8h8.5M6 12h8.5', 'M1.6 2.6h.9v2.6M1.4 5.2h1.6', 'M1.3 7.1c.2-.4.6-.5 1-.4.5.1.7.6.4 1L1.4 9.4h1.7', 'M1.4 10.9h1.5l-.9 1.1c.6 0 1 .3 1 .8s-.4.8-1 .8c-.4 0-.8-.1-1-.4'],
  checklist: ['M7 4.5h7.5M7 11.5h7.5', 'M1.5 2.25h3.5v3.5H1.5z', 'M2.3 4.1l.8.8 1.4-1.7', 'M1.5 9.75h3.5v3.5H1.5z'],
  indentMore: ['M6.5 4h8M6.5 8h8M6.5 12h8', 'M1.5 5.5 4 8l-2.5 2.5'],
  indentLess: ['M6.5 4h8M6.5 8h8M6.5 12h8', 'M4 5.5 1.5 8 4 10.5'],

  alignLeft: ['M2 3.5h12M2 6.75h7.5M2 10h12M2 13.25h7.5'],
  alignCenter: ['M2 3.5h12M4.25 6.75h7.5M2 10h12M4.25 13.25h7.5'],
  alignRight: ['M2 3.5h12M6.5 6.75h7.5M2 10h12M6.5 13.25h7.5'],
  alignJustify: ['M2 3.5h12M2 6.75h12M2 10h12M2 13.25h12'],
  lineSpacing: ['M6.5 4h8M6.5 8h8M6.5 12h8', 'M3 4.5 3 11.5', 'M1.6 5.9 3 4.5l1.4 1.4', 'M1.6 10.1 3 11.5l1.4-1.4'],
  pilcrow: ['M9 2.5v11', 'M12 2.5v11', 'M9 2.5H6.75a2.75 2.75 0 0 0 0 5.5H9'],
  borders: ['M2.25 2.25h11.5v11.5H2.25z', 'M8 2.25v11.5M2.25 8h11.5'],
  // Controls that draw a face of their own on the band, for where they are only named (commandIcons.ts).
  insertTable: ['M2.25 3h11.5v10H2.25z', 'M2.25 6.3h11.5M2.25 9.65h11.5M6.1 3v10M9.9 3v10'],
  shapes: ['M2.25 6.75h6.5v6.5h-6.5z', 'M7.6 4.75a3 3 0 1 1 3.4 4'],
  dateTime: ['M2.5 3.5h11v10h-11z', 'M2.5 6.5h11M5.25 2v3M10.75 2v3'],
  clipboardHistory: ['M3 3.25h10v10.5H3z', 'M6 2h4v2.5H6z', 'M5.5 7.75h5M5.5 10.5h5'],
  highlighter: ['M6.5 12.5 3.5 9.5 9.5 3.5 12.5 6.5z', 'M8 5 11 8'],
  shading: ['M4 8.5 8.5 4l4 4-4.5 4.5a1.4 1.4 0 0 1-2 0L4 10.5a1.4 1.4 0 0 1 0-2z', 'M6.5 2 8.5 4', 'M2.5 13.5h11'],

  rowAbove: ['M1.5 9h13v5.5h-13z', 'M1.5 11.75h13', 'M8 1.5v5M5.5 4h5'],
  rowBelow: ['M1.5 1.5h13V7h-13z', 'M1.5 4.25h13', 'M8 9.5v5M5.5 12h5'],
  colLeft: ['M9 1.5h5.5v13H9z', 'M11.75 1.5v13', 'M1.5 8h5M4 5.5v5'],
  colRight: ['M1.5 1.5H7v13H1.5z', 'M4.25 1.5v13', 'M9.5 8h5M12 5.5v5'],
  deleteRow: ['M1.5 5.5h13v5h-13z', 'M4 3 12 13M12 3 4 13'],
  deleteCol: ['M5.5 1.5h5v13h-5z', 'M3 4 13 12M13 4 3 12'],
  moveRowUp: ['M1.5 9h13v5.5h-13z', 'M8 7V1.5M5.5 4 8 1.5 10.5 4'],
  moveRowDown: ['M1.5 1.5h13V7h-13z', 'M8 9v5.5M5.5 12 8 14.5 10.5 12'],
  moveColLeft: ['M9 1.5h5.5v13H9z', 'M7 8H1.5M4 5.5 1.5 8 4 10.5'],
  moveColRight: ['M1.5 1.5H7v13H1.5z', 'M9 8h5.5M12 5.5l2.5 2.5-2.5 2.5'],
  // The grid with the part a select takes drawn inside it.
  selectCell: ['M2 3h12v10H2z', 'M8 3v10M2 8h12', 'M3.25 4.25h3.5v2.5h-3.5z'],
  selectRow: ['M2 3h12v10H2z', 'M8 3v10M2 8h12', 'M3.25 4.25h9.5v2.5h-9.5z'],
  selectColumn: ['M2 3h12v10H2z', 'M8 3v10M2 8h12', 'M3.25 4.25h3.5v7.5h-3.5z'],
  selectTable: ['M2 3h12v10H2z', 'M8 3v10M2 8h12', 'M3.25 4.25h9.5v7.5h-9.5z'],
  deleteTable: ['M2 2.5h12v11H2z', 'M2 6h12M2 10h12M6 2.5v11M10 2.5v11', 'M3 3 13 13'],
  merge: ['M2 3h12v10H2z', 'M2 8h4M10 8h4', 'M6.5 6 8.5 8l-2 2M9.5 6 7.5 8l2 2'],
  split: ['M2 3h12v10H2z', 'M8 3v10', 'M5 6.5 3 8l2 1.5M11 6.5 13 8l-2 1.5'],
  splitTable: ['M2 1.5h12v5H2z', 'M2 9.5h12v5H2z', 'M2 4h12M2 12h12M8 1.5v5M8 9.5v5'],
  tableToText: ['M1.5 2.5h6v11h-6z', 'M1.5 6h6M1.5 9.5h6M4.5 2.5v11', 'M10 4h4.5M10 8h4.5M10 12h3'],
  textToTable: ['M1.5 4H6M1.5 8H6M1.5 12h3', 'M8.5 2.5h6v11h-6z', 'M8.5 6h6M8.5 9.5h6M11.5 2.5v11'],
  splitView: ['M2 2.25h12v5H2z', 'M2 8.75h12v5H2z'],
  pagesAcross: ['M2.25 2h5v12h-5z', 'M8.75 2h5v12h-5z'],
  // The views: a sheet with text, a window with text across it, a text column, a framed page.
  printLayout: ['M3.5 1.75h9v12.5h-9z', 'M5.25 4.5h5.5M5.25 6.75h5.5M5.25 9h5.5M5.25 11.25h3.5'],
  webLayout: ['M1.5 2.5h13v11h-13z', 'M1.5 5h13', 'M3 7.25h10M3 9.25h10M3 11.25h7'],
  draftView: ['M4 2.5h8M4 5h8M4 7.5h8', 'M2.5 9.75h1.5M5.25 9.75h1.5M8 9.75h1.5M10.75 9.75h1.5', 'M4 12h8M4 14h5'],
  outlineView: ['M2 3.5h1.5M5.5 3.5h8.5', 'M4 7h1.5M7.5 7h6.5', 'M4 10.5h1.5M7.5 10.5h6.5', 'M2 14h1.5M5.5 14h8.5'],
  focusMode: ['M1.75 5V1.75H5M11 1.75h3.25V5M14.25 11v3.25H11M5 14.25H1.75V11', 'M5.5 5.5h5v5h-5z'],
  focusDim: ['M3 3.5h10', 'M3 8h10', 'M3 12.5h10'],
  headerRow: ['M2 3h12v10H2z', 'M2 6.25h12', 'M3.4 4.6h9.2'],
  firstColumn: ['M2 3h12v10H2z', 'M5.5 3v10', 'M3.75 5v6'],
  // The first row again where the table runs on to the next page.
  repeatHeader: ['M2 1.5h12v4H2z', 'M3.4 3.5h9.2', 'M8 7v3.5M6.5 9 8 10.5 9.5 9', 'M2 11.5h12v3H2z'],
  alignTop: ['M2 3h12', 'M8 5.5v7M5.5 8 8 5.5 10.5 8'],
  alignMiddle: ['M2 8h12', 'M8 2.5v3M8 10.5v3'],
  alignBottom: ['M2 13h12', 'M8 3.5v7M5.5 8 8 10.5 10.5 8'],
  cellMargins: ['M2 2.5h12v11H2z', 'M4.5 5h7v6h-7z'],
  // A cell's content placed in its box, for the table layout's alignment grid.
  cellTopLeft: ['M1.5 1.5h13v13h-13z', 'M3.5 4.5h6'],
  cellTopCenter: ['M1.5 1.5h13v13h-13z', 'M5 4.5h6'],
  cellTopRight: ['M1.5 1.5h13v13h-13z', 'M6.5 4.5h6'],
  cellMiddleLeft: ['M1.5 1.5h13v13h-13z', 'M3.5 8h6'],
  cellMiddleCenter: ['M1.5 1.5h13v13h-13z', 'M5 8h6'],
  cellMiddleRight: ['M1.5 1.5h13v13h-13z', 'M6.5 8h6'],
  cellBottomLeft: ['M1.5 1.5h13v13h-13z', 'M3.5 11.5h6'],
  cellBottomCenter: ['M1.5 1.5h13v13h-13z', 'M5 11.5h6'],
  cellBottomRight: ['M1.5 1.5h13v13h-13z', 'M6.5 11.5h6'],
  textDirectionNone: ['M2.5 3.75h6M5.5 3.75v6.5', 'M2.5 12.5h10M11 10.9l1.6 1.6-1.6 1.6'],
  distributeCols: ['M2 3h12v10H2z', 'M6 3v10M10 3v10', 'M3.2 8h1.6M7.2 8h1.6M11.2 8h1.6'],
  distributeRows: ['M2 2h12v12H2z', 'M2 6h12M2 10h12', 'M8 3.2v1.6M8 7.2v1.6M8 11.2v1.6'],
  autofitWindow: ['M3 4h10v8H3z', 'M8 4v8', 'M1 8h1.5M13.5 8H15', 'M1 6v4M15 6v4'],
  autofitContent: ['M5 4h6v8H5z', 'M8 4v8', 'M1 8h3M3 6.5 4.5 8 3 9.5', 'M15 8h-3M13 6.5 11.5 8 13 9.5'],
  fixedColumnWidth: ['M3 4h10v8H3z', 'M6.5 4v8M9.5 4v8', 'M1 2.5v11M15 2.5v11'],
  // A table beside the lines of its settings.
  tableProperties: ['M1.5 2.5h9v11h-9z', 'M1.5 6h9M1.5 9.5h9M5.5 2.5v11', 'M12 5.5h2.5M12 8h2.5M12 10.5h2.5'],
  rowBreak: ['M2 2h12v4H2z', 'M2 10h12v4H2z', 'M1 8h2M5 8h2M9 8h2M13 8h2'],
  // The box sits on the text baseline, a line running to it from either side.
  wrapInline: ['M2 3h12', 'M6 5.5h4.5v5.5H6z', 'M2 11h3.5M11 11h3', 'M2 13.5h12'],
  wrapLeft: ['M2 3.5h6v9H2z', 'M9.5 4.5h4.5M9.5 7h4.5M9.5 9.5h4.5M9.5 12h4.5'],
  wrapRight: ['M8 3.5h6v9H8z', 'M2 4.5h4.5M2 7h4.5M2 9.5h4.5M2 12h4.5'],
  wrapTopBottom: ['M4 6.5h8v3H4z', 'M2 3h12M2 13h12'],
  // The text runs over the frame's outline; in front, the solid frame covers it (FILLED).
  wrapBehind: ['M5 4.5h6v7H5z', 'M2 5.5h12M2 8h12M2 10.5h12'],
  wrapFront: ['M2 5.5h12M2 8h12M2 10.5h12'],
  // Overlapping frames, the one the command moves filled: a step over or under one
  // neighbour, or over or under the pair of them.
  orderForward: ['M2 2h8v8H2z'],
  orderBackward: ['M6 6h8v8H6z'],
  orderFront: ['M1.5 1.5h6v6h-6z', 'M8.5 8.5h6v6h-6z'],
  orderBack: ['M1.5 1.5h6v6h-6z', 'M8.5 8.5h6v6h-6z'],
  // The ribbon's Bring Forward and Send Backward: the step's glyphs, the moved one tinted (TINTS).
  layerForward: ['M2 2h8v8H2z'],
  layerBackward: ['M6 6h8v8H6z'],
  // Two objects lined up on one left edge.
  alignObjects: ['M2 1.5v13', 'M4 3.5h9v3H4z', 'M4 9.5h6v3H4z'],
  // Two objects against the line they are brought to, or with equal gaps between two lines.
  objectsLeft: ['M2 1.5v13', 'M4 3.5h9v3H4z', 'M4 9.5h5v3H4z'],
  objectsCenter: ['M8 1.5v2M8 6.5v3M8 12.5v2', 'M3 3.5h10v3H3z', 'M5 9.5h6v3H5z'],
  objectsRight: ['M14 1.5v13', 'M3 3.5h9v3H3z', 'M7 9.5h5v3H7z'],
  objectsTop: ['M1.5 2h13', 'M3.5 4h3v9h-3z', 'M9.5 4h3v5h-3z'],
  objectsMiddle: ['M1.5 8h2M6.5 8h3M12.5 8h2', 'M3.5 3h3v10h-3z', 'M9.5 5h3v6h-3z'],
  objectsBottom: ['M1.5 14h13', 'M3.5 3h3v9h-3z', 'M9.5 7h3v5h-3z'],
  objectsAcross: ['M2 2v12M14 2v12', 'M6.25 4.5h3.5v7h-3.5z'],
  objectsDown: ['M2 2h12M2 14h12', 'M4.5 6.25h7v3.5h-7z'],
  // Two objects inside the corners of one frame.
  groupObjects: ['M3.5 3.5h5v4h-5z', 'M7.5 8.5h5v4h-5z', 'M1 3.5V1h2.5', 'M12.5 1H15v2.5', 'M15 12.5V15h-2.5', 'M3.5 15H1v-2.5'],
  rotateRight: ['M2.5 7.5h6v6h-6z', 'M7 2.5h2.5a4 4 0 0 1 4 4V9', 'M11.5 7.5 13.5 9.5 15.5 7.5'],
  rotateLeft: ['M7.5 7.5h6v6h-6z', 'M9 2.5H6.5a4 4 0 0 0-4 4V9', 'M.5 7.5 2.5 9.5 4.5 7.5'],
  flipVertical: ['M1.5 8h13', 'M4 6.5 8 2.5l4 4z', 'M4 9.5 8 13.5l4-4z'],
  flipHorizontal: ['M8 1.5v13', 'M6.5 4 2.5 8l4 4z', 'M9.5 4l4 4-4 4z'],
  crop: ['M4.5 1.5v10h10', 'M1.5 4.5h10v10'],
  shadow: ['M2.5 2.5h8.5v8.5H2.5z', 'M11 5h2.5v8.5H5V11'],
  gradient: ['M2.5 2.5h11v11h-11z', 'M5 2.5v11', 'M8 2.5v11', 'M11 2.5v11'],
  // A picture's adjustments: a sun half shaded (brightness, contrast), a palette, a checkerboard.
  pictureCorrections: ['M8 5a3 3 0 1 0 0 6 3 3 0 0 0 0-6z', 'M8 5a3 3 0 0 1 0 6z',
    'M8 1v1.75M8 13.25V15M1 8h1.75M13.25 8H15M3.05 3.05l1.24 1.24M11.71 11.71l1.24 1.24M3.05 12.95l1.24-1.24M11.71 4.29l1.24-1.24'],
  // A picture between the corner marks of its own size.
  originalSize: ['M5.25 5.25h5.5v5.5h-5.5z', 'M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5'],
  pictureColor: ['M8 1.75a6.25 6.25 0 0 0 0 12.5c1.1 0 1.6-.7 1.6-1.4 0-.9-.9-1.3-.9-2.1 0-.8.7-1.3 1.5-1.3h1.8a2.25 2.25 0 0 0 2.25-2.25C14.25 4.2 11.45 1.75 8 1.75z',
    'M4.9 8.7a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8z', 'M6.7 5.5a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8z', 'M10.2 5.3a.9.9 0 1 0 0-1.8.9.9 0 0 0 0 1.8z'],
  pictureTransparency: ['M2.5 2.5h11v11h-11z'],
  // A capital T beside an arrow running down: the text sets vertically.
  textDirection: ['M3 3.75h6M6 3.75v8.5', 'M12.5 4v7.5M10.9 10l1.6 1.6 1.6-1.6'],
  textDirectionUp: ['M3 3.75h6M6 3.75v8.5', 'M12.5 11.5V4M10.9 5.6l1.6-1.6 1.6 1.6'],
  // Transform: a capital A standing on an arched baseline.
  textWarp: ['M1.5 14Q8 7.5 14.5 14', 'M5.25 10.5 8 2.5l2.75 8M6.2 7.75h3.6'],
  toc: ['M2 3h6M2 6.5h5M2 10h6M2 13.5h4', 'M11 3h3M10 6.5h4M11 10h3M10 13.5h4'],
  tocLevels: ['M2.5 3.5h11M4.5 7h9M6.5 10.5h7M8.5 14h5'],
  headingNumbering: ['M2 3.5h1.5M3.5 7.5h2.5M5 11.5h3.5', 'M5.5 3.5h8M8 7.5h5.5M10.5 11.5h3'],
  // A turning arrow whose head sits on the end of its arc.
  update: ['M14 8a6 6 0 1 1-6-6c1.68 0 3.29.67 4.49 1.83L14 5.33', 'M14 2v3.33h-3.33'],
  // A field's braces round the same turning arrow, small.
  updateFields: [
    'M5 2.5c-1.2 0-1.5.6-1.5 1.5v2c0 .8-.4 1.5-1.5 2 1.1.5 1.5 1.2 1.5 2v2c0 .9.3 1.5 1.5 1.5',
    'M11 2.5c1.2 0 1.5.6 1.5 1.5v2c0 .8.4 1.5 1.5 2-1.1.5-1.5 1.2-1.5 2v2c0 .9-.3 1.5-1.5 1.5',
    'M10 8.5a2 2 0 1 1-.6-1.4L10 7.6', 'M10 6v1.6H8.4',
  ],
  caption: ['M2 2.5h12v7.5H2z', 'M2 13h7'],
  // A citation as it is set: a short reference between square brackets.
  citation: ['M6 3.5H4v9h2', 'M10 3.5h2v9h-2', 'M6.5 8h3'],
  // A card of a source with a second one behind it: the document's source list.
  sources: ['M3 3.5h7.5v9.5H3z', 'M5 6.5h3.5M5 9h3.5', 'M12.5 5.5v9H5'],
  // Lines shortening under a downward arrow, and a sigma for the formula.
  sortRows: ['M2 3.5h8M2 8h5.5M2 12.5h3', 'M12.5 4v9M10.4 10.9 12.5 13l2.1-2.1'],
  formula: ['M12 3H5l3.7 5.2L5 13h7'],
  watermark: ['M2.5 2h11v12h-11z', 'M4.5 11.5 11.5 4.5'],
  trackChanges: ['M2 4h12M2 8h7', 'M9.5 13.5 14 9l-1.6-1.6L7.9 12z', 'M7.9 12 7.4 14.1l2.1-.6'],
  close: CROSS,
  lineNumbers: ['M6 3h8.5M6 6.5h8.5M6 10h8.5M6 13.5h8.5', 'M2 2.2h1.1v3.3M1.6 5.5h1.9', 'M1.5 9.6c.2-.4.6-.5 1-.4.5.1.6.6.3 1L1.6 11.6h1.9'],
  foldMarks: ['M4.5 2h9v12h-9z', 'M1.5 5h2M1.5 8.2h2.8M1.5 11.4h2'],
  wordCount: ['M2.5 2.5h11v11h-11z', 'M5 6h6M5 9h4'],
  // A figure in a ring, the accessibility check's glyph in both word processors.
  accessibility: ['M8 14.5A6.5 6.5 0 1 0 8 1.5a6.5 6.5 0 0 0 0 13z', 'M8 5.1a.85.85 0 1 0 0-1.7.85.85 0 0 0 0 1.7z', 'M4.75 6.4 8 7.1l3.25-.7', 'M8 7.1v2.4l-1.9 3M8 9.5l1.9 3'],
  // An open book, the glyph both word processors give the thesaurus.
  thesaurus: ['M8 4.5C6.5 3.4 4.4 3.1 2.2 3.3v9c2.2-.2 4.3.1 5.8 1.2 1.5-1.1 3.6-1.4 5.8-1.2v-9c-2.2-.2-4.3.1-5.8 1.2z', 'M8 4.5v9'],
  // A speech bubble with its tail, the shape both word processors use for a comment.
  comment: ['M2 3.25h12v7.5H7.5L4.5 13.5v-2.75H2z', 'M4.75 6h6.5M4.75 8.25h4'],
  // The comment's bubble with a plus half over its lower corner, for a new one.
  newComment: ['M1.5 2.25h11v7H7L4.5 11.75v-2.5h-3z', 'M3.75 4.75h6.5M3.75 6.75h3.5', 'M11 10.5v5M8.5 13h5'],
  // The comment's bubble with a second one stacked behind it: every comment at once.
  comments: ['M4.5 4.75V1.75h10v6.5h-2.25', 'M1.5 4.75h10.75v6.5H6.75L4 13.75v-2.5H1.5z', 'M3.75 7.25h6.25M3.75 9h3.75'],
  // Two speech bubbles, one behind the other: a conversation, not a note on the text.
  chat: ['M1.75 2.25h8.5v5.5H5.5L3.25 9.75v-2H1.75z', 'M12.25 5.75h2v5.5h-1.5v2l-2.25-2H7v-1.5'],
  // A word broken at a hyphen: two stubs with the dash between them.
  pageRtl: ['M14 4H6M14 8H9M14 12H6', 'M6.5 8H2M3.6 6.4 2 8l1.6 1.6'],
  // A pilcrow at the side the paragraph starts from, the arrow the way it runs.
  paraLtr: ['M5.5 2.5v7M8 2.5v7M9 2.5H4.75a2 2 0 0 0 0 4h.75', 'M2.5 13h11M11.9 11.4l1.6 1.6-1.6 1.6'],
  paraRtl: ['M10.5 2.5v7M8 2.5v7M7 2.5h4.25a2 2 0 0 1 0 4h-.75', 'M13.5 13h-11M4.1 11.4 2.5 13l1.6 1.6'],
  hyphenation: ['M2 8h3M11 8h3', 'M6.5 8h3', 'M2 4.5h12M2 11.5h6'],
  // An A with a tick beside it: the letter AutoCorrect fixes, corrected.
  autoCorrect: ['M1.5 12 5 3.5 8.5 12', 'M2.9 9.2h4.2', 'M10 8.5l2 2 3.5-4.5'],
  ruler: ['M1.5 5.5h13v5h-13z', 'M4 5.5v2.2M6.5 5.5v3M9 5.5v2.2M11.5 5.5v3'],
  zoomIn: ['M7.25 12.5a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5z', 'M11.2 11.2 14 14', 'M5.25 7.25h4M7.25 5.25v4'],
  zoomOut: ['M7.25 12.5a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5z', 'M11.2 11.2 14 14', 'M5.25 7.25h4'],
  zoomReset: ['M7.25 12.5a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5z', 'M11.2 11.2 14 14'],
  // Zoom to fit: the page's width across the window, the whole page inside it.
  zoomPageWidth: [...DOC_OUTLINE, 'M5 9.5h6M6.5 8 5 9.5 6.5 11M9.5 8 11 9.5 9.5 11'],
  zoomWholePage: ['M1.75 2.75h12.5v10.5H1.75z', 'M8.5 4.5H5.75v7h4.5V6.25L8.5 4.5z', 'M8.5 4.5v1.75h1.75'],
  find: ['M7.25 12.5a5.25 5.25 0 1 0 0-10.5 5.25 5.25 0 0 0 0 10.5z', 'M11.2 11.2 14 14'],
  replace: ['M2 4.5h6.5M2 4.5 4 2.5M2 4.5l2 2', 'M14 11.5H7.5M14 11.5l-2-2M14 11.5l-2 2'],
  mic: ['M8 1.75a2.25 2.25 0 0 0-2.25 2.25v3.75a2.25 2.25 0 0 0 4.5 0V4A2.25 2.25 0 0 0 8 1.75z', 'M3.75 7.5a4.25 4.25 0 0 0 8.5 0', 'M8 11.75v2.5', 'M5.75 14.25h4.5'],
  // A ship's anchor: ring, shank, stock and the curved arms; a frame's position and anchor.
  anchor: ['M8 2a1.25 1.25 0 1 0 0 2.5A1.25 1.25 0 0 0 8 2z', 'M8 4.5v9.5M5.5 7h5', 'M2.5 9.5q.5 4.5 5.5 4.5t5.5-4.5'],
  margins: ['M1.75 1.75h12.5v12.5H1.75z', 'M4.5 1.75v12.5M11.5 1.75v12.5', 'M1.75 4.5h12.5M1.75 11.5h12.5'],
  // One page turned: the same 6.5 × 9.2 sheet upright behind and on its side in
  // front, overlapping so both stay full size. The upright one is traced only where
  // the other does not cover it. Ratio A4's 0.707.
  orientation: ['M8.5 7.5V2H2v9.2h2.8', 'M4.8 7.5h9.2v6.5H4.8z'],
  portrait: ['M4 2h8v12H4z'],
  landscape: ['M2 4h12v8H2z'],
  // A page with its width and height measured off.
  pageSize: [
    'M1.75 1.5h7.6v9.8H1.75z',
    'M1.75 13.7h7.6', 'M2.65 12.8 1.75 13.7l.9.9', 'M8.45 12.8 9.35 13.7l-.9.9',
    'M13.35 1.5v9.8', 'M12.45 2.4 13.35 1.5l.9.9', 'M12.45 10.4 13.35 11.3l.9-.9',
  ],
  // Text running in two columns, the same picture the Columns menu previews.
  columnsOne: ['M2 2h12v12H2z', 'M4.5 5h7M4.5 8h7M4.5 11h7'],
  columnsThree: ['M2 2h12v12H2z', 'M3.9 5h1.8M3.9 8h1.8M3.9 11h1.8', 'M7.1 5h1.8M7.1 8h1.8M7.1 11h1.8', 'M10.3 5h1.8M10.3 8h1.8M10.3 11h1.8'],
  columns: [
    'M2 2h12v12H2z',
    'M4 5h3.2M4 8h3.2M4 11h3.2',
    'M8.8 5H12M8.8 8H12M8.8 11H12',
  ],
  // The frame drawn last, over the landscape's ends.
  image: ['M2 10.5 5.75 7l3 2.75L11 7.5l3 3', 'M10.6 6.4a1.1 1.1 0 1 0 0-2.2 1.1 1.1 0 0 0 0 2.2z', 'M2 3.25h12v9.5H2z'],
  textBox: ['M1.75 4h12.5v8H1.75z', 'M5 6.5h6M5 9h4'],
  // Three columns standing on an axis.
  // The baseline drawn last, unbroken over the bars' feet.
  chart: ['M3.75 14V8.5h2.5V14', 'M6.75 14V3.5h2.5V14', 'M9.75 14V6.5h2.5V14', 'M2 14h12'],
  link: ['M6.6 9.4 9.4 6.6', 'M7.4 4.4 9 2.8a2.7 2.7 0 0 1 3.8 3.8l-1.6 1.6', 'M8.6 11.6 7 13.2a2.7 2.7 0 0 1-3.8-3.8l1.6-1.6'],
  bookmark: ['M4 2.25h8v11.5L8 10.5l-4 3.25z'],
  crossRef: ['M2.5 3.5h6M2.5 6.5h4M2.5 9.5h5', 'M8.5 12.5h5M11 10l2.5 2.5L11 15'],
  // A cogwheel: six square teeth on one outline, and the hub.
  settings: [
    'M6.43 3.68L6.59 1.91A6.25 6.25 0 0 1 9.41 1.91L9.57 3.68A4.6 4.6 0 0 1 10.96 4.48L12.57 3.74A6.25 6.25 0 0 1 13.98 6.17L12.53 7.20A4.6 4.6 0 0 1 12.53 8.80L13.98 9.83A6.25 6.25 0 0 1 12.57 12.26L10.96 11.52A4.6 4.6 0 0 1 9.57 12.32L9.41 14.09A6.25 6.25 0 0 1 6.59 14.09L6.43 12.32A4.6 4.6 0 0 1 5.04 11.52L3.43 12.26A6.25 6.25 0 0 1 2.02 9.83L3.47 8.80A4.6 4.6 0 0 1 3.47 7.20L2.02 6.17A6.25 6.25 0 0 1 3.43 3.74L5.04 4.48A4.6 4.6 0 0 1 6.43 3.68z',
    'M8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  ],
  // A keyboard: the case, two rows of keys and the space bar.
  keyboard: ['M2.75 3.5h10.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1z', 'M4 6h.01M6 6h.01M8 6h.01M10 6h.01M12 6h.01M4 8h.01M6 8h.01M8 8h.01M10 8h.01M12 8h.01', 'M5.5 10.25h5'],
  // A page with its text and, under the short separator rule, the note at its foot.
  footnote: ['M3 1.75h10v12.5H3z', 'M5.2 4.7h5.6M5.2 7h5.6', 'M5.2 10.5h3', 'M5.2 12.4h5.6'],
  // The notes at the end instead: a stack whose last page carries the list. The page
  // behind is traced only where the front one does not cover it.
  endnote: ['M10.5 4.25V1.75H2V12h3.5', 'M5.5 4.25h8v10h-8z', 'M7.3 7h4.4M7.3 9.2h4.4M7.3 11.4h2.6'],
  // The whole page with one zone filled in, so which end it is reads at a glance.
  header: ['M3.5 1.75h9v12.5h-9z', 'M5.4 7.8h5.2M5.4 9.9h5.2M5.4 12h3.1'],
  footer: ['M3.5 1.75h9v12.5h-9z', 'M5.4 4h5.2M5.4 6.1h5.2M5.4 8.2h3.1'],
  pageNumber: ['M3.25 1.75h9.5v12.5h-9.5z', 'M6.9 6.4 8 5.3v5.2', 'M6.75 10.5h2.5'],
  // A stack of sheets — how many there are, next to the single numbered page above.
  pageCount: ['M2.25 4.5h8v9.75h-8z', 'M4.75 4.5V1.75h9v9.75h-3.5'],
  pageBreak: ['M2 2.5h12M2 13.5h12', 'M8 5.5v5.2', 'M6.2 8.9 8 10.7l1.8-1.8'],
  blankPage: ['M3.5 1.5h6l3 3v10h-9z', 'M9.5 1.5v3h3'],
  // A page with a band across its top and a title line under it.
  coverPage: ['M3.5 1.5h9v13h-9z', 'M3.5 5.5h9', 'M5.5 8.5h5', 'M6.5 12h3'],
  // Text above and below a full-width rule.
  horizontalLine: ['M3 3.5h10M3 5.8h7', 'M1.5 8.5h13', 'M3 11.2h10M3 13.5h7'],
  // Three rows, a rule under each.
  linesBetween: ['M3 2.5h7M3 7h7M3 11.5h7', 'M1.5 4.75h13M1.5 9.25h13M1.5 13.75h13'],
  // A big glyph with its small reading over it: what the annotation prints.
  ruby: ['M4.5 13.2V6.6M4.5 6.6h4.2M8.7 6.6v6.6', 'M11 4.6h3.2M12.6 4.6v-2.4'],
  // A ticked box beside a field's line: the controls a form is filled in with.
  dropCap: ['M2 9.5 4.5 2.5 7 9.5M2.9 7h3.2', 'M9 3h5', 'M9 6.2h5', 'M9 9.4h5', 'M2 12.6h12'],
  formControl: ['M2 4.5h5v5H2z', 'M3.2 7 4.3 8.1 6 5.6', 'M9 7h5', 'M2 12.5h12'],
  // A page with one saved block picked out of its text: the stored entry.
  quickParts: ['M3 1.75h10v12.5H3z', 'M5.2 4.4h5.6v3H5.2z', 'M5.2 9.9h5.6M5.2 12h3.4'],
  // The same page with a plus at its open corner: a new entry from the selection.
  quickPartsAdd: ['M13 7.5V1.75H3v12.5h4.75', 'M5.2 4.4h5.6v3H5.2z', 'M5.2 9.9h2.6', 'M12 9.75v4.5M9.75 12h4.5'],
  // A folder with lines of text: an AutoText category.
  autoTextCategory: ['M1.75 3.25h4.5l1.5 1.75h6.5v8.25H1.75z', 'M4.25 7.75h7.5M4.25 10.25h5'],
  // A docked pane with a tree of entries: AutoText and templates.
  textLibrary: ['M1.75 2.5h12.5v11H1.75z', 'M8.25 2.5v11', 'M3.5 5h1.25M4.75 7.5h2M4.75 10h2M3.5 5v5h1.25M3.5 7.5h1.25'],
  // A shaded slot in a line of text, braces round it: a field the document fills in.
  dataSource: ['M3 4c0-1.1 2.2-2 5-2s5 .9 5 2-2.2 2-5 2-5-.9-5-2z', 'M3 4v8c0 1.1 2.2 2 5 2s5-.9 5-2V4', 'M3 8c0 1.1 2.2 2 5 2s5-.9 5-2'],
  mergeField: ['M2 4.5h12v8H2z', 'M2 4.5 8 9l6-4.5'],
  previewRecord: ['M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z', 'M8 6.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5z'],
  recordFirst: ['M4 3.5v9', 'M11.5 3.5 7 8l4.5 4.5'],
  recordLast: ['M12 3.5v9', 'M4.5 3.5 9 8l-4.5 4.5'],
  finishMerge: [...DOC_OUTLINE, 'M5.5 9.5h5M8.5 7.5l2 2-2 2'],
  labels: ['M2.5 2h11v12h-11z', 'M8 2v12M2.5 6h11M2.5 10h11'],
  docInfoField: ['M1.5 8h2.5M12 8h2.5', 'M6 4.5c-1 0-1.2.6-1.2 1.5v.9c0 .7-.4 1.1-1 1.1.6 0 1 .4 1 1.1v.9c0 .9.2 1.5 1.2 1.5', 'M10 4.5c1 0 1.2.6 1.2 1.5v.9c0 .7.4 1.1 1 1.1-.6 0-1 .4-1 1.1v.9c0 .9-.2 1.5-1.2 1.5', 'M7 8h2'],
} as const;

export const FILLED = {
  themeAllBlack: ['M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z'],
  themeAuto: ['M12.07 3.93a5.75 5.75 0 0 1-8.14 8.14z'],
  infoDot: ['M8 4.4a.8.8 0 1 0 0 1.6.8.8 0 0 0 0-1.6z'],
  more: ['M3 6.75a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5z', 'M8 6.75a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5z', 'M13 6.75a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5z'],
  header: ['M5.4 3.8h5.2v1.7H5.4z'],
  footer: ['M5.4 10.5h5.2v1.7H5.4z'],
  // The cover's title band, inside the sheet's outline (STROKED).
  coverPage: ['M4.05 2.05h7.9v3.45h-7.9z'],
  wrapFront: ['M5 4.5h6v7H5z'],
  orderForward: ['M6 6h8v8H6z'],
  // A part behind an outline stops at the outline's outer edge, so the line keeps its width.
  orderBackward: ['M2 2h8v3.45H5.45V10H2z'],
  orderFront: ['M4.5 4.5h7v7h-7z'],
  orderBack: ['M8.05 4.5h3.45v3.45H8.05z', 'M4.5 8.05h3.45v3.45H4.5z'],
  layerForward: ['M6 6h8v8H6z'],
  layerBackward: ['M2 2h8v3.45H5.45V10H2z'],
  pictureTransparency: ['M2.5 2.5h2.75v2.75h-2.75zM8 2.5h2.75v2.75h-2.75zM5.25 5.25h2.75v2.75h-2.75zM10.75 5.25h2.75v2.75h-2.75zM2.5 8h2.75v2.75h-2.75zM8 8h2.75v2.75h-2.75zM5.25 10.75h2.75v2.75h-2.75zM10.75 10.75h2.75v2.75h-2.75z'],
} as const;

// The accent colours, one per kind of object, so a picture or a tick looks the same in every
// glyph and both chromes. Each is a `--w-icon-<colour>` token in global.css. As in Office, blue
// is the one common accent; green only adds or accepts, red only deletes or rejects, and orange
// marks the object being arranged, a page's header or footer band and the protection lock.
export type TintColor = 'orange' | 'blue' | 'green' | 'red';
export const TINT_OF = {
  arrange: 'orange', page: 'orange', protect: 'orange', clipboard: 'orange',
  shape: 'blue', picture: 'blue', table: 'blue', chart: 'blue', link: 'blue', reference: 'blue',
  field: 'blue', review: 'blue', flow: 'blue', tool: 'blue',
  add: 'green', accept: 'green', proofing: 'green',
  remove: 'red', reject: 'red',
} as const satisfies Record<string, TintColor>;
export type TintKind = keyof typeof TINT_OF;

// The one part of a glyph that takes its kind's colour, by path index: `stroke` colours an
// outline, `fill` a FILLED path, `wash` lays a pale fill under an outline that stays as it is.
// Forced colours, a disabled button and a pressed island button keep currentColor (global.css).
export interface Tint { of: TintKind; stroke?: readonly number[]; fill?: readonly number[]; wash?: readonly number[]; also?: Omit<Tint, 'also'> }
// `also` colours a few more parts in a second kind's colour, for a glyph that shows several.
export const TINTS: Partial<Record<IconName, Tint>> = {
  layerForward: { of: 'arrange', fill: [0] },
  layerBackward: { of: 'arrange', fill: [0] },
  orderForward: { of: 'arrange', fill: [0] },
  orderBackward: { of: 'arrange', fill: [0] },
  orderFront: { of: 'arrange', fill: [0] },
  orderBack: { of: 'arrange', fill: [0, 1] },
  wrapInline: { of: 'arrange', stroke: [1] },
  wrapLeft: { of: 'arrange', stroke: [0] },
  wrapRight: { of: 'arrange', stroke: [0] },
  wrapTopBottom: { of: 'arrange', stroke: [0] },
  wrapBehind: { of: 'arrange', stroke: [0] },
  wrapFront: { of: 'arrange', fill: [0] },
  textBox: { of: 'shape', stroke: [0] },
  textWarp: { of: 'shape', stroke: [0] },
  image: { of: 'picture', stroke: [0] },
  pictureCorrections: { of: 'picture', stroke: [0], wash: [1] },
  pictureColor: { of: 'picture', stroke: [1, 3], wash: [1, 3], also: { of: 'arrange', stroke: [2], wash: [2] } },
  pictureTransparency: { of: 'picture', wash: [0] },
  chart: { of: 'chart', stroke: [0, 1, 2] },
  headerRow: { of: 'table', stroke: [2] },
  firstColumn: { of: 'table', stroke: [2] },
  repeatHeader: { of: 'table', wash: [0] },
  tableProperties: { of: 'table', wash: [0] },
  rowAbove: { of: 'add', stroke: [2] },
  rowBelow: { of: 'add', stroke: [2] },
  colLeft: { of: 'add', stroke: [2] },
  colRight: { of: 'add', stroke: [2] },
  deleteRow: { of: 'remove', stroke: [1] },
  deleteCol: { of: 'remove', stroke: [1] },
  deleteTable: { of: 'remove', stroke: [2] },
  trash: { of: 'remove', stroke: [0, 1, 2, 3] },
  link: { of: 'link', stroke: [0, 1, 2] },
  bookmark: { of: 'reference', wash: [0] },
  crossRef: { of: 'reference', stroke: [1] },
  footnote: { of: 'reference', stroke: [3] },
  endnote: { of: 'reference', stroke: [2] },
  citation: { of: 'reference', stroke: [2] },
  docInfoField: { of: 'field', stroke: [1, 2] },
  updateFields: { of: 'field', stroke: [0, 1] },
  pageNumber: { of: 'field', stroke: [1, 2] },
  accept: { of: 'accept', stroke: [0] },
  spellCheck: { of: 'proofing', stroke: [0] },
  autoCorrect: { of: 'proofing', stroke: [2] },
  reject: { of: 'reject', stroke: [0] },
  trackChanges: { of: 'review', stroke: [1, 2] },
  compare: { of: 'review', stroke: [1] },
  accessibility: { of: 'review', stroke: [1, 2, 3] },
  lock: { of: 'protect', stroke: [1] },
  paste: { of: 'clipboard', stroke: [0] },
  formatPainter: { of: 'clipboard', stroke: [1, 2] },
  cut: { of: 'tool', stroke: [2, 3] },
  newDoc: { of: 'add', stroke: [2] },
  newComment: { of: 'add', stroke: [2] },
  comments: { of: 'review', stroke: [0] },
  header: { of: 'page', fill: [0] },
  footer: { of: 'page', fill: [0] },
  pageBreak: { of: 'flow', stroke: [1, 2] },
  coverPage: { of: 'flow', fill: [0] },
};

/** The class list a tinted part takes (`tint-s`/`-f`/`-w` and its colour), or none. */
export function tintClass(tint: Tint | undefined, part: 'stroke' | 'fill' | 'wash', i: number): string | undefined {
  const t = tint?.also?.[part]?.includes(i) ? tint.also : tint;
  return t?.[part]?.includes(i) ? `tint-${part[0]} tint-${TINT_OF[t.of]}` : undefined;
}

// Constant painted stroke rather than proportional scaling: a 1-unit stroke would
// paint 1.75px at 28px and a hairline at 14px. Units = painted px × 16 / rendered px.
export function pinnedStroke(size: number): number {
  const painted = size >= 20 ? 1.5 : size >= 13 ? 1.25 : 1.1;
  return (painted * 16) / size;
}

// Glyphs that show reading direction or sequence (back/forward, undo/redo, indent, lists,
// lines of text) and so mirror in a right-to-left interface. One that names a physical
// side of the page or an object (alignment, borders, wrap, a table's columns) stays.
export const MIRRORED: ReadonlySet<IconName> = new Set<IconName>([
  'chevronRight', 'chevronLeft', 'undo', 'redo', 'bulletList', 'orderedList', 'checklist', 'indentMore', 'indentLess',
  'lineSpacing', 'toc', 'tocLevels', 'headingNumbering', 'crossRef', 'trackChanges', 'wordCount',
  'hyphenation', 'quickParts', 'textLibrary', 'autoTextCategory', 'caption', 'footnote', 'endnote', 'header', 'footer', 'recordFirst', 'recordLast',
]);

// Paths of a mirrored glyph that keep their own handedness, as digits must.
export const UPRIGHT: Partial<Record<IconName, readonly number[]>> = { orderedList: [1, 2, 3] };
