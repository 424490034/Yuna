/** 清理历史实机验证残留（技能目录 + 受管产物 + 记忆条目） */
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

/** 待清理的根（历次验证可能落入的目录） */
const roots = [
  path.resolve('.'), 
  path.join(os.homedir(), 'Documents', 'yuna工作区'),
  'C:\\Users\\徐立\\AppData\\Local\\Temp\\yuna-cdp-id6\\main',
  'C:\\Users\\徐立\\AppData\\Local\\Temp\\yuna-cdp-id5\\main',
  'C:\\Users\\徐立\\AppData\\Local\\Temp\\yuna-cdp-id7\\main',
];

/** 递归删除匹配前缀的目录 */
function cleanDir(parent, prefix) {
  if (!fs.existsSync(parent)) return [];
  const removed = [];
  for (const name of fs.readdirSync(parent)) {
    if (!name.startsWith(prefix)) continue;
    const full = path.join(parent, name);
    try {
      fs.rmSync(full, { recursive: true, force: true });
      removed.push(full);
    } catch {
      /* 忽略 */
    }
  }
  return removed;
}

let total = 0;
for (const root of roots) {
  const targets = [
    path.join(root, '.yuna', 'skills'),
    path.join(root, '.yuna', 'managed-skills'),
    path.join(root, '.yuna', 'memory', 'autolearn'),
  ];
  for (const dir of targets) {
    const removed = cleanDir(dir, 'e2e-');
    const removedAuto = cleanDir(dir, 'auto-learn-e2e');
    const removedAuto2 = cleanDir(dir, 'auto-learn-skill-e2e');
    const all = [...removed, ...removedAuto, ...removedAuto2];
    if (all.length > 0) {
      total += all.length;
      console.log(`[${root}] ${dir}`);
      all.forEach((p) => console.log('  removed ' + path.relative(root, p)));
    }
  }
}
console.log(`TOTAL_REMOVED=${total}`);
