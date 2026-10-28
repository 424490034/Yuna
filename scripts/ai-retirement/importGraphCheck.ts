// 引入文件系统能力
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入 TypeScript AST 解析能力
import ts from 'typescript';
// 引入默认保留清单
import { KEEP_LIST } from './keepList';
// 引入保留项类型
import type { KeepEntry } from './keepList';

// 保活校验结果
export interface KeepCheckResult {
  // 每个保留项的引用文件数
  keep: { id: string; refs: number }[];
  // 存在性缺失的保留项
  missing: { id: string; paths: string[] }[];
  // 违规项及原因
  violations: { id: string; reason: string }[];
}

// 待扫描源码扩展名
const SOURCE_EXTENSION = /\.tsx?$/;
// 基线报告相对路径
const REPORT_RELATIVE = 'docs/ai-yuna-replacement/retirement-baseline.md';

// 统一转换为正斜杠路径
function toPosix(value: string): string {
  return value.split(path.sep).join('/');
}

// 去除源码扩展名，便于忽略导入后缀差异
function stripExtension(value: string): string {
  return value.replace(/\.(?:d\.)?[cm]?[jt]sx?$/, '');
}

// 读取字符串字面量文本
function literalText(node: ts.Node | undefined): string | null {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}

// 提取文件内的全部模块说明符
function collectSpecifiers(file: string): string[] {
  // 源码与 AST
  const source = readFileSync(file, 'utf8');
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  // 去重后的说明符
  const specs = new Set<string>();
  // 递归访问静态导入、导出转发、动态导入与 require
  const visit = (node: ts.Node): void => {
    let spec: string | null = null;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = literalText(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) spec = literalText(node.moduleReference.expression);
    else if (ts.isCallExpression(node)) {
      const isLoad = node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      if (isLoad) spec = literalText(node.arguments[0]);
    }
    if (spec) specs.add(spec);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...specs];
}

// 将说明符解析为相对仓库根的正斜杠路径
function resolveSpecifier(root: string, fromFile: string, spec: string): string | null {
  // 去掉查询串后判断解析方式
  const clean = spec.split('?')[0] ?? spec;
  let base: string | null = null;
  if (clean.startsWith('.')) base = path.resolve(path.dirname(fromFile), clean);
  else if (clean.startsWith('@/')) base = path.join(root, 'src', clean.slice(2));
  else if (clean.startsWith('src/')) base = path.join(root, clean);
  if (!base) return null;
  return toPosix(path.relative(root, base));
}

// 判断解析结果是否命中保留路径（文件全等或目录前缀）
function matchesPath(candidate: string, keepPath: string): boolean {
  // 归一化候选路径与保留路径
  const resolved = stripExtension(toPosix(candidate));
  const keep = stripExtension(toPosix(keepPath));
  if (resolved === keep) return true;
  if (`${resolved}/index` === keep || resolved === `${keep}/index`) return true;
  return resolved.startsWith(`${keep}/`);
}

// 递归收集源码文件
function collectSourceFiles(dir: string): string[] {
  // 目录不存在时返回空集合
  if (!existsSync(dir)) return [];
  // 结果集合
  const files: string[] = [];
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const child = path.join(dir, item.name);
    if (item.isDirectory()) files.push(...collectSourceFiles(child));
    else if (item.isFile() && SOURCE_EXTENSION.test(item.name)) files.push(child);
  }
  return files;
}

// 判断目录内是否至少存在一个文件
function hasAnyFile(dir: string): boolean {
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const child = path.join(dir, item.name);
    if (item.isFile()) return true;
    if (item.isDirectory() && hasAnyFile(child)) return true;
  }
  return false;
}

// 判断保留路径是否存在（目录要求非空）
function pathUsable(absPath: string): boolean {
  if (!existsSync(absPath)) return false;
  const stat = statSync(absPath);
  if (stat.isFile()) return true;
  return stat.isDirectory() && hasAnyFile(absPath);
}

