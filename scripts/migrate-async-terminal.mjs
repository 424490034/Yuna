// async-terminal-window 迁移脚本：复制 terminalWindow/ 18 文件 + 导入改写 + localStorage 替换
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';

const SRC = 'd:/code/Async/src/terminalWindow';
const DST = 'src/renderer/packages/ide/src/features/async/components/terminalWindow';

// 显式文件清单（排除 *.test.ts）
const FILES = [
  'TerminalAuthPromptModal.tsx',
  'terminalHotkeyDefaults.ts',
  'terminalHotkeyDispatch.ts',
  'TerminalHotkeyInputModal.tsx',
  'terminalHotkeyMatcher.ts',
  'terminalHotkeyPlatform.ts',
  'TerminalHotkeysSettingsStage.tsx',
  'terminalHotkeyUtil.ts',
  'terminalHotkeyXtermInstall.ts',
  'terminalNoticeToast.ts',
  'TerminalPortsPanel.tsx',
  'TerminalProfileSelectorModal.tsx',
  'terminalProfileSelectorRecents.ts',
  'terminalRuntime.ts',
  'terminalSettings.ts',
  'TerminalSettingsPanel.tsx',
  'TerminalSftpPanel.tsx',
  'TerminalStartPage.tsx',
];

// 相对导入改写映射（terminalWindow/* 位于 components/ 下一级）
const IMPORT_MAP = [
  [/from '\.\.\/i18n'/g, "from '../../i18n'"],
  [/from '\.\.\/icons'/g, "from '../common/icons'"],
  [/from '\.\.\/VoidSelect'/g, "from '../common/VoidSelect'"],
  [/from '\.\.\/BrandLogo'/g, "from '../common/BrandLogo'"],
  [/from '\.\.\/fileTypeIcons'/g, "from '../common/fileTypeIcons'"],
];

// localStorage → localStore 替换
const LS_RULES = [
  [/window\.localStorage\.getItem\(/g, 'readLocal('],
  [/localStorage\.getItem\(/g, 'readLocal('],
  [/window\.localStorage\.setItem\(/g, 'writeLocal('],
  [/localStorage\.setItem\(/g, 'writeLocal('],
  [/window\.localStorage\.removeItem\(/g, 'removeLocal('],
  [/localStorage\.removeItem\(/g, 'removeLocal('],
];

mkdirSync(DST, { recursive: true });
let ok = 0;
for (const f of FILES) {
  const src = join(SRC, f);
  if (!existsSync(src)) { console.error(`MISSING SRC: ${f}`); continue; }
  let c = readFileSync(src, 'utf8');
  for (const [re, to] of IMPORT_MAP) c = c.replace(re, to);
  // localStorage 替换（仅当发生替换时插入 import）
  let changed = false;
  for (const [re, to] of LS_RULES) {
    if (re.test(c)) { c = c.replace(re, to); changed = true; }
  }
  if (changed && !c.includes("from '../../utils/localStore'")) {
    // 在第一个 import 之前插入 localStore import
    const idx = c.search(/^import /m);
    const imp = "import { readLocal, writeLocal, removeLocal } from '../../utils/localStore';\n";
    // 按实际用到的方法裁剪 import
    const used = [];
    if (/readLocal\(/.test(c)) used.push('readLocal');
    if (/writeLocal\(/.test(c)) used.push('writeLocal');
    if (/removeLocal\(/.test(c)) used.push('removeLocal');
    c = c.slice(0, idx) + `import { ${used.join(', ')} } from '../../utils/localStore';\n` + c.slice(idx);
  }
  const dst = join(DST, f);
  mkdirSync(dirname(dst), { recursive: true });
  writeFileSync(dst, c, 'utf8');
  ok++;
}
console.log(`copied ${ok}/${FILES.length} files`);
