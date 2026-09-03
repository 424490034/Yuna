// Async 迁移 — localStore import 按需修剪
import fs from 'node:fs';
import path from 'node:path';

const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const files = [];
(function walk(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const fp = path.join(dir, f.name);
    if (f.isDirectory()) walk(fp);
    else if ((f.name.endsWith('.ts') || f.name.endsWith('.tsx')) && f.name !== 'localStore.ts') files.push(fp);
  }
})(base);

let n = 0;
for (const fp of files) {
  let c = fs.readFileSync(fp, 'utf8');
  const m = c.match(/import \{ readLocal, writeLocal, removeLocal \} from '([^']+)';/);
  if (!m) continue;
  const body = c.slice(c.indexOf(m[0]) + m[0].length);
  const used = ['readLocal', 'writeLocal', 'removeLocal'].filter((k) => new RegExp(`\\b${k}\\b`).test(body));
  if (used.length === 0) {
    c = c.replace(m[0] + '\n', '').replace(m[0], '');
  } else {
    const imp = `import { ${used.join(', ')} } from '${m[1]}';`;
    c = c.replace(m[0], imp);
  }
  fs.writeFileSync(fp, c, 'utf8');
  n++;
}
console.log('trimmed:', n);
