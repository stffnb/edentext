// A linked section: a run of top-level blocks carrying the same `linkSource`, the text of
// another document inserted with a link back to it (Insert ▸ Text from File). ODF keeps it
// as a `<text:section>` with `<text:section-source xlink:href>`, Word as an INCLUDETEXT
// field around the paragraphs; both hold the source's text as last inserted.

/** The top-level blocks that can carry a link (`linkedSection.ts`). */
export const LINK_CARRIERS = new Set(['paragraph', 'heading', 'table', 'bulletList', 'orderedList']);

type Block = { type?: string; attrs?: Record<string, unknown> | null };

export const linkOf = (b: Block): string | null =>
  LINK_CARRIERS.has(b.type ?? '') && typeof b.attrs?.linkSource === 'string' && b.attrs.linkSource ? b.attrs.linkSource : null;

/** The runs of consecutive blocks linked to one source, as [start, end) indexes. */
export function linkedRuns(blocks: readonly Block[]): { href: string; start: number; end: number }[] {
  const runs: { href: string; start: number; end: number }[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const href = linkOf(blocks[i]);
    if (!href) continue;
    const last = runs[runs.length - 1];
    if (last && last.href === href && last.end === i) last.end = i + 1;
    else runs.push({ href, start: i, end: i + 1 });
  }
  return runs;
}

/** The source of an INCLUDETEXT field instruction, or null for any other field. */
export function includeTextSource(instr: string): string | null {
  const m = /^\s*INCLUDETEXT\s+(?:"((?:[^"\\]|\\.)*)"|(\S+))/i.exec(instr);
  if (!m) return null;
  return (m[1] ?? m[2]).replace(/\\\\/g, '\\') || null;
}

/** The INCLUDETEXT instruction naming `href`; Word doubles a path's backslashes. */
export const includeTextInstr = (href: string) => `INCLUDETEXT "${href.replace(/\\/g, '\\\\').replace(/"/g, '')}"`;

/** The document name a link's source is found under: its file name without folder or extension. */
export const linkDocName = (href: string) =>
  decodeURIComponent(href.split(/[\\/]/).pop() ?? href).replace(/\.(?:od[tm]|ott|do[ct][xm]|txt|md|markdown|html?|rtf)$/i, '');

/** Sets (or clears, with null) the link on every top-level block of `blocks` that can carry one. */
export function withLink<T extends Block>(blocks: T[], href: string | null): T[] {
  return blocks.map((b) => (LINK_CARRIERS.has(b.type ?? '') ? { ...b, attrs: { ...(b.attrs ?? {}), linkSource: href } } : b));
}
