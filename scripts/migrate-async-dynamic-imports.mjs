// Async 迁移 — 动态 import / side-effect import / window. 残留 收尾
import fs from 'node:fs';
import path from 'node:path';
const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const fixes = [
  ['components/settings/SettingsPage.tsx', "import('./EditorSettingsPanel')", "import('../editor/EditorSettingsPanel')"],
  ['components/shell/AppShellOverlays.tsx', "import('../DrawerPtyTerminal')", "import('../editor/DrawerPtyTerminal')"],
  ['components/shell/AppShellOverlays.tsx', "import('../SettingsPage')", "import('../settings/SettingsPage')"],
  ['components/editor/EditorMainPanel.tsx', "import './monacoSetup';", "import '../../utils/monacoSetup';"],
  ['components/editor/terminalShared/terminalSettings.ts', 'window.readLocal(', 'readLocal('],
  ['components/editor/terminalShared/terminalSettings.ts', 'window.writeLocal(', 'writeLocal('],
  ['components/editor/terminalShared/terminalSettings.ts', 'window.removeLocal(', 'removeLocal('],
];
let n = 0;
for (const [rel, a, b] of fixes) {
  const fp = `${base}/${rel}`;
  const c = fs.readFileSync(fp, 'utf8');
  if (c.includes(a)) {
    fs.writeFileSync(fp, c.split(a).join(b), 'utf8');
    n++;
  }
}
// terminalSettings 若用到 readLocal 需补 import
const tsFp = `${base}/components/editor/terminalShared/terminalSettings.ts`;
let tsC = fs.readFileSync(tsFp, 'utf8');
if (tsC.includes('readLocal(') && !tsC.includes("from '../../../utils/localStore'")) {
  const imp = "import { readLocal, writeLocal } from '../../../utils/localStore';";
  const m = tsC.match(/^import /m);
  tsC = m ? tsC.slice(0, m.index) + imp + '\n' + tsC.slice(m.index) : imp + '\n' + tsC;
  fs.writeFileSync(tsFp, tsC, 'utf8');
  n++;
}
// 全局扫 window.readLocal/writeLocal/removeLocal 残留
function walk(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const fp = path.join(d, f.name);
    if (f.isDirectory()) walk(fp);
    else if (/\.(ts|tsx)$/.test(f.name)) {
      let c = fs.readFileSync(fp, 'utf8');
      const b = c;
      c = c.split('window.readLocal(').join('readLocal(').split('window.writeLocal(').join('writeLocal(').split('window.removeLocal(').join('removeLocal(');
      if (c !== b) { fs.writeFileSync(fp, c, 'utf8'); n++; }
    }
  }
}
import('node:path').then(({ default: path }) => { walk(base); console.log('fixed:', n); });
