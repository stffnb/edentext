// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// A run's explicit direction embedding or override (DOCX w:dir / w:bdo), the textStyle attr
// `bidiEmbed`. ODF has no element for it: the file holds the Unicode controls round the text
// (RLE/LRE, RLO/LRO … PDF), which LibreOffice draws as such and passes on.

export type BidiEmbed = 'rtl' | 'ltr' | 'rtl-override' | 'ltr-override';

export const isBidiEmbed = (v: unknown): v is BidiEmbed =>
  v === 'rtl' || v === 'ltr' || v === 'rtl-override' || v === 'ltr-override';

const OPEN: Record<BidiEmbed, string> = { ltr: '‪', rtl: '‫', 'ltr-override': '‭', 'rtl-override': '‮' };
const BY_CHAR = new Map(Object.entries(OPEN).map(([k, c]) => [c, k as BidiEmbed]));
const PDF = '‬';
const CONTROLS = /[‪-‮]/;

export const bidiEmbedCss = (v: BidiEmbed): string =>
  `direction: ${v.startsWith('rtl') ? 'rtl' : 'ltr'}; unicode-bidi: ${v.endsWith('override') ? 'bidi-override' : 'embed'}`;

export function bidiEmbedFromCss(style: string): BidiEmbed | null {
  const dir = /(?:^|;)\s*direction\s*:\s*(rtl|ltr)/i.exec(style)?.[1]?.toLowerCase();
  const ub = /unicode-bidi\s*:\s*(embed|bidi-override)/i.exec(style)?.[1]?.toLowerCase();
  if (!dir || !ub) return null;
  return (ub === 'embed' ? dir : `${dir}-override`) as BidiEmbed;
}

/** The run's text between the controls that say the same in a plain text stream. */
export const withBidiControls = (text: string, v: unknown): string => (isBidiEmbed(v) ? `${OPEN[v]}${text}${PDF}` : text);

type Json = { type?: string; text?: string; marks?: { type: string; attrs?: Record<string, unknown> }[]; content?: Json[] } & Record<string, unknown>;

// One paragraph's inline content: each control opens an embedding until its PDF or the
// paragraph's end, as the bidirectional algorithm reads them; the innermost one wins.
function splitInline(content: Json[]): Json[] {
  if (!content.some((c) => c.type === 'text' && CONTROLS.test(c.text ?? ''))) return content;
  const stack: BidiEmbed[] = [];
  const out: Json[] = [];
  for (const node of content) {
    if (node.type !== 'text' || (!CONTROLS.test(node.text ?? '') && !stack.length)) { out.push(node); continue; }
    for (const part of (node.text ?? '').split(/([\u202A-\u202E])/)) {
      const open = BY_CHAR.get(part);
      if (open) { stack.push(open); continue; }
      if (part === PDF && stack.length) { stack.pop(); continue; }
      if (!part) continue;
      const v = stack[stack.length - 1];
      const { marks: _old, ...rest } = node;
      const others = (node.marks ?? []).filter((m) => m.type !== 'textStyle');
      const attrs = { ...node.marks?.find((m) => m.type === 'textStyle')?.attrs, ...(v ? { bidiEmbed: v } : {}) };
      const marks = Object.keys(attrs).length ? [...others, { type: 'textStyle', attrs }] : others;
      out.push({ ...rest, text: part, ...(marks.length ? { marks } : {}) });
    }
  }
  return out;
}

/** Every text in an imported tree whose controls embed a stretch carries `bidiEmbed` instead. */
export function bidiControlsToAttrs(value: unknown): void {
  if (Array.isArray(value)) { for (const v of value) bidiControlsToAttrs(v); return; }
  if (!value || typeof value !== 'object') return;
  const node = value as Json;
  if (Array.isArray(node.content)) node.content = splitInline(node.content);
  for (const v of Object.values(node)) if (v && typeof v === 'object') bidiControlsToAttrs(v);
}
