// 将 yuna 对话面板 import 闭包复制到 agent-chat 包，并重写相对 import 路径
// 用法：node scripts/agent-chat/copy-closure.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// 仓库根目录（脚本位于 <root>/scripts/agent-chat/）；可用环境变量覆盖，便于从主仓驱动
const ROOT = process.env.AGENT_CHAT_ROOT
  ? path.resolve(process.env.AGENT_CHAT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// 源码根
const SRC = path.join(ROOT, 'src');
// yuna 特征目录
const YUNA = path.join(SRC, 'renderer/packages/ide/src/features/yuna');
// 新包根
const PKG = path.join(SRC, 'renderer/packages/agent-chat');
// 新包源码根
const PKG_SRC = path.join(PKG, 'src');

// 主窗口侧已存在的嵌入运行时（迁移为新包 runtime 的起点）
const YUNA_PANEL = path.join(SRC, 'renderer/src/features/ai/yunaPanel');

// 需要扫描闭包的入口（闭包内所有相对 import 都会被追踪）
const ENTRIES = [
  path.join(YUNA, 'components/panel/AgentChatPanel.tsx'),
  path.join(YUNA, 'panelEntry.ts'),
  path.join(YUNA, 'hooks/useAgentChatPanelProps.ts'),
  path.join(YUNA, 'hooks/useAgentLeftSidebarProps.ts'),
  path.join(YUNA, 'hooks/useAgentRightSidebarProps.ts'),
  path.join(YUNA, 'hooks/useAgentSession.ts'),
  path.join(YUNA, 'hooks/useSideConversations.ts'),
  path.join(YUNA, 'shell/platformYunaShell.ts'),
  ...fs.readdirSync(YUNA_PANEL)
    .filter((name) => /\.(ts|tsx)$/.test(name) && !name.includes('.test.'))
    .map((name) => path.join(YUNA_PANEL, name)),
];

// 解析扩展名：先精确文件，再补常见后缀
function resolveFile(base) {
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.d.ts', '.css', '.json']) {
    if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return base + ext;
  }
  // TypeScript ESM 写法：import './x.js' 实际指向 ./x.ts
  if (/\.js$/.test(base)) {
    for (const ext of ['.ts', '.tsx', '.d.ts']) {
      const mapped = base.slice(0, -3) + ext;
      if (fs.existsSync(mapped)) return mapped;
    }
  }
  for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
    const idx = path.join(base, 'index' + ext);
    if (fs.existsSync(idx)) return idx;
  }
  return null;
}

// 提取源码中模块说明符（import/export/require/动态 import）及其字面量文本
function collectSpecifiers(file) {
  // CSS/JSON 等非脚本文件不做语法解析
  if (!/\.(ts|tsx|js|jsx|mjs|cjs)$/.test(file)) return [];
  const code = fs.readFileSync(file, 'utf8');
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const out = [];
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec)) out.push(spec.text);
    } else if (ts.isCallExpression(node)) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const first = node.arguments[0];
      if ((isRequire || isImport) && first && ts.isStringLiteral(first)) out.push(first.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return [...new Set(out)];
}

// 计算闭包（只跟踪相对路径）
const visited = new Set();
const queue = [...ENTRIES];
while (queue.length) {
  const file = queue.shift();
  if (visited.has(file)) continue;
  visited.add(file);
  for (const spec of collectSpecifiers(file)) {
    if (!spec.startsWith('.')) continue;
    const target = resolveFile(path.resolve(path.dirname(file), spec));
    if (target && !visited.has(target)) queue.push(target);
  }
}
console.log('闭包文件数:', visited.size);

// 映射：旧绝对路径 → 新绝对路径
function mapNewPath(oldAbs) {
  const rel = path.relative(YUNA, oldAbs);
  if (!rel.startsWith('..')) return path.join(PKG_SRC, rel);
  // 主窗口嵌入运行时整体迁入 runtime 目录
  const relPanel = path.relative(YUNA_PANEL, oldAbs);
  if (!relPanel.startsWith('..')) return path.join(PKG_SRC, 'runtime', relPanel);
  // yuna 之外的文件按 src 下相对路径放入 vendor
  const relSrc = path.relative(SRC, oldAbs);
  return path.join(PKG_SRC, 'vendor', relSrc);
}

const map = new Map();
for (const oldAbs of visited) map.set(oldAbs, mapNewPath(oldAbs));

// 计算新文件到新目标的相对说明符（去掉扩展名，index 目录保留）
function newSpecifier(fromNew, toNew) {
  let rel = path.relative(path.dirname(fromNew), toNew).replaceAll(path.sep, '/');
  rel = rel.replace(/\.(d\.ts|tsx?|jsx?)$/, '');
  rel = rel.replace(/\/index$/, '');
  if (!rel.startsWith('.')) rel = './' + rel;
  return rel;
}

// 重写说明符文本：基于 AST 定位字符串字面量的起止位置
function rewriteSpecifiers(code, file, fromNew) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edits = [];
  const handle = (lit) => {
    if (!ts.isStringLiteral(lit)) return;
    const spec = lit.text;
    if (!spec.startsWith('.')) return;
    const oldTarget = resolveFile(path.resolve(path.dirname(file), spec));
    const newTarget = oldTarget && map.get(oldTarget);
    if (!newTarget) return;
    const replacement = newSpecifier(fromNew, newTarget);
    if (replacement === spec) return;
    edits.push({ start: lit.getStart(sf) + 1, end: lit.getEnd(sf) - 1, text: replacement });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) handle(node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire || isImport) handle(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

let written = 0;
// 需要原样复制的样式源目录（作用域 CSS 由 vite 插件读取生成）
const COPY_DIRS = [[path.join(YUNA, 'styles'), path.join(PKG_SRC, 'styles')]];
for (const [fromDir, toDir] of COPY_DIRS) {
  if (!fs.existsSync(fromDir)) continue;
  for (const e of fs.readdirSync(fromDir, { withFileTypes: true })) {
    const srcPath = path.join(fromDir, e.name);
    if (!e.isFile() || !/\.(css|tsx?)$/.test(e.name)) continue;
    fs.mkdirSync(toDir, { recursive: true });
    fs.copyFileSync(srcPath, path.join(toDir, e.name));
    written += 1;
  }
}
for (const [oldAbs, newAbs] of map) {
  const code = fs.readFileSync(oldAbs, 'utf8');
  const rewritten = /\.(ts|tsx|js|jsx|mjs|cjs)$/.test(oldAbs)
    ? rewriteSpecifiers(code, oldAbs, newAbs)
    : code;
  fs.mkdirSync(path.dirname(newAbs), { recursive: true });
  fs.writeFileSync(newAbs, rewritten, 'utf8');
  written += 1;
}
console.log('已写出文件数:', written);
