// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { embedded } from '../embed/mode';

const media = (query: string): boolean => typeof matchMedia === 'function' && matchMedia(query).matches;

/** Touch as the main pointer: a phone or a tablet, not a laptop whose screen takes touch too. */
export const isTouch = (): boolean => media('(pointer: coarse)');

/** The installed app on such a device, which ends it in the background and starts it anew. */
export const isTouchApp = (): boolean => !embedded && isTouch()
  && (media('(display-mode: standalone)') || (navigator as { standalone?: boolean }).standalone === true);

/** A phone: touch as the main pointer and a screen, not a window, whose short side is a phone's.
    Turned on its side it stays one; a tablet or a narrow desktop window is none. */
export const isPhone = (): boolean =>
  isTouch() && Math.min(screen.width, screen.height) < 600;

/** Whether the app starts in web view, at a zoom of its own (docs/architecture/views.md). A host
    page decides for itself what its frame shows. */
export const PHONE_VIEW = !embedded && isPhone();
