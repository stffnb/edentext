// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The paragraph mark's own run formatting (`markRun`, blockFontSize.ts): marks as a run
// carries them, holding only what differs from the block's own font attrs.

export type MarkJson = { type: string; attrs?: Record<string, unknown> | null };
type BlockFont = { fontSize?: unknown; fontFamily?: unknown; fontFamilyAsian?: unknown };

// Marks a paragraph mark has no use for: ranges belong to the text, its insertion or
// deletion is the block's `revMark` and its hidden flag `hiddenMark`. A format change it keeps.
const SKIP = new Set(['link', 'bookmark', 'comment', 'insertion', 'deletion', 'symbol']);
const BLOCK_KEYS = new Set(['hidden', 'lang', 'langAsian']);

export const MARK_FONT_KEYS = ['fontSize', 'fontFamily', 'fontFamilyAsian'] as const;

// The editor schema's mark order (its rank, tests/unit/paragraph-mark.test.ts holds them
// equal), in which ProseMirror keeps a text's marks. A markRun is held in it too, so one
// mark compares as one however a file or a command listed it.
export const MARK_ORDER = ['link', 'charStyle', 'textStyle', 'bold', 'italic', 'underline', 'strike', 'bookmark',
  'comment', 'subscript', 'superscript', 'highlight', 'docxSdt', 'symbol', 'insertion', 'deletion', 'formatChange'];
const rank = (m: MarkJson) => { const i = MARK_ORDER.indexOf(m.type); return i < 0 ? MARK_ORDER.length : i; };
export const inMarkOrder = <M extends MarkJson>(marks: M[]): M[] => marks.sort((a, b) => rank(a) - rank(b));
// A mark as a file gives it: no attr left at its default (null), as the editor's toJSON lists them.
const bare = (m: MarkJson): MarkJson => {
  const attrs = Object.entries(m.attrs ?? {}).filter(([, v]) => v != null);
  return attrs.length ? { type: m.type, attrs: Object.fromEntries(attrs) } : { type: m.type };
};

const pt = (v: unknown): number => parseFloat(String(v));
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

export function markSizeOf(marks: readonly MarkJson[] | null | undefined): string | null {
  return str(marks?.find((m) => m.type === 'textStyle')?.attrs?.fontSize);
}

// The mark's formatting (`size` its resolved size, `defaultPt` what the block renders without a
// fontSize), or null where it adds nothing to the block's font attrs and the last run's other
// formatting, `last`. A font only where the mark names one.
export function ownMarkRun(marks: readonly MarkJson[], size: string, block: BlockFont, defaultPt: number, last: readonly MarkJson[] = []): MarkJson[] | null {
  const out: MarkJson[] = [];
  const ts: Record<string, unknown> = {};
  for (const m of marks) {
    if (SKIP.has(m.type)) continue;
    if (m.type !== 'textStyle') { out.push(bare(m)); continue; }
    for (const [k, v] of Object.entries(m.attrs ?? {})) if (v != null && !BLOCK_KEYS.has(k)) ts[k] = v;
  }
  const blockSize = str(block.fontSize) ? pt(block.fontSize) : defaultPt;
  const sized = Math.abs(pt(size) - blockSize) > 0.05;
  if (sized) ts.fontSize = `${Math.round(pt(size) * 10) / 10}pt`;
  else delete ts.fontSize;
  if (str(ts.fontFamily) === str(block.fontFamily)) delete ts.fontFamily;
  if (str(ts.fontFamilyAsian) === str(block.fontFamilyAsian)) delete ts.fontFamilyAsian;
  const lastTs = last.find((m) => m.type === 'textStyle')?.attrs ?? {};
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  const adds = sized || 'fontFamily' in ts || 'fontFamilyAsian' in ts
    || Object.entries(ts).some(([k, v]) => !same(v, lastTs[k]))
    || out.some((m) => !last.some((l) => l.type === m.type && same(l.attrs, m.attrs)));
  if (!adds) return null;
  if (Object.keys(ts).length) out.push({ type: 'textStyle', attrs: ts });
  return out.length ? inMarkOrder(out) : null;
}

// The block attrs a mark gives a block without text, where the mark is all its strut.
export function markRunAsBlock(markRun: readonly MarkJson[], block: BlockFont): BlockFont {
  const ts = markRun.find((m) => m.type === 'textStyle')?.attrs ?? {};
  return {
    fontSize: str(ts.fontSize) ?? block.fontSize ?? null,
    fontFamily: str(ts.fontFamily) ?? block.fontFamily ?? null,
    fontFamilyAsian: str(ts.fontFamilyAsian) ?? block.fontFamilyAsian ?? null,
  };
}

// The mark once a size is set over the whole block, which takes the mark along.
export function withoutMarkSize(markRun: readonly MarkJson[] | null | undefined): MarkJson[] | null {
  if (!markRun?.length) return null;
  const out = markRun.flatMap((m) => {
    if (m.type !== 'textStyle' || m.attrs?.fontSize == null) return [m];
    const { fontSize: _size, ...rest } = m.attrs;
    return Object.keys(rest).length ? [{ ...m, attrs: rest }] : [];
  });
  return out.length ? out : null;
}

// A block without text holds its mark's font as its font attrs, so its markRun keeps only
// the rest: no font, no range marks, no recorded change. Null where nothing is left.
export function emptyMarkRun(marks: readonly MarkJson[] | null | undefined): MarkJson[] | null {
  const out: MarkJson[] = [];
  for (const m of marks ?? []) {
    if (SKIP.has(m.type) || m.type === 'formatChange') continue;
    if (m.type !== 'textStyle') { out.push(bare(m)); continue; }
    const attrs = Object.fromEntries(Object.entries(m.attrs ?? {})
      .filter(([k, v]) => v != null && !BLOCK_KEYS.has(k) && !(MARK_FONT_KEYS as readonly string[]).includes(k)));
    if (Object.keys(attrs).length) out.push({ type: 'textStyle', attrs });
  }
  return out.length ? inMarkOrder(out) : null;
}

// The marks of `marks` that `base` lacks, a textStyle by the attrs it changes: what a mark
// adds to what its block's styles draw anyway.
export function marksBeyond<M extends MarkJson>(marks: readonly M[], base: readonly MarkJson[]): M[] {
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
  return marks.flatMap((m) => {
    const b = base.find((x) => x.type === m.type);
    if (m.type !== 'textStyle') return b && same(b.attrs, m.attrs) ? [] : [m];
    const attrs = Object.fromEntries(Object.entries(m.attrs ?? {}).filter(([k, v]) => !same(v, b?.attrs?.[k])));
    return Object.keys(attrs).length ? [{ ...m, attrs }] : [];
  });
}
