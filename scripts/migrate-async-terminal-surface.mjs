// 迁移 TerminalWindowSurface.tsx：导入改写 + localStorage 替换
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const src = 'd:/code/Async/src/TerminalWindowSurface.tsx';
const dst = 'src/renderer/packages/ide/src/features/async/components/TerminalWindowSurface.tsx';

let c = readFileSync(src, 'utf8');

// 相对导入改写（源在 src/ 根 → 目标在 features/async/components/）
c = c.replace(/from '\.\/i18n'/g, "from '../i18n'");
c = c.replace(/from '\.\/icons'/g, "from './common/icons'");
// './terminalWindow/X' 目标同目录不变

// localStorage → localStore
c = c.replace(/window\.localStorage\.getItem\(/g, 'readLocal(');
c = c.replace(/window\.localStorage\.setItem\(/g, 'writeLocal(');
c = c.replace(/window\.localStorage\.removeItem\(/g, 'removeLocal(');

// 插入 localStore import（在第一个 import 之前，按实际使用裁剪）
if (!c.includes("from '../../utils/localStore'")) {
  const used = [];
  if (/readLocal\(/.test(c)) used.push('readLocal');
  if (/writeLocal\(/.test(c)) used.push('writeLocal');
  if (/removeLocal\(/.test(c)) used.push('removeLocal');
  const idx = c.search(/^import /m);
  const imp = `import { ${used.join(', ')} } from '../../utils/localStore';\n`;
  c = c.slice(0, idx) + imp + c.slice(idx);
}

mkdirSync(join(dst, '..'), { recursive: true });
writeFileSync(dst, c, 'utf8');
console.log('TerminalWindowSurface.tsx migrated');
