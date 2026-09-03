// 迁移 AgentBrowserWindowSurface.tsx：导入改写 + localStorage 替换
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const src = 'd:/code/Async/src/AgentBrowserWindowSurface.tsx';
const dst = 'src/renderer/packages/ide/src/features/async/components/AgentBrowserWindowSurface.tsx';

let c = readFileSync(src, 'utf8');

// 导入改写（源在 Async src/ 根 → 目标 features/async/components/）
const IMPORT_MAP = [
  [/from '\.\/browserFingerprintStealth\.js'/g, "from '../utils/browserFingerprintStealth'"],
  [/from '\.\/browserHookScript\.js'/g, "from '../utils/browserHookScript'"],
  [/from '\.\.\/main-src\/browser\/browserFingerprintNormalize\.js'/g, "from '../utils/browserFingerprintNormalize'"],
  [/from '\.\.\/main-src\/browser\/googleLoginHosts\.js'/g, "from '../utils/googleLoginHosts'"],
  [/from '\.\.\/main-src\/browser\/humanCursor\.js'/g, "from '../utils/humanCursor'"],
  [/from '\.\/icons'/g, "from './common/icons'"],
  [/from '\.\/i18n'/g, "from '../i18n'"],
  [/from '\.\/app\/appShellContexts'/g, "from './shell/appShellContexts'"],
  [/from '\.\/bootSplash'/g, "from '../utils/bootSplash'"],
  [/from '\.\/browserSidebarConfig'/g, "from '../utils/browserSidebarConfig'"],
];
for (const [re, to] of IMPORT_MAP) c = c.replace(re, to);

// localStorage → localStore
c = c.replace(/window\.localStorage\.getItem\(/g, 'readLocal(');
c = c.replace(/window\.localStorage\.setItem\(/g, 'writeLocal(');
c = c.replace(/window\.localStorage\.removeItem\(/g, 'removeLocal(');

// 插入 localStore import（按实际使用裁剪）
if (!c.includes("from '../utils/localStore'")) {
  const used = [];
  if (/readLocal\(/.test(c)) used.push('readLocal');
  if (/writeLocal\(/.test(c)) used.push('writeLocal');
  if (/removeLocal\(/.test(c)) used.push('removeLocal');
  if (used.length) {
    const idx = c.search(/^import /m);
    c = c.slice(0, idx) + `import { ${used.join(', ')} } from '../utils/localStore';\n` + c.slice(idx);
  }
}

mkdirSync(join(dst, '..'), { recursive: true });
writeFileSync(dst, c, 'utf8');
console.log('AgentBrowserWindowSurface.tsx migrated, lines:', c.split('\n').length);
