// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import { t } from '../../i18n/i18n.svelte';
import type { ViewMode } from '../../storage/theme';
import type { IconName } from './icons';

// The view buttons both chromes show (View tab, the island's View tools).
const ICONS: Record<ViewMode, IconName> = { print: 'printLayout', web: 'webLayout', draft: 'draftView', outline: 'outlineView' };

export const viewModeIcon = (mode: ViewMode): IconName => ICONS[mode];
export const viewModeLabel = (mode: ViewMode): string => t().view.modes[mode];
export const viewModeTitle = (mode: ViewMode): string => t().view.modeTitles[mode];
