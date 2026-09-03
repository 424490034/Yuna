// localStore import 去除 .ts 后缀
import fs from 'node:fs';
import path from 'node:path';
const base = 'src/renderer/packages/ide/src/features/async';
let n = 0;
(function w(d) {
  for (const f of fs.readdirSync(d, { withFileTypes: true })) {
    const fp = path.join(d, f.name);
    if (f.isDirectory()) w(fp);
    else if (/\.(ts|tsx)$/.test(f.name) && !f.name.includes('messages.')) {
      let c = fs.readFileSync(fp, 'utf8');
      const b = c;
      c = c.split("localStore.ts'").join("localStore'");
      if (c !== b) { fs.writeFileSync(fp, c, 'utf8'); n++; }
    }
  }
})(base);
console.log('fixed:', n);
