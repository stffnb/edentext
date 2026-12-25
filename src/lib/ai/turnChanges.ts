// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// What a reply changed that no revision records: table structure, cleared formatting,
// comments, frames, lists, and the stores beside the text (page setup, styles, language)
// as their undo steps. Kept as inverted steps with a log of every step since, so the
// reply's Undo can take them back after later edits, as a selective undo does.

import type { Editor } from '@tiptap/core';
import type { Transaction } from '@tiptap/pm/state';
import { Mapping, type Step } from '@tiptap/pm/transform';
import { StateStep } from '../editor/extensions/stateHistory';
import { RECORDING } from '../editor/extensions/trackChanges';
import { STATE_RESTORED } from '../editor/undo';

// `record`: a step of the recording's own, which goes back with the edit it marks.
type Change = { at: number; inverse: Step; record?: boolean };

export class TurnChanges {
  // Every step map since the oldest change still held; indices count from `base`.
  private log = new Mapping();
  private base = 0;
  private held = new Map<string, Change[]>();
  private open: string | null = null;
  private readonly listen = ({ transaction, appendedTransactions }: { transaction: Transaction; appendedTransactions?: Transaction[] }) =>
    this.note(transaction, appendedTransactions ?? []);

  constructor(private readonly editor: Editor) {
    editor.on('transaction', this.listen);
  }

  destroy(): void {
    this.editor.off('transaction', this.listen);
  }

  /** Transactions from now until `end` belong to reply `id`. */
  begin(id: string): void { this.open = id; }
  end(): void { this.open = null; this.trim(); }

  /** How many direct changes reply `id` holds. */
  count(id: string): number { return this.held.get(id)?.filter((c) => !c.record).length ?? 0; }

  /** Keeps what reply `id` did: nothing is left to take back. */
  keep(id: string): void { this.held.delete(id); this.trim(); }

  /**
   * Takes reply `id`'s changes back in `tr` (which may hold other steps already, as a
   * rejection of its revisions), newest first, each mapped past what came after it. A
   * change the later edits made impossible is skipped. Store changes are put back as an
   * undo puts them, as an edit of the user's own (STATE_RESTORED).
   */
  undo(id: string, tr: Transaction): void {
    const changes = this.held.get(id);
    this.held.delete(id);
    if (!changes?.length) return;
    const first = changes[0].at;
    const map = new Mapping(this.log.maps.slice(first - this.base));
    for (const m of tr.mapping.maps) map.appendMap(m);
    for (let k = changes.length - 1; k >= 0; k--) {
      const { at, inverse } = changes[k];
      const rel = at - first;
      if (inverse instanceof StateStep) { tr.step(inverse); tr.setMeta(STATE_RESTORED, 'edit'); continue; }
      const mapped = inverse.map(map.slice(rel + 1));
      if (!mapped || tr.maybeStep(mapped).failed) continue;
      map.appendMap(mapped.getMap(), rel);
    }
  }

  private note(root: Transaction, appended: Transaction[]): void {
    if (!this.open && !this.held.size) return;
    for (const tr of [root, ...appended]) {
      // A revision is settled by its own Keep/Undo; a plugin's repair follows its edit.
      const direct = this.open != null && !tr.getMeta(RECORDING) && !tr.getMeta('appendedTransaction');
      const record = tr !== root && !root.getMeta(RECORDING) && !!tr.getMeta(RECORDING);
      tr.steps.forEach((step, i) => {
        const at = this.base + this.log.maps.length;
        this.log.appendMap(step.getMap());
        if (!this.open || !(direct || record || step instanceof StateStep)) return;
        const list = this.held.get(this.open) ?? [];
        list.push({ at, inverse: step.invert(tr.docs[i]), record });
        this.held.set(this.open, list);
      });
    }
  }

  // With nothing held, the log starts afresh.
  private trim(): void {
    if (this.held.size || this.open) return;
    this.base += this.log.maps.length;
    this.log = new Mapping();
  }
}
