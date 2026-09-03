// Async 迁移 — 相对引用批量改写（Node 通用版，覆盖 components/hooks/utils/types）
import fs from 'node:fs';
import path from 'node:path';

const base = 'd:/code/me/yuan-platform/src/renderer/packages/ide/src/features/async';
const c = path.join(base, 'components');
const componentGroups = ['shell', 'panel', 'sidebar', 'editor', 'menus', 'common', 'settings'];
const allSubs = [...componentGroups, 'hooks', 'utils', 'types'];

// name -> 目标组
const nameGroup = new Map();
for (const g of componentGroups) {
  for (const f of fs.readdirSync(path.join(c, g))) {
    if (f.endsWith('.ts') || f.endsWith('.tsx')) nameGroup.set(path.basename(f, path.extname(f)), g);
  }
}
for (const f of fs.readdirSync(path.join(c, 'editor', 'terminalShared'))) {
  nameGroup.set(path.basename(f, path.extname(f)), 'terminalShared');
}
for (const f of fs.readdirSync(path.join(base, 'utils'))) {
  if (f.endsWith('.ts')) nameGroup.set(path.basename(f, '.ts'), 'utils');
}
for (const f of fs.readdirSync(path.join(base, 'types'))) {
  if (f.endsWith('.ts') || f.endsWith('.d.ts')) {
    if (f.endsWith('.d.ts')) continue;
    nameGroup.set(path.basename(f, '.ts'), 'types');
  }
}
for (const f of fs.readdirSync(path.join(base, 'hooks'))) {
  if (f.endsWith('.ts')) nameGroup.set(path.basename(f, '.ts'), 'hooks');
}
nameGroup.set('i18n', 'i18n');

// 计算名字相对 sub 的引用路径
function relPath(name, sub) {
  let g = nameGroup.get(name);
  if (!g) return null;
  let b = name;
  // info SettingsPage 双重身份：hooks 引类型契约，组件引本体
  if (name === 'SettingsPage') {
    return sub === 'hooks' ? '../../types/settingsNav' : '../settings/SettingsPage';
  }
  if (g === 'i18n') {
    if (componentGroups.includes(sub)) return '../../i18n';
    return '../i18n';
  }
  if (componentGroups.includes(g)) {
    return sub === g ? `./${b}` : (componentGroups.includes(sub) ? `../${g}/${b}` : `../components/${g}/${b}`);
  }
  if (g === 'terminalShared') {
    if (sub === 'editor') return `./terminalShared/${b}`;
    if (componentGroups.includes(sub)) return `../editor/terminalShared/${b}`;
    return `../components/editor/terminalShared/${b}`;
  }
  // utils/types/hooks 目标：components 组 → ../..；同级目录 → ../
  const prefix = componentGroups.includes(sub) ? '../..' : '..';
  return `${prefix}/${g}/${b}`;
}

const prefixes = ['./', '../', '../app/', './app/', '../terminalWindow/', './terminalWindow/', './hooks/', '../hooks/'];
const unresolved = new Map();
let changedCount = 0;

for (const sub of allSubs) {
  const dir = componentGroups.includes(sub) ? path.join(c, sub) : path.join(base, sub);
  for (const f of fs.readdirSync(dir)) {
    if (!f.endsWith('.ts') && !f.endsWith('.tsx')) continue;
    const fp = path.join(dir, f);
    let content = fs.readFileSync(fp, 'utf8');
    const before = content;
    for (const [name] of nameGroup) {
      const rel = relPath(name, sub);
      if (!rel) continue;
      if (name === 'i18n') {
        for (const p of ['./', '../', '../../']) {
          content = content.split(`from '${p}i18n'`).join(`from '${rel}'`);
        }
        continue;
      }
      for (const p of prefixes) {
        content = content.split(`from '${p}${name}'`).join(`from '${rel}'`);
      }
    }
    if (componentGroups.includes(sub)) {
      content = content.replace(/import '(\.\.\/|\.\.\/\.\.\/)?styles\/([^']+)';/g, "import '../../styles/$2';");
      content = content.replace(/import '\.\/index\.css';\r?\n/g, '');
      content = content.replace(/import '\.\.\/index\.css';\r?\n/g, '');
    }
    if (content !== before) {
      fs.writeFileSync(fp, content, 'utf8');
      changedCount++;
    }
    for (const m of content.matchAll(/from '(\.[^']+)'/g)) {
      const ref = m[1];
      if (ref.startsWith('../../')) continue;
      if (/^\.\/(shell|panel|sidebar|editor|menus|common|settings|terminalShared|hooks|utils|types)\//.test(ref)) continue;
      if (/^\.\.\/(shell|panel|sidebar|editor|menus|common|settings|i18n|components|hooks|utils|types)\//.test(ref)) continue;
      if (/^\.\/[^/.]+\.(ts|tsx|css)$/.test(ref)) continue; // 同目录文件引用
      if (/^\.\/[^/.]+$/.test(ref) && nameGroup.has(path.basename(ref))) continue;
      unresolved.set(`${sub}/${f}: ${ref}`, true);
    }
  }
}

console.log(`files changed: ${changedCount}`);
console.log('remaining suspicious refs:');
for (const k of unresolved.keys()) console.log(' ', k);
