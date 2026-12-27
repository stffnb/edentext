// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The style names the word processors ship themselves or mint on their own. A file defines
// many of them unasked, so one nothing uses is no loss; any other name is somebody's own.
// Both formats store these names in English, whatever language the program runs in.

const N = '( [1-9]\\d?)?';
const re = (names: string) => new RegExp(`^(?:${names})$`, 'i');

const WORD_PARAGRAPH = re([
  'normal', `heading${N}`, `toc${N}`, 'toc heading', `index${N}`, 'index heading', 'table of (figures|authorities)', 'toa heading',
  'title', 'subtitle', 'caption', 'header', 'footer', '(footnote|endnote|annotation|balloon|block|plain|macro) text', 'annotation subject',
  `body text( first)?( indent)?${N}`, 'normal (indent|\\(web\\))', `list( (bullet|number|continue))?${N}`, 'list paragraph',
  '(intense )?quote', 'no spacing', 'document map', 'closing', '(e-mail )?signature', 'salutation', 'date', 'note heading', 'message header',
  'macro', 'envelope (address|return)', 'html (address|preformatted|top of form|bottom of form)', 'z-(top|bottom) of form', 'bibliography', 'revision',
  'strong', // the DOCX package always writes this one
].join('|'));
const WORD_CHARACTER = re([
  'default paragraph font', '(followed ?)?hyperlink', '((subtle|intense) )?(emphasis|reference)', 'strong', 'book title',
  '(annotation|footnote|endnote) reference', '(line|page) number', 'html (acronym|cite|code|definition|keyboard|sample|typewriter|variable)',
  'placeholder text', '(unresolved )?mention', 'smart (hyperlink|link)', 'hashtag',
].join('|'));
// Character styles Word adds by itself and yet marks as custom.
const WORD_ADDED = re('(unresolved )?mention( ?\\d+)?|smart (hyperlink|link)( ?\\d+)?|hashtag( ?\\d+)?');

const ODF_PARAGRAPH = re([
  '(default paragraph style|standard)', 'text body( indent)?', '(first line|hanging|list) indent', 'marginalia', 'heading', 'appendix',
  `(numbering|list)${N}( (start|end|cont\\.?))?`, 'list (contents|heading)', 'index( separator)?', `contents( heading|${N})`,
  `(user|figure|illustration|object|table) index( heading|${N})`, `bibliography( heading|${N})`, 'header and footer', '(header|footer)( (left|right))?',
  'table (contents|heading)', 'illustration', 'table', 'text', 'drawing', 'figure', 'frame contents', 'footnote', 'endnote', 'addressee', 'sender',
  'quotations', 'preformatted text', 'horizontal line', 'comment', 'strong emphasis',
].join('|'));
const ODF_CHARACTER = re([
  '(footnote|endnote) (symbol|characters|anchor)', '(numbering|bullet) symbols', 'vertical numbering symbols', '(visited )?internet link', 'index link',
  'definition', 'example', 'source text', 'user entry', 'variable', 'teletype', 'main index entry', 'rubies', 'drop caps', 'page number',
  'caption characters', 'placeholder', 'line numbering', 'strong emphasis', 'citation', 'no character style',
  // The character half of a Word paragraph style, in the languages Word names it.
  '.+ (char|zchn|car|carattere|carácter|caráter|caracter|teken|tegn|znak|знак)\\d*',
  // Label formats of an imported numbering, and the ones this editor's own export writes.
  'listlabel \\d+', 'ww_char.*', 'lmk_.+', 'mk\\d+', 'ww8?num.*', 'rtf_num.*',
].join('|'));
const LIST = re(['no list', '(outline list|article) .*', '1 / .*', 'outline', `(list|numbering)${N}`, 'numbering (abc|ivx|123)', 'bullet .', 'lfo\\d+', 'ww8?num.*', 'rtf_num.*'].join('|'));

/** Whether a DOCX style of this w:name is one Word defines itself. */
export function isWordStyle(family: 'paragraph' | 'character' | 'list', name: string): boolean {
  return (family === 'paragraph' ? WORD_PARAGRAPH : family === 'character' ? WORD_CHARACTER : LIST).test(name);
}

/** Whether a DOCX style is its author's: Word says so (w:customStyle). LibreOffice and
 *  generators never do, so without the mark the name decides. */
export function isOwnDocxStyle(family: 'paragraph' | 'character' | 'list', name: string, marked: boolean): boolean {
  return marked ? !(family === 'character' && WORD_ADDED.test(name)) : !isProductStyle(family, name);
}

/** Whether either product ships a style of this name; an ODF file has no other sign. */
export function isProductStyle(family: 'paragraph' | 'character' | 'list', name: string): boolean {
  // LibreOffice marks a Word style beside its own of that name.
  name = name.replace(/ \(WW\)$/, '');
  return isWordStyle(family, name) || (family === 'paragraph' ? ODF_PARAGRAPH : family === 'character' ? ODF_CHARACTER : LIST).test(name);
}

// Beside both products' own: an exporter's numbered copies ("Hyperlink.0").
const LINK = re('(followed ?)?hyperlink(\\.\\d+)?|smart (hyperlink|link)( ?\\d+)?|(visited )?internet link');

/** Whether a character style is the look of a link, which goes with the link. */
export const isLinkStyle = (name: unknown): boolean => typeof name === 'string' && LINK.test(name.replace(/ \(WW\)$/, ''));

/** The registry's built-ins that inherit from Heading, and Heading itself. */
export const inHeadingFamily = (name: string): boolean => /^(Heading( \d+)?|Title|Subtitle)$/.test(name);
