// 验证 hooks 两文件编码与路径修复
import fs from 'node:fs';
const base = 'src/renderer/packages/ide/src/features/async';
for (const f of ['hooks/useAgentLeftSidebarProps.ts', 'hooks/useSettings.ts']) {
  const c = fs.readFileSync(`${base}/${f}`, 'utf8');
  const bad = /[\uFFFD]/.test(c) || c.includes('锟') || c.includes('婕') || c.includes('閸');
  console.log(f, 'suspicious:', bad, 'path ok:', c.includes("from '../types/settingsNav'"));
}
