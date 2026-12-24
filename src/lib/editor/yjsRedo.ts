// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import * as Y from 'yjs';
import { touched } from './yjsTouched';

// Yjs 13.6.33's undo traces a restored item's left and right neighbours separately through
// `redone` copies; both can reach one copy, so its origins contradict each other and every
// other replica (and a reload) places it elsewhere (yjs#823). Insert it after `left` instead.
const PATCHED = Symbol.for('edentext.yjsRedo');
const proto = Y.Item.prototype as Y.Item & { [PATCHED]?: true };
if (!proto[PATCHED]) {
  const integrate = proto.integrate;
  proto.integrate = function (this: Y.Item, tr: Y.Transaction, offset: number) {
    // Yjs lets typing pass the deleted text behind the caret; an undo that restores that text
    // (another client's Enter there) would put it between the typing and what stands before it.
    // A rescue's or repair's write keeps Yjs's place, beside what it stands for.
    if (offset === 0 && tr.local && tr.meta.get('addToHistory') !== false && this.left?.deleted && this.parentSub === null && this.content instanceof Y.ContentString && !(tr.origin instanceof Y.UndoManager) && touched(this.left)) {
      let l: Y.Item | null = this.left;
      while (l?.deleted) l = l.left;
      this.left = l;
      this.origin = l && l.lastId;
      this.right = l ? l.right : (this.parent as Y.AbstractType<any>)._start;
      this.rightOrigin = this.right && this.right.id;
    }
    const { left, right } = this;
    if (offset === 0 && left && right && left.right !== right && tr.origin instanceof Y.UndoManager) {
      let r = left.right;
      while (r && r !== right) r = r.right;
      if (!r) {
        this.right = left.right;
        this.rightOrigin = left.right ? left.right.id : null;
      }
    }
    return integrate.call(this, tr, offset);
  };
  // Yjs's undo reads the end of a neighbour's `redone` copies as an item, also where that copy
  // was collected: it finds no copy and no place there, and goes on to the next neighbour.
  Object.assign(Y.GC.prototype, { redone: null, right: null, parent: { _item: undefined } });
  proto[PATCHED] = true;
}
