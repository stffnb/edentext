// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// The one bridge: documents the system hands the app open by path, and only those, and
// the print page rendered to PDF or sent to one of the system's printers.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('edentextDesktop', {
  takeOpenedFile: () => ipcRenderer.invoke('desktop:take-file'),
  readFile: (path) => ipcRenderer.invoke('desktop:read', path),
  writeFile: (path, bytes) => ipcRenderer.invoke('desktop:write', path, bytes),
  printToPdf: (html, opts) => ipcRenderer.invoke('desktop:print-pdf', html, opts),
  printers: () => ipcRenderer.invoke('desktop:printers'),
  print: (html, opts) => ipcRenderer.invoke('desktop:print', html, opts),
});
