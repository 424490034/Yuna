// 阶段 B 补充：yuna 迁移测试中 mock 的共享基础设施模块（setupAxios / request / consts 等）
// 在包内有一份 vendor 镜像副本，需要把 jest.mock 指向镜像副本才能拦截到包代码的调用
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const ROOT = process.env.AGENT_CHAT_ROOT ? path.resolve(process.env.AGENT_CHAT_ROOT) : process.cwd();
const SRC = path.join(ROOT, 'src');
const PKG_SRC = path.join(SRC, 'renderer/packages/agent-chat/src');
const YUNA = path.join(SRC, 'renderer/packages/ide/src/features/yuna');

// 解析文件路径
function resolveFile(base) {
  if (fs.existsSync(base) && fs.statSync(base).isFile()) return base;
  for (const ext of ['.ts', '.tsx', '.js', '.jsx', '.d.ts']) {
    if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return base + ext;
  }
  for (const ext of ['.ts', '.tsx', '.js', '.jsx']) {
    const idx = path.join(base, 'index' + ext);
    if (fs.existsSync(idx)) return idx;
  }
  return null;
}

// 旧共享文件 → 包内 vendor 镜像
const alias = new Map();
const vendorRoot = path.join(PKG_SRC, 'vendor');
const walkVendor = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      walkVendor(p);
      continue;
    }
    if (!/\.(ts|tsx)$/.test(e.name)) continue;
    const old = path.join(SRC, path.relative(vendorRoot, p));
    if (fs.existsSync(old)) alias.set(old, p);
  }
};
walkVendor(vendorRoot);
console.log('vendor 别名数:', alias.size);

// 收集 yuna 下的测试文件
const tests = [];
const walkTests = (dir) => {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkTests(p);
    else if (/\.test\.tsx?$/.test(e.name)) tests.push(p);
  }
};
walkTests(YUNA);

const MOCK_API = /^(mock|doMock|unmock|dontMock|requireActual|requireMock|setMock)$/;

// 改写单个测试文件中的 jest.mock 路径
function rewriteMocks(code, file) {
  const sf = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const edits = [];
  const handle = (lit) => {
    if (!ts.isStringLiteral(lit)) return;
    const spec = lit.text;
    if (!spec.startsWith('.')) return;
    const oldTarget = resolveFile(path.resolve(path.dirname(file), spec));
    const newTarget = oldTarget && alias.get(oldTarget);
    if (!newTarget) return;
    let rel = path.relative(path.dirname(file), newTarget).replaceAll(path.sep, '/');
    rel = rel.replace(/\.(d\.ts|tsx?)$/, '').replace(/\/index$/, '');
    if (!rel.startsWith('.')) rel = './' + rel;
    if (rel === spec) return;
    edits.push({ start: lit.getStart(sf) + 1, end: lit.getEnd(sf) - 1, text: rel });
  };
  const visit = (node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier) handle(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      handle(node.argument.literal);
    } else if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === 'jest' &&
      MOCK_API.test(node.expression.name.text)
    ) {
      handle(node.arguments[0]);
    } else if (
      ts.isCallExpression(node) &&
      ((ts.isIdentifier(node.expression) && node.expression.text === 'require') ||
        node.expression.kind === ts.SyntaxKind.ImportKeyword)
    ) {
      handle(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (!edits.length) return code;
  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

let changed = 0;
for (const file of tests) {
  const code = fs.readFileSync(file, 'utf8');
  const next = rewriteMocks(code, file);
  if (next !== code) {
    fs.writeFileSync(file, next, 'utf8');
    changed += 1;
  }
}
console.log('测试文件数:', tests.length, '改写:', changed);
