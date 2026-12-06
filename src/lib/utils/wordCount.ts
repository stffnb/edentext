import type { Node as PmNode } from 'prosemirror-model';
import { hiddenTextShown, isHiddenRun } from '../editor/extensions/hiddenText';

export interface TextStats {
  words: number;
  charsWithSpaces: number;
  charsNoSpaces: number;
  paragraphs: number;
}

// hardBreak → newline (a word/line boundary); other leaf nodes (images, page
// fields) contribute no text.
function leafText(node: PmNode): string {
  return node.type.name === 'hardBreak' ? '\n' : '';
}

// Chinese and Japanese are not spaced between words: both word processors count each Han
// character or kana as a word, the Latin words among them as words, and the CJK punctuation
// as neither — it separates, as a space does. Korean is spaced, so Hangul counts as Latin does.
// A run of non-space must stop at a CJK character, or it would swallow the next sentence.
const CJK_CHARS = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
const CJK_PUNCT = '\\u3001-\\u303f\\uff01-\\uff65';
const CJK = new RegExp(`[${CJK_CHARS}]`, 'u');
const WORDS = new RegExp(`[${CJK_CHARS}]|[^\\s${CJK_CHARS}${CJK_PUNCT}]+`, 'gu');

function countWords(text: string): number {
  if (!CJK.test(text)) return text.match(/\S+/g)?.length ?? 0;
  return text.match(WORDS)?.length ?? 0;
}

// Count words/characters/paragraphs over a document range. Block boundaries become
// newlines so words never merge across paragraphs; newlines aren't counted as
// characters (they stand in for paragraph/line marks).
// Hidden text counts only while the formatting marks show it, as it is searched.
export function countText(doc: PmNode, from: number, to: number): TextStats {
  const skip = !hiddenTextShown();
  return from === 0 && to === doc.content.size ? wholeText(doc, skip) : rangeText(doc, from, to, skip);
}

// textBetween without the hidden runs.
function shownText(doc: PmNode, from: number, to: number): string {
  let text = '';
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isText) {
      if (!isHiddenRun(node.marks)) text += node.text!.slice(Math.max(from, pos) - pos, to - pos);
    } else if (node.isLeaf) {
      if (!isHiddenRun(node.marks)) text += leafText(node);
    } else if (node.isBlock && text && !text.endsWith('\n')) text += '\n';
    return true;
  });
  return text;
}

function rangeText(doc: PmNode, from: number, to: number, skipHidden: boolean): TextStats {
  const text = skipHidden ? shownText(doc, from, to) : doc.textBetween(from, to, '\n', leafText);
  let paragraphs = 0;
  doc.nodesBetween(from, to, (node) => {
    if (node.type.name === 'paragraph' || node.type.name === 'heading') paragraphs++;
  });
  return {
    words: countWords(text),
    charsWithSpaces: text.replace(/\n/g, '').length,
    charsNoSpaces: text.replace(/\s/g, '').length,
    paragraphs,
  };
}

// The whole document as the sum of its top-level blocks, each kept per node: a block
// boundary is a word boundary, so the counts add up, and an edit recounts one block.
const blockStats = [new WeakMap<PmNode, TextStats>(), new WeakMap<PmNode, TextStats>()];
function wholeText(doc: PmNode, skipHidden: boolean): TextStats {
  const sum: TextStats = { words: 0, charsWithSpaces: 0, charsNoSpaces: 0, paragraphs: 0 };
  const cache = blockStats[skipHidden ? 1 : 0];
  doc.forEach((block, offset) => {
    let s = cache.get(block);
    if (!s) cache.set(block, (s = rangeText(doc, offset, offset + block.nodeSize, skipHidden)));
    sum.words += s.words;
    sum.charsWithSpaces += s.charsWithSpaces;
    sum.charsNoSpaces += s.charsNoSpaces;
    sum.paragraphs += s.paragraphs;
  });
  return sum;
}
