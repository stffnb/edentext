// SPDX-License-Identifier: AGPL-3.0-only — additional terms under AGPL section 7: see NOTICE.md

// Version and metadata come from the web app, so a release never names two versions.
const path = require('node:path');
const root = require('../package.json');

module.exports = {
  appId: 'io.github.stffnb.edentext',
  productName: 'EdenText',
  copyright: `Copyright © 2026 ${root.author}`,
  extraMetadata: { name: 'edentext', version: root.version, description: root.description, author: root.author, homepage: root.homepage, license: root.license },
  files: ['main.mjs', 'preload.cjs', 'package.json'],
  // Rank Alternate: macOS offers the app under Open With without taking the default.
  fileAssociations: [
    { ext: 'odt', name: 'OpenDocument Text', mimeType: 'application/vnd.oasis.opendocument.text', role: 'Editor', rank: 'Alternate' },
    { ext: 'ott', name: 'OpenDocument Text Template', mimeType: 'application/vnd.oasis.opendocument.text-template', role: 'Editor', rank: 'Alternate' },
    { ext: 'docx', name: 'Word Document', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', role: 'Editor', rank: 'Alternate' },
    { ext: 'dotx', name: 'Word Template', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.template', role: 'Editor', rank: 'Alternate' },
    { ext: 'txt', name: 'Text', mimeType: 'text/plain', role: 'Editor', rank: 'Alternate' },
    { ext: ['md', 'markdown'], name: 'Markdown', mimeType: 'text/markdown', role: 'Editor', rank: 'Alternate' },
    { ext: ['html', 'htm'], name: 'Web Page', mimeType: 'text/html', role: 'Viewer', rank: 'Alternate' },
    { ext: 'docm', name: 'Word Macro-Enabled Document', mimeType: 'application/vnd.ms-word.document.macroEnabled.12', role: 'Editor', rank: 'Alternate' },
    { ext: 'dotm', name: 'Word Macro-Enabled Template', mimeType: 'application/vnd.ms-word.template.macroEnabled.12', role: 'Editor', rank: 'Alternate' },
    { ext: 'odm', name: 'OpenDocument Master Document', mimeType: 'application/vnd.oasis.opendocument.text-master', role: 'Viewer', rank: 'Alternate' },
    { ext: 'rtf', name: 'Rich Text Format', mimeType: 'application/rtf', role: 'Viewer', rank: 'Alternate' },
  ],
  extraResources: [{ from: '../dist', to: 'app' }],
  // The binary cannot be reused as a Node.js interpreter, nor take options from the
  // environment; --inspect stays for the smoke test (APP=<binary>), which drives it.
  electronFuses: { runAsNode: false, enableNodeOptionsEnvironmentVariable: false, grantFileProtocolExtraPrivileges: false, resetAdHocDarwinSignature: true },
  // The white tile is a macOS convention; Windows and Linux icons stand free.
  icon: '../public/icon-512.png',
  directories: { output: 'release' },
  publish: null,
  // Dictation's microphone: a hardened runtime without the audio-input entitlement, or a
  // bundle without the usage text, ends the app at the first access instead of asking.
  mac: {
    icon: 'icon.png', target: { target: 'dmg', arch: ['arm64', 'x64'] }, category: 'public.app-category.productivity',
    entitlements: 'entitlements.mac.plist', entitlementsInherit: 'entitlements.mac.plist',
    extendInfo: { NSMicrophoneUsageDescription: 'EdenText listens only while you dictate and sends the audio to the speech recognition you set up.' },
  },
  win: { target: 'nsis' },
  nsis: { artifactName: '${productName}-Setup-${version}.${ext}' },
  // The tar.gz feeds the Flathub manifest, which installs the desktop entry and metainfo from it.
  linux: {
    target: ['AppImage', 'deb', { target: 'tar.gz', arch: ['x64', 'arm64'] }],
    category: 'Office',
    maintainer: root.author,
    extraFiles: [{ from: 'flatpak', to: 'flatpak', filter: ['*.desktop', '*.metainfo.xml'] }],
  },
  // Debian's place for the license note; fpm takes source=target as one more file.
  deb: { fpm: [`${path.join(__dirname, 'deb', 'copyright')}=/usr/share/doc/edentext/copyright`] },
};
