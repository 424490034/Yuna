// Async 迁移 — 最终收尾修复
import fs from 'node:fs';

const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const fixes = [
  // window.readLocal 残留归一（localStore 脚本旧 bug 产物）
  ['components/sidebar/AgentRightSidebar.tsx', 'window.readLocal(', 'readLocal('],
  ['components/sidebar/AgentRightSidebar.tsx', 'window.writeLocal(', 'writeLocal('],
  // terminalSettings：模板串内多余转义
  ['components/editor/terminalShared/terminalSettings.ts', "`'\\\"'\\\"'`", "`'\"'\"'`"],
  // teamWorkflowText：字符类内多余转义
  ['utils/teamWorkflowText.ts', '/^[\\s]*\\[{/', '/^[\\s]*[[{]/'],
  // agentSegmentDebug：store 包无需存在性检查
  ['utils/agentSegmentDebug.ts', "typeof localStorage !== 'undefined' && readLocal(STORAGE_KEY) === '1'", "readLocal(STORAGE_KEY) === '1'"],
];
let n = 0;
for (const [rel, a, b] of fixes) {
  const fp = `${base}/${rel}`;
  const c = fs.readFileSync(fp, 'utf8');
  if (c.includes(a)) {
    fs.writeFileSync(fp, c.split(a).join(b), 'utf8');
    n++;
  } else {
    console.log('not found in', rel, JSON.stringify(a.slice(0, 40)));
  }
}
console.log('fixed:', n);
