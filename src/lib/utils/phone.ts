// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { embedded } from '../embed/mode';

/** A phone: touch as the main pointer and a screen, not a window, whose short side is a phone's.
    Turned on its side it stays one; a tablet or a narrow desktop window is none. */
export const isPhone = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600;

/** Whether the app starts in web view, at a zoom of its own (docs/architecture/views.md). A host
    page decides for itself what its frame shows. */
export const PHONE_VIEW = !embedded && isPhone();
