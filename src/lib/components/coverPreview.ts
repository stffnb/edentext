// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { N } from '../templates/builders';
import type { CoverGeometry } from '../templates/coverPages';

// The gallery's thumbnail of a cover, drawn from the blocks the insert puts in: shapes
// as they are placed, each paragraph's words as bars of their size, colour and width,
// rules and shading where the paragraph has them. In mm on the page; no text is drawn.

const PT = 25.4 / 72;
const PX = 25.4 / 96;

type Run = { chars: number; size: number; color: string };

function runOf(node: N): Run | null {
  const marks = (node.marks as N[] | undefined) ?? [];
  const style = marks.find((m) => m.type === 'textStyle')?.attrs as Record<string, string> | undefined;
  const size = parseFloat(style?.fontSize ?? '') || 12;
  const color = style?.color ?? '#404040';
  const a = (node.attrs ?? {}) as Record<string, unknown>;
  const text = node.type === 'text' ? String(node.text ?? '')
    : node.type === 'placeholderField' ? String(a.text ?? '')
    : String(a.text || 'Xxxxxxxxxx');
  return text.trim() ? { chars: text.length, size, color } : null;
}

function border(value: unknown): { w: number; color: string } | null {
  const m = /^([\d.]+)pt \S+ (#[0-9A-Fa-f]{6})$/.exec(String(value ?? ''));
  return m ? { w: parseFloat(m[1]) * PT, color: m[2] } : null;
}

function rect(x: number, y: number, w: number, h: number, a: Record<string, unknown>): string {
  const fill = typeof a.fillColor === 'string' ? a.fillColor : 'none';
  const stroke = typeof a.strokeColor === 'string' ? ` stroke="${a.strokeColor}" stroke-width="${((a.strokeWidthPt as number) || 1) * PT}"` : '';
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}"${stroke}/>`;
}

export function coverPreviewSvg(blocks: N[], g: CoverGeometry): string {
  const W = g.w * 10, H = g.h * 10;
  const left = g.margins.left * 10, colW = W - left - g.margins.right * 10;
  const back: string[] = [];
  const front: string[] = [];
  let y = g.margins.top * 10;
  for (const block of blocks) {
    const a = (block.attrs ?? {}) as Record<string, unknown>;
    const items = (block.content as N[] | undefined) ?? [];
    const x0 = left + ((a.indent as number) || 0) * 10;
    const x1 = left + colW - ((a.indentRight as number) || 0) * 10;
    y += ((a.spaceBefore as number) || 0) * PT;
    for (const box of items.filter((n) => n.type === 'textBox')) {
      const b = (box.attrs ?? {}) as Record<string, unknown>;
      const w = ((b.width as number) || 0) * PX, h = ((b.height as number) || 0) * PX;
      if (b.wrapFromPage) back.push(rect(left + ((b.wrapOffset as number) || 0) * 10, ((b.wrapOffsetY as number) || 0) * 10, w, h, b));
      else {
        back.push(rect(x0, y, w, h, b));
        y += h;
      }
    }
    const runs = items.filter((n) => n.type !== 'textBox').map(runOf).filter((r): r is Run => !!r);
    const size = Math.max(12, ...runs.map((r) => r.size));
    const lineH = size * 1.15 * PT;
    const pad = ((a.borderPadding as number) || 0) * PT;
    if (typeof a.backgroundColor === 'string') back.push(`<rect x="${x0}" y="${y}" width="${x1 - x0}" height="${lineH}" fill="${a.backgroundColor}"/>`);
    const leftRule = border(a.borderLeft);
    if (leftRule) front.push(`<rect x="${x0 - pad - leftRule.w}" y="${y}" width="${leftRule.w}" height="${lineH}" fill="${leftRule.color}"/>`);
    const bottomRule = border(a.borderBottom);
    // Bars a little narrower than the text, so a line of words reads as one.
    const widths = runs.map((r) => Math.min(r.chars * r.size * 0.5 * PT, x1 - x0));
    const gap = 1.5;
    const total = Math.min(x1 - x0, widths.reduce((s, w) => s + w, 0) + gap * Math.max(0, runs.length - 1));
    let x = a.textAlign === 'center' ? (x0 + x1 - total) / 2 : a.textAlign === 'right' ? x1 - total : x0;
    runs.forEach((r, i) => {
      const h = r.size * 0.6 * PT;
      const w = Math.min(widths[i], x1 - x);
      if (w > 0) front.push(`<rect x="${x}" y="${y + lineH - h - size * 0.15 * PT}" width="${w}" height="${h}" rx="${h / 4}" fill="${r.color}" opacity="${r.color.toUpperCase() === '#FFFFFF' ? 0.95 : 0.8}"/>`);
      x += widths[i] + gap;
    });
    y += lineH;
    if (bottomRule) {
      front.push(`<rect x="${x0}" y="${y + pad}" width="${x1 - x0}" height="${bottomRule.w}" fill="${bottomRule.color}"/>`);
      y += pad + bottomRule.w;
    }
    y += ((a.spaceAfter as number) || 0) * PT;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" aria-hidden="true"><rect width="${W}" height="${H}" fill="#FFFFFF"/>${back.join('')}${front.join('')}</svg>`;
}
