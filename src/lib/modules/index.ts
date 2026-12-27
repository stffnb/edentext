// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorModule } from './slot';
import module from '#module';

export const editorModule: EditorModule | null = module;
export type { EditorModule, ModuleHost, ModulePaneProps } from './slot';
