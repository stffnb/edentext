// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

import type { EditorModule } from './slot';

// What `#module` names in a build without EDENTEXT_MODULE (vite.config.ts).
const none: EditorModule | null = null;
export default none as EditorModule | null;
