// 阶段 B：把 IDE 与主窗口对已迁入 agent-chat 包的 yuna 文件的 import 改指到新包
// 用法：node scripts/agent-chat/rewrite-ide-imports.mjs [--dry]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// 仓库根目录
const ROOT = process.env.AGENT_CHAT_ROOT
  ? path.resolve(process.env.AGENT_CHAT_ROOT)
  : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// 源码根
const SRC = path.join(ROOT, 'src');
// yuna 特征目录（旧）
const YUNA = path.join(SRC, 'renderer/packages/ide/src/features/yuna');
// 主窗口嵌入运行时目录（旧）
const YUNA_PANEL = path.join(SRC, 'renderer/src/features/ai/yunaPanel');
// 新包源码根
const PKG_SRC = path.join(SRC, 'renderer/packages/agent-chat/src');
// dry 模式：只统计不改写
const DRY = process.argv.includes('--dry');

// 解析文件路径（支持省略扩展名与 index）
function resolveFile(base) {
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.d.ts']) {
    if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return base + ext;
  }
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

// 遍历新包源码，找到与旧文件对应的文件：旧路径 → 新路径
const moved = new Map();
const walkPkg = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      walkPkg(p);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(e.name)) continue;
    const rel = path.relative(PKG_SRC, p).replaceAll(path.sep, '/');
    // 仅处理真正从 IDE yuna 迁走并会删除的文件；vendor / runtime 副本保留原位置不动
    if (rel.startsWith('runtime/') || rel.startsWith('vendor/')) continue;
    if (/^(types\/surface|runtime\/(surfaces|envelopeShell|useAgentChatRuntime)|theme\/|widget\/|index\.ts$|__tests__|runtime\/__tests__)/.test(rel)) continue;
    const candidates = [path.join(YUNA, rel)];
    for (const c of candidates) {
      if (fs.existsSync(c)) {
        moved.set(c, p);
        break;
      }
    }
  }
};
walkPkg(PKG_SRC);
console.log('已迁走文件映射数:', moved.size);

// 收集需改写的目标文件（IDE 与主窗口全部 .ts/.tsx，排除新包自身）
const candidates = [];
const walkTargets = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (p === path.join(SRC, 'renderer/packages/agent-chat')) continue;
      walkTargets(p);
      continue;
    }
    if (/\.(ts|tsx)$/.test(e.name)) candidates.push(p);
  }
};
walkTargets(SRC);

// 计算从 from 文件到新包目标的相对说明符
function newSpecifier(fromFile, toFile) {
  let rel = path.relative(path.dirname(fromFile), toFile).replaceAll(path.sep, '/');
  rel = rel.replace(/\.(d\.ts|tsx?)$/, '');
  rel = rel.replace(/\/index$/, '');
  if (!rel.startsWith('.')) rel = './' + rel;
  return rel;
}

// 与 copy-closure 相同的说明符改写器
function rewriteSpecifiers(code, file) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edits = [];
  const handle = (lit) => {
    if (!ts.isStringLiteral(lit)) return;
    const spec = lit.text;
    if (!spec.startsWith('.')) return;
    const oldTarget = resolveFile(path.resolve(path.dirname(file), spec));
    const newTarget = oldTarget && moved.get(oldTarget);
    if (!newTarget) return;
    const replacement = newSpecifier(file, newTarget);
    if (replacement === spec) return;
    edits.push({ start: lit.getStart(sf) + 1, end: lit.getEnd(sf) - 2 + 1, text: replacement });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) handle(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      handle(node.argument.literal);
    } else if (ts.isCallExpression(node)) {
      const isRequire = ts.isIdentifier(node.expression) && node.expression.text === 'require';
      const isImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (isRequire || isImport) handle(node.arguments[0]);
      // jest.mock / jest.doMock / jest.unmock / jest.requireActual 等以字符串字面量指向模块
      if (
        ts.isPropertyAccessExpression(node.expression) &&
        ts.isIdentifier(node.expression.expression) &&
        node.expression.expression.text === 'jest' &&
        /^(mock|doMock|unmock|dontMock|requireActual|requireMock|setMock)$/.test(node.expression.name.text)
      ) {
        handle(node.arguments[0]);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) return { code, edits: 0 };
  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return { code: out, edits: edits.length };
}

// 逐文件改写
let changedFiles = 0;
let totalEdits = 0;
for (const file of candidates) {
  const code = fs.readFileSync(file, 'utf8');
  const { code: next, edits } = rewriteSpecifiers(code, file);
  if (edits > 0) {
    changedFiles += 1;
    totalEdits += edits;
    if (!DRY) fs.writeFileSync(file, next, 'utf8');
  }
}
console.log(DRY ? '[dry] ' : '', '改写文件数:', changedFiles, '替换数:', totalEdits);
