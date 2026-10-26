// 引入文件系统能力
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入 TypeScript AST 解析能力
import ts from 'typescript';
// 面板依赖条目（对外接口，字段语义固定）
export interface PanelImportEntry {
  // 相对仓库根、正斜杠分隔
  file: string;
  // 解析后的相对 import 目标；外部包保留包名
  imports: string[];
  // 'css-import' | 'top-level-document' | 'top-level-window' | 'top-level-exec'
  sideEffects: string[];
  // useXxxContext( 调用的 context 标识（去重）
  contexts: string[];
}
// 带行号与外部包明细的报告条目
export type PanelImportDetail = PanelImportEntry & {
  // 副作用类型与行号
  sideEffectLocations: { type: string; line: number }[];
  // 直接导入的外部包名
  externalPackages: string[];
};
// 默认递归文件上限
export const DEFAULT_MAX_FILES = 2000;
// 本地解析候选后缀顺序
const CANDIDATES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
// 可递归扩展名
const RECURSIVE = new Set(['.ts', '.tsx']);
// 报告输出路径
const REPORT_PATH = 'docs/ai-yuna-replacement/panel-import-closure.md';
// 面板入口路径
const PANEL_ENTRY = 'src/renderer/packages/ide/src/features/yuna/components/panel/AgentChatPanel.tsx';
// 读取字符串字面量文本
function literalText(node: ts.Node | undefined): string | null {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}
// 向上查找 package.json 所在目录作为仓库根
function findRoot(entryAbs: string): string {
  // 从入口目录逐级向上
  let dir = path.dirname(entryAbs);
  for (;;) {
    if (existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) return path.dirname(entryAbs);
    dir = parent;
  }
}
// 收集静态导入、导出转发、动态 import 与 require 说明符
function collectSpecifiers(sourceFile: ts.SourceFile): { spec: string; line: number }[] {
  // 收集结果
  const result: { spec: string; line: number }[] = [];
  // 递归访问全部节点（动态 import 可能位于函数体）
  const visit = (node: ts.Node): void => {
    let spec: string | null = null;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = literalText(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) spec = literalText(node.moduleReference.expression);
    else if (ts.isCallExpression(node)) {
      const load = node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      if (load) spec = literalText(node.arguments[0]);
    }
    if (spec) result.push({ spec, line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1 });
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return result;
}
// 收集顶层副作用（不进入函数体）
function collectTopLevelEffects(sourceFile: ts.SourceFile): { type: string; line: number }[] {
  // 已记录位置与结果
  const seen = new Set<string>();
  const result: { type: string; line: number }[] = [];
  // 记录一条副作用（同类型同行去重）
  const add = (type: string, line: number): void => {
    if (!seen.has(`${type}:${line}`)) {
      seen.add(`${type}:${line}`);
      result.push({ type, line });
    }
  };
  // 顶层递归，遇函数即止
  const visit = (node: ts.Node): void => {
    if (ts.isFunctionLike(node)) return;
    const line = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      if (node.expression.text === 'document') add('top-level-document', line);
      if (node.expression.text === 'window') add('top-level-window', line);
    }
    const load = ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'));
    if (ts.isCallExpression(node) && !load) add('top-level-exec', line);
    ts.forEachChild(node, visit);
  };
  for (const statement of sourceFile.statements) visit(statement);
  return result;
}
// 收集名称模式命中或来自 context 模块的 hook 调用
function collectContexts(sourceFile: ts.SourceFile): string[] {
  // context 模块导入名与命中集合
  const bindings = new Set<string>();
  const names = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement) || !/context/i.test(literalText(statement.moduleSpecifier) ?? '')) continue;
    const named = statement.importClause?.namedBindings;
    if (named && ts.isNamedImports(named)) for (const element of named.elements) if (/^use/.test(element.name.text)) bindings.add(element.name.text);
  }
  // 递归访问全部节点
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (/^use[A-Za-z0-9_]+Context$/.test(name) || bindings.has(name)) names.add(name);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...names].sort();
}
// 解析单个文件，返回条目与本地递归目标
function analyzeFile(absPath: string, root: string): { detail: PanelImportDetail; localFiles: string[] } {
  // 源码与 AST
  const source = readFileSync(absPath, 'utf8');
  const sourceFile = ts.createSourceFile(absPath, source, ts.ScriptTarget.Latest, true, absPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  // imports、外部包、副作用与递归目标
  const imports: string[] = [], externalPackages: string[] = [], sideEffectLocations: { type: string; line: number }[] = [], localFiles: string[] = [];
  // 逐个说明符解析
  for (const item of collectSpecifiers(sourceFile)) {
    if (item.spec.split('?')[0]?.endsWith('.css')) sideEffectLocations.push({ type: 'css-import', line: item.line });
    if (item.spec !== '.' && item.spec !== '..' && !/^\.\.?\//.test(item.spec) && !item.spec.startsWith('@/')) {
      if (!imports.includes(item.spec)) imports.push(item.spec);
      const parts = item.spec.split('/');
      const pkg = item.spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? item.spec;
      if (!externalPackages.includes(pkg)) externalPackages.push(pkg);
      continue;
    }
    const base = item.spec.startsWith('@/') ? path.join(root, 'src', item.spec.slice(2)) : path.resolve(path.dirname(absPath), item.spec);
    const resolved = CANDIDATES.map((suffix) => `${base}${suffix}`).find((candidate) => existsSync(candidate) && statSync(candidate).isFile()) ?? null;
    const rel = path.relative(root, resolved ?? base).split(path.sep).join('/');
    if (!imports.includes(rel)) imports.push(rel);
    if (resolved && RECURSIVE.has(path.extname(resolved))) localFiles.push(resolved);
  }
  // 合并顶层副作用
  sideEffectLocations.push(...collectTopLevelEffects(sourceFile));
  const detail: PanelImportDetail = {
    file: path.relative(root, absPath).split(path.sep).join('/'),
    imports,
    sideEffects: [...new Set(sideEffectLocations.map((item) => item.type))],
    contexts: collectContexts(sourceFile),
    sideEffectLocations,
    externalPackages,
  };
  return { detail, localFiles };
}
// 带明细的闭包扫描
export function scanWithDetails(entry: string, options?: { maxFiles?: number }): PanelImportDetail[] {
  // 归一化上限、入口绝对路径与仓库根
  const maxFiles = Math.max(1, Math.floor(options?.maxFiles ?? DEFAULT_MAX_FILES));
  const entryAbs = path.resolve(entry), root = findRoot(entryAbs);
  // 已访问集合与结果
  const visited = new Set<string>(), details: PanelImportDetail[] = [];
  // 深度优先递归
  const visit = (absPath: string): void => {
    if (details.length >= maxFiles || visited.has(absPath)) return;
    visited.add(absPath);
    const analysis = analyzeFile(absPath, root);
    details.push(analysis.detail);
    for (const file of analysis.localFiles) visit(file);
  };
  visit(entryAbs);
  return details;
}
// 对外扫描接口（仅返回固定字段）
export function scan(entry: string, options?: { maxFiles?: number }): PanelImportEntry[] {
  return scanWithDetails(entry, options).map(({ file, imports, sideEffects, contexts }) => ({ file, imports, sideEffects, contexts }));
}
// 渲染面板 import 闭包报告
export function renderPanelImportReport(details: PanelImportDetail[], maxFiles: number): string {
  // CSS 导入、顶层副作用位置与文件数
  const css = details.flatMap((entry) => entry.sideEffectLocations.filter((item) => item.type === 'css-import').map((item) => `${entry.file}:${item.line}`));
  const tops = details.flatMap((entry) => entry.sideEffectLocations.filter((item) => item.type !== 'css-import').map((item) => ({ file: entry.file, ...item })));
  const topFiles = new Set(tops.map((item) => item.file));
  // 外部包与 context 聚合
  const ext = new Map<string, number>();
  const ctx = new Map<string, string[]>();
  for (const entry of details) {
    for (const pkg of entry.externalPackages) ext.set(pkg, (ext.get(pkg) ?? 0) + 1);
    for (const name of entry.contexts) ctx.set(name, [...(ctx.get(name) ?? []), entry.file]);
  }
  // 一致性、截断与 Top 20
  const consistent = css.length === 0 && topFiles.size === 0, truncated = details.length >= maxFiles;
  const topExt = [...ext.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 20);
  // 各段表格
  const topRows = tops.length === 0 ? ['无顶层副作用。'] : ['| 文件 | 类型 | 行号 |', '| --- | --- | --- |', ...tops.map((item) => `| \`${item.file}\` | ${item.type} | ${item.line} |`)];
  const ctxRows = ctx.size === 0 ? ['无 context hook 调用。'] : ['| Context | 调用文件 |', '| --- | --- |', ...[...ctx.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([name, files]) => `| \`${name}\` | ${files.map((file) => `\`${file}\``).join('<br>')} |`)];
  const extRows = topExt.length === 0 ? ['无外部依赖。'] : ['| 包名 | 直接导入文件数 |', '| --- | --- |', ...topExt.map(([name, count]) => `| \`${name}\` | ${count} |`)];
  // 结论段
  const conclusion = consistent
    ? '结论：与 design.md §9.3 一致——面板 import 闭包内未发现 CSS 自 import，也未发现模块级顶层副作用。'
    : `结论：与 design.md §9.3 不一致——发现 CSS 自 import ${css.length} 处、顶层副作用文件 ${topFiles.size} 个，需按第 2、3 节清单在适配层或迁移阶段处理。`;
  return [
    '# 面板 import 闭包与 shell 依赖盘点',
    '',
    `> 生成命令：\`pnpm exec tsx scripts/ai-retirement/scanPanelImports.ts\`（入口 \`${PANEL_ENTRY}\`）`,
    '',
    '## 1. 概览',
    '',
    '| 指标 | 数值 |',
    '| --- | --- |',
    `| 闭包文件数 | ${details.length} |`,
    `| CSS import 数 | ${css.length} |`,
    `| 顶层副作用文件数（不含 css-import） | ${topFiles.size} |`,
    `| 外部包数 | ${ext.size} |`,
    `| 递归上限 | ${maxFiles}（${truncated ? '已达上限，可能截断' : '未截断'}） |`,
    '',
    '## 2. CSS 自 import 清单',
    '',
    ...(css.length === 0 ? ['无 CSS 自 import。'] : css.map((item) => `- \`${item}\``)),
    '',
    '## 3. 顶层副作用清单',
    '',
    ...topRows,
    '',
    '## 4. Context 依赖聚合',
    '',
    ...ctxRows,
    '',
    '## 5. 外部依赖 Top 20',
    '',
    ...extRows,
    '',
    '## 6. 结论',
    '',
    conclusion,
    '',
    `Context 依赖共 ${ctx.size} 项；若包含 \`appShellContexts\` 系列，需在适配层以 props / 默认值补位。`,
    '',
  ].join('\n');
}
// 执行扫描并写出报告
function main(): void {
  // 仓库根、扫描结果与报告路径
  const root = path.resolve(__dirname, '..', '..');
  const details = scanWithDetails(PANEL_ENTRY, { maxFiles: DEFAULT_MAX_FILES });
  const output = path.join(root, REPORT_PATH);
  // 确保目录并写出
  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, renderPanelImportReport(details, DEFAULT_MAX_FILES), 'utf8');
  // 控制台摘要
  console.log(`面板 import 闭包：文件数=${details.length}，报告=${REPORT_PATH}`);
}
// 仅在直接执行时启动 CLI
if (require.main === module) main();
