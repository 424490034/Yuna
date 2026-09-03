// Async 迁移 — localStorage 调用替换为 localStore 包装
import fs from 'node:fs';
import path from 'node:path';

const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const skip = new Set(['utils/localStore.ts']);
const files = [];
function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, f.name);
    if (f.isDirectory()) walk(fp);
    else if ((f.name.endsWith('.ts') || f.name.endsWith('.tsx')) && f.name !== 'localStore.ts' && !f.name.includes('messages.')) files.push(fp);
  }
}
walk(base);

let changed = 0;
for (const fp of files) {
  let c = fs.readFileSync(fp, 'utf8');
  if (!c.includes('localStorage')) continue;
  const before = c;
  // info window.localStorage 前缀先归一
  c = c.split('window.localStorage.getItem(').join('readLocal(');
  c = c.split('window.localStorage.setItem(').join('writeLocal(');
  c = c.split('window.localStorage.removeItem(').join('removeLocal(');
  c = c.split('localStorage.getItem(').join('readLocal(');
  c = c.split('localStorage.setItem(').join('writeLocal(');
  c = c.split('localStorage.removeItem(').join('removeLocal(');
  c = c.split('localStorage.clear()').join('removeLocalAll()');
  // 兜底：残留直接访问
  if (c.includes('localStorage')) {
    console.log('MANUAL NEEDED:', path.relative(base, fp));
  }
  if (c !== before) {
    // 计算 import 相对路径
    const rel = path.relative(path.dirname(fp), path.join(base, 'utils', 'localStore.ts')).replace(/\\/g, '/');
    const importLine = `import { readLocal, writeLocal, removeLocal } from '${rel.startsWith('.') ? rel : './' + rel}';`;
    if (!c.includes("from '" + rel.replace(/^\.\//, '') + "'") && !c.includes('localStore')) {
      // 插入到首个 import 之前；无 import 文件则放最前
      const m = c.match(/^import /m);
      if (m) {
        c = c.slice(0, m.index) + importLine + '\n' + c.slice(m.index);
      } else {
        c = importLine + '\n' + c;
      }
    }
    fs.writeFileSync(fp, c, 'utf8');
    changed++;
  }
}
console.log('changed:', changed);
