// Async 迁移 — 残余引用收尾修复
import fs from 'node:fs';
const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const fixes = [
  ['components/settings/SettingsBrowserPanel.tsx', './SettingsBrowserFingerprintEditor.js', './SettingsBrowserFingerprintEditor'],
  ['components/settings/SettingsBrowserFingerprintEditor.tsx', './browserSidebarConfig.js', '../../utils/browserSidebarConfig'],
  ['components/settings/SettingsBrowserFingerprintEditor.tsx', './browserFingerprintPresets.js', '../../utils/browserFingerprintPresets'],
  ['components/settings/SettingsMcpJsonEditor.tsx', './mcpJsonUtils', '../../utils/mcpJsonUtils'],
  ['components/settings/SettingsMcpPanel.tsx', './mcpFormUtils', '../../utils/mcpFormUtils'],
  ['utils/browserFingerprintPresets.ts', './browserSidebarConfig.js', './browserSidebarConfig'],
  ['utils/browserFingerprintStealth.ts', '../main-src/browser/browserFingerprintNormalize.js', './browserFingerprintNormalize'],
  ['utils/browserSidebarConfig.ts', '../main-src/browser/browserFingerprintNormalize.js', './browserFingerprintNormalize'],
  ['utils/browserSidebarConfig.ts', '../main-src/browser/browserStealthDefaults.js', './browserStealthDefaults'],
  ['utils/agentStructuredMessage.ts', '../main-src/llm/anthropicBeta.js', '../types/anthropicBeta'],
  ['hooks/useThreadActions.ts', "from './../agentFileChangesPersist'", "from '../utils/agentFileChangesPersist'"],
];
let n = 0;
for (const [rel, a, b] of fixes) {
  const fp = `${base}/${rel}`;
  try {
    const c = fs.readFileSync(fp, 'utf8');
    if (c.includes(a)) {
      fs.writeFileSync(fp, c.split(a).join(b), 'utf8');
      n++;
    }
  } catch (e) {
    console.log('skip', rel, e.message);
  }
}
console.log('fixed files:', n);
