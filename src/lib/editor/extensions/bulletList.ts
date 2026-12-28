// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import BulletListBase from '@tiptap/extension-bullet-list';
import { cssString, listLevelAt, matchShownKind, toggleShown } from './listStyle';
import { bulletCharAttr } from '../../utils/bulletListTypes';
import { inNote } from './notes';
import { pictureBulletAttr, type PictureBullet } from '../../utils/pictureBullet';
import { IDB_SRC, lackedKeys, shownSrc } from '../../storage/imageStore';
import { keptPictureFor } from '../../import/imageFormats';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    customBulletList: {
      /** Set the marker char of the innermost bullet list at the cursor (null = default cycle). */
      setBulletChar: (char: string | null) => ReturnType;
      /** Set a picture as the marker of the innermost bullet list (null = back to its char). */
      setBulletImage: (pic: PictureBullet | null) => ReturnType;
    };
  }
}

// BulletList with a `bulletChar` attr (a literal marker char, null = the default
// per-depth cycle), rendered as `data-bullet` + a CSS string marker on the <ul>:
// export/odt.ts maps it to text:bullet-char, export/docx.ts to w:lvlText.
export const BulletList = BulletListBase.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      bulletChar: {
        default: null,
        parseHTML: (element) => element.getAttribute('data-bullet') || null,
        renderHTML: (attributes) => {
          const ch = attributes.bulletChar;
          // The marker is the item block's ::before, whose attr() would read that block,
          // not the list — so the char travels as an inherited custom property instead.
          return ch ? { 'data-bullet': ch, style: `--bullet: ${cssString(String(ch))}` } : {};
        },
      },
      // A picture marker (utils/pictureBullet.ts); drawn as the marker's background, sized
      // by the level (pt), else by the font: the vars feed editor.css's picture-bullet rule.
      bulletImage: {
        default: null,
        parseHTML: (element) => {
          const src = element.getAttribute('data-bullet-image');
          const [w, h] = (element.getAttribute('data-bullet-size') ?? '').split(' ').map(Number);
          // The file's own metafile only the editor's own clipboard carries (`withKeptPictures`).
          const original = element.getAttribute('data-bullet-original');
          return pictureBulletAttr({ src, width: w, height: h, ...(original && (keptPictureFor({ original }, 'docx') || keptPictureFor({ original }, 'odt')) ? { original } : {}) });
        },
        renderHTML: (attributes) => {
          const pic = pictureBulletAttr(attributes.bulletImage);
          if (!pic) return {};
          // In a session a large one is its key (collab/pictures.ts): the held picture, else
          // asked for (its original too, for a save) and drawn by a decoration once it came.
          lackedKeys(pic);
          const src = shownSrc(pic.src);
          // Always set, so a nested picture list never inherits its parent's size.
          const size = (v: number) => (v ? `${v}pt` : '1em');
          const css = [...(src.startsWith(IDB_SRC) ? [] : [`--bullet-image: url("${src.replace(/["\\\n]/g, '')}")`]),
            `--bullet-w: ${size(pic.width || pic.height)}`, `--bullet-h: ${size(pic.height || pic.width)}`];
          return { 'data-bullet-image': src, 'data-bullet-size': `${pic.width} ${pic.height}`, style: css.join('; ') };
        },
      },
    };
  },

  addCommands() {
    const parent = this.parent?.();
    return {
      ...parent,
      // A note holds its inline content without a paragraph, so there is nothing to wrap:
      // ProseMirror would fit the note itself into the list and lose its text.
      toggleBulletList: () => (props) => !inNote(props.state) && toggleShown(props, 'bullet', () => parent!.toggleBulletList!()(props)),
      // setNodeMarkup on exactly the innermost list: updateAttributes would also
      // rewrite every ancestor bulletList (it visits all nodes across the range).
      setBulletChar:
        (char) =>
        ({ state, tr, dispatch }) => {
          matchShownKind(state, tr);
          const at = listLevelAt(state);
          const { $from } = state.selection;
          for (let d = $from.depth; d > 0; d--) {
            const node = $from.node(d);
            if (node.type.name !== this.name) continue;
            // Under a named style the level's own char is the default, any other is stated.
            const level = $from.before(d) === at?.pos ? at.style?.levels[at.depth - 1] : null;
            // Suppress the char when it matches the default cycle at this depth.
            const value = !level || !char ? bulletCharAttr(char, countListDepth($from, d))
              : level.kind === 'bullet' && (level.bulletChar ?? '•') === char ? null : char;
            if (dispatch) {
              tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, bulletChar: value, bulletImage: null });
            }
            return true;
          }
          return false;
        },
      setBulletImage:
        (pic) =>
        ({ state, tr, dispatch }) => {
          matchShownKind(state, tr);
          const { $from } = state.selection;
          for (let d = $from.depth; d > 0; d--) {
            const node = $from.node(d);
            if (node.type.name !== this.name) continue;
            if (dispatch) tr.setNodeMarkup($from.before(d), undefined, { ...node.attrs, bulletImage: pictureBulletAttr(pic) });
            return true;
          }
          return false;
        },
    };
  },
});

// 0-based bullet/ordered-list nesting depth of the list node at resolved depth `d`.
function countListDepth($from: { node: (d: number) => { type: { name: string } } }, d: number): number {
  let depth0 = 0;
  for (let i = d - 1; i > 0; i--) {
    const name = $from.node(i).type.name;
    if (name === 'bulletList' || name === 'orderedList') depth0++;
  }
  return depth0;
}