// 统计每个保留项被多少个源码文件引用
function countReferences(root: string, files: string[], keepList: KeepEntry[]): Map<string, number> {
  // 引用计数表
  const counts = new Map<string, number>(keepList.map((entry) => [entry.id, 0]));
  for (const file of files) {
    // 解析当前文件的全部说明符
    const resolved = collectSpecifiers(file)
      .map((spec) => resolveSpecifier(root, file, spec))
      .filter((item): item is string => item !== null);
    if (resolved.length === 0) continue;
    // 当前文件命中的保留项集合，保证同一文件只计一次
    const hits = new Set<string>();
    for (const entry of keepList) {
      if (entry.paths.some((keepPath) => resolved.some((candidate) => matchesPath(candidate, keepPath)))) hits.add(entry.id);
    }
    for (const id of hits) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
}

// 校验保留清单的存在性与被引用性
export function checkKeepList(root: string, keepList: KeepEntry[] = KEEP_LIST): KeepCheckResult {
  // 仓库根、源码文件与引用计数
  const absRoot = path.resolve(root);
  const counts = countReferences(absRoot, collectSourceFiles(path.join(absRoot, 'src')), keepList);
  // 按 id 码位稳定排序，避免依赖运行环境 locale
  const sorted = [...keepList].sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  // 保留项引用结果
  const keep = sorted.map((entry) => ({ id: entry.id, refs: counts.get(entry.id) ?? 0 }));
  // 存在性缺失项
  const missing: KeepCheckResult['missing'] = [];
  for (const entry of sorted) {
    const missingPaths = entry.paths.filter((relative) => !pathUsable(path.join(absRoot, relative)));
    if (missingPaths.length > 0) missing.push({ id: entry.id, paths: missingPaths });
  }
  // 违规项（缺失始终违规，零引用仅在未允许时违规）
  const missingById = new Map(missing.map((item) => [item.id, item.paths]));
  const violations: KeepCheckResult['violations'] = [];
  for (const entry of sorted) {
    const missingPaths = missingById.get(entry.id);
    if (missingPaths) violations.push({ id: entry.id, reason: `缺失路径: ${missingPaths.join(', ')}` });
    else if (!entry.allowZeroRefs && (counts.get(entry.id) ?? 0) === 0) violations.push({ id: entry.id, reason: '0 引用' });
  }
  return { keep, missing, violations };
}

// 渲染基线报告
function renderReport(result: KeepCheckResult, keepList: KeepEntry[]): string {
  // 缺失项 id 集合与条目索引
  const missingIds = new Set(result.missing.map((item) => item.id));
  const entries = new Map(keepList.map((entry) => [entry.id, entry]));
  const refs = new Map(result.keep.map((item) => [item.id, item.refs]));
  // 报告行
  const lines = [
    '# 旧 AI 体系退役 import 图基线',
    '',
    '> 覆盖范围：design 8.2 必保项 + 8.3 降级冻结项。',
    '> 退役阶段：G1-G4 已完成，G3b（旧 core/stream 执行链与 core/tools 旧链路）已退役。',
    '> 扫描范围：`src/**/*.{ts,tsx}`，统计 import / export-from / require / 动态 import 引用。',
    '',
    '## 保留项',
    '',
    '| id | paths | 引用文件数 | allowZeroRefs | 状态 |',
    '| --- | --- | ---: | --- | --- |',
  ];
  for (const item of result.keep) {
    const entry = entries.get(item.id);
    const status = missingIds.has(item.id) ? '缺失' : item.refs === 0 && !entry?.allowZeroRefs ? '零引用' : 'ok';
    lines.push(`| ${item.id} | ${(entry?.paths ?? []).join('<br>')} | ${refs.get(item.id) ?? 0} | ${entry?.allowZeroRefs ? '是' : '否'} | ${status} |`);
  }
  lines.push('', '## 违规清单', '');
  if (result.violations.length === 0) lines.push('无。');
  else for (const item of result.violations) lines.push(`- \`${item.id}\`：${item.reason}`);
  lines.push('', '## 结论', '');
  if (result.violations.length === 0) {
    lines.push('可作为 P4 退役基线（覆盖 design 8.2 + 8.3）：全部保留项存在，且除允许零引用项外均有源码引用。');
  } else {
    lines.push(`不可作为 P4 退役基线（覆盖 design 8.2 + 8.3）：存在 ${result.violations.length} 项违规，需先处置缺失或零引用项。`);
  }
  return `${lines.join('\n')}\n`;
}

// 执行校验并写出基线报告
function main(): void {
  // 仓库根（本文件位于 scripts/ai-retirement）
  const root = path.resolve(__dirname, '..', '..');
  const result = checkKeepList(root);
  // 报告输出路径
  const reportPath = path.join(root, REPORT_RELATIVE);
  mkdirSync(path.dirname(reportPath), { recursive: true });
  writeFileSync(reportPath, renderReport(result, KEEP_LIST), 'utf8');
  // 控制台摘要
  console.log(`保活基线：保留项=${result.keep.length}，缺失=${result.missing.length}，违规=${result.violations.length}，报告=${REPORT_RELATIVE}`);
  // 存在违规时返回非零退出码
  if (result.violations.length > 0) process.exitCode = 1;
}

// 仅在直接执行时启动 CLI
if (require.main === module) main();
