// 引入文件系统能力
import { existsSync, readFileSync, statSync } from 'node:fs';
// 引入路径处理能力
import path from 'node:path';
// 引入 TypeScript AST 解析能力
import ts from 'typescript';
// 引入调用类别识别与已接受全局写入键
import { ACCEPTED_GLOBAL_WRITE_KEYS, detectCallKind, detectNewKind } from './classify';
// 引入条目类型
import type { LoadTimeCall, PanelImportDetail, RealSideEffect } from './types';

// 本地解析候选后缀顺序
const CANDIDATES = ['', '.ts', '.tsx', '/index.ts', '/index.tsx'];
// 可递归扩展名
const RECURSIVE = new Set(['.ts', '.tsx']);
// 全局对象根标识符
const GLOBAL_ROOTS = new Set(['window', 'document', 'globalThis', 'self']);
// 读取字符串字面量文本
function literalText(node: ts.Node | undefined): string | null {
  return node && (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) ? node.text : null;
}
// 计算节点起始行号
function lineOf(node: ts.Node, sourceFile: ts.SourceFile): number {
  return sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
}
// 判定相对路径或 @/ 别名
function isLocalSpecifier(spec: string): boolean {
  return spec === '.' || spec === '..' || /^\.\.?\//.test(spec) || spec.startsWith('@/');
}
// 按候选顺序解析真实文件（目录不算命中）
function resolveLocalFile(base: string): string | null {
  for (const suffix of CANDIDATES) {
    const candidate = `${base}${suffix}`;
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
}
// 提取外部包名（scoped 包保留两段）
function packageNameOf(spec: string): string {
  const parts = spec.split('/');
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? spec;
}
// 收集静态导入、导出转发、动态 import 与 require 说明符
function collectSpecifiers(sourceFile: ts.SourceFile): { spec: string; line: number; deferred: boolean }[] {
  // 收集结果
  const result: { spec: string; line: number; deferred: boolean }[] = [];
  // 递归访问全部节点（动态 import 可能位于函数体）
  const visit = (node: ts.Node): void => {
    let spec: string | null = null;
    // 是否延迟执行（import() 在调用时才加载）
    let deferred = false;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) spec = literalText(node.moduleSpecifier);
    else if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) spec = literalText(node.moduleReference.expression);
    else if (ts.isCallExpression(node)) {
      const dynamicImport = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      const load = dynamicImport || (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      if (load) {
        spec = literalText(node.arguments[0]);
        deferred = dynamicImport;
      }
    }
    if (spec) result.push({ spec, line: lineOf(node, sourceFile), deferred });
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return result;
}
// 解包表达式得到最左根标识符
function rootIdentifier(expression: ts.Expression): ts.Identifier | null {
  // 逐层向左解包
  let current: ts.Expression = expression;
  for (;;) {
    if (ts.isIdentifier(current)) return current;
    if (ts.isPropertyAccessExpression(current) || ts.isElementAccessExpression(current) || ts.isCallExpression(current) || ts.isParenthesizedExpression(current) || ts.isAsExpression(current) || ts.isNonNullExpression(current) || ts.isAwaitExpression(current)) {
      current = current.expression;
      continue;
    }
    return null;
  }
}
// 收集 window/document/globalThis/self 的模块级别名
function collectGlobalAliases(sourceFile: ts.SourceFile): Set<string> {
  // 别名集合
  const aliases = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || !declaration.initializer) continue;
      const root = rootIdentifier(declaration.initializer);
      if (root && GLOBAL_ROOTS.has(root.text)) aliases.add(declaration.name.text);
    }
  }
  return aliases;
}
// 判定是否为 import()/require() 模块加载调用
function isModuleLoadCall(node: ts.CallExpression): boolean {
  return node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require');
}
// 生成被调用表达式文本
function calleeText(node: ts.CallExpression, sourceFile: ts.SourceFile): string {
  const expression = node.expression;
  if (ts.isIdentifier(expression)) return expression.text;
  if (ts.isPropertyAccessExpression(expression)) {
    const text = expression.getText(sourceFile).replace(/\s+/g, ' ').replace(/\s*\.\s*/g, '.');
    return text.length > 120 ? `${text.slice(0, 117)}...` : text;
  }
  if (ts.isCallExpression(expression)) return `${calleeText(expression, sourceFile)}()`;
  if (ts.isFunctionExpression(expression) || ts.isArrowFunction(expression)) return 'iife';
  if (ts.isParenthesizedExpression(expression) && (ts.isFunctionExpression(expression.expression) || ts.isArrowFunction(expression.expression))) return 'iife';
  return '<expression>';
}
// 取真实 callee 名所在行（链式调用不取整条表达式起始行）
function calleeLine(node: ts.CallExpression, sourceFile: ts.SourceFile): number {
  const expression = node.expression;
  return lineOf(ts.isPropertyAccessExpression(expression) ? expression.name : expression, sourceFile);
}
// 收集模块加载期调用、真实副作用与既有副作用类型
function analyzeTopLevel(sourceFile: ts.SourceFile): { sideEffects: string[]; loadTimeCalls: LoadTimeCall[]; realSideEffects: RealSideEffect[] } {
  // 全局别名、副作用类型、加载调用与真实副作用
  const aliases = collectGlobalAliases(sourceFile);
  const sideEffects = new Set<string>();
  const loadTimeCalls: LoadTimeCall[] = [];
  const realSideEffects: RealSideEffect[] = [];
  const realSeen = new Set<string>();
  // 记录真实副作用（同类同行去重）
  const addReal = (kind: string, line: number): void => {
    if (!realSeen.has(`${kind}:${line}`)) {
      realSeen.add(`${kind}:${line}`);
      realSideEffects.push({ kind, line });
    }
  };
  // 顶层递归，遇函数即止
  const visit = (node: ts.Node, inInit: boolean, realParent: boolean): void => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isVariableDeclaration(node) || ts.isPropertyDeclaration(node)) {
      if (node.initializer) visit(node.initializer, true, realParent);
      return;
    }
    if (ts.isPropertyAccessExpression(node)) {
      const root = rootIdentifier(node);
      if (root && (root.text === 'window' || root.text === 'document')) {
        sideEffects.add(root.text === 'window' ? 'top-level-window' : 'top-level-document');
        addReal(`${root.text}-access`, lineOf(root, sourceFile));
      }
      const isGlobalWrite = root && (root.text === 'globalThis' || root.text === 'self' || aliases.has(root.text)) && ts.isBinaryExpression(node.parent) && node.parent.left === node && node.parent.operatorToken.kind === ts.SyntaxKind.EqualsToken;
      if (isGlobalWrite) {
        const key = ts.isPropertyAccessExpression(node) ? node.name.text : '';
        addReal(ACCEPTED_GLOBAL_WRITE_KEYS.has(key) ? 'accepted-global-write' : 'global-write', lineOf(root, sourceFile));
      }
    }
    let nextReal = realParent;
    if (ts.isNewExpression(node)) {
      const kind = detectNewKind(node, sourceFile);
      if (kind) {
        const line = lineOf(node, sourceFile);
        loadTimeCalls.push({ line, callee: `new ${node.expression.getText(sourceFile)}` });
        if (!inInit) sideEffects.add('top-level-exec');
        addReal(kind, line);
        nextReal = true;
      }
    }
    if (ts.isCallExpression(node)) {
      if (isModuleLoadCall(node)) return;
      const callee = calleeText(node, sourceFile);
      const line = calleeLine(node, sourceFile);
      loadTimeCalls.push({ line, callee });
      if (!inInit) sideEffects.add('top-level-exec');
      const kind = detectCallKind(node, callee, sourceFile) ?? (realParent ? 'nested-call' : null);
      if (kind) {
        addReal(kind, line);
        nextReal = true;
      }
    }
    ts.forEachChild(node, (child) => visit(child, inInit, nextReal));
  };
  for (const statement of sourceFile.statements) visit(statement, false, false);
  return { sideEffects: [...sideEffects], loadTimeCalls, realSideEffects };
}
// 判定导入名是否属于 context hook
function isContextHookName(name: string, spec: string): boolean {
  return /^use[A-Z]\w*Context$/.test(name) || /^use(I18n|Translate)(Optional)?$/.test(name) || (/^use[A-Z]/.test(name) && /context/i.test(spec));
}
// 收集实际被 import 的 context hook 调用名
function collectContexts(sourceFile: ts.SourceFile): string[] {
  // 本文件导入的 context hook 名
  const hooks = new Set<string>();
  for (const statement of sourceFile.statements) {
    if (!ts.isImportDeclaration(statement)) continue;
    const named = statement.importClause?.namedBindings;
    if (!named || !ts.isNamedImports(named)) continue;
    for (const element of named.elements) {
      if (isContextHookName(element.name.text, literalText(statement.moduleSpecifier) ?? '')) hooks.add(element.name.text);
    }
  }
  // 实际调用名集合
  const names = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && hooks.has(node.expression.text)) names.add(node.expression.text);
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return [...names].sort();
}
// 解析单个文件，返回条目与本地递归目标
export function analyzeFile(absPath: string, root: string): { detail: PanelImportDetail; localFiles: string[] } {
  // 源码与 AST
  const source = readFileSync(absPath, 'utf8');
  const sourceFile = ts.createSourceFile(absPath, source, ts.ScriptTarget.Latest, true, absPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  // imports、外部包、CSS 与递归目标
  const imports: string[] = [], externalPackages: string[] = [], cssImports: { line: number; spec: string }[] = [], localFiles: string[] = [];
  // 逐个说明符解析
  for (const item of collectSpecifiers(sourceFile)) {
    if (item.spec.split('?')[0]?.endsWith('.css')) cssImports.push({ line: item.line, spec: item.spec });
    if (!isLocalSpecifier(item.spec)) {
      if (!imports.includes(item.spec)) imports.push(item.spec);
      const pkg = packageNameOf(item.spec);
      if (!externalPackages.includes(pkg)) externalPackages.push(pkg);
      continue;
    }
    const base = item.spec.startsWith('@/') ? path.join(root, 'src', item.spec.slice(2)) : path.resolve(path.dirname(absPath), item.spec);
    const resolved = resolveLocalFile(base);
    const rel = path.relative(root, resolved ?? base).split(path.sep).join('/');
    if (!imports.includes(rel)) imports.push(rel);
    // import() 延迟到调用时加载，不计入模块加载期副作用闭包
    if (!item.deferred && resolved && RECURSIVE.has(path.extname(resolved))) localFiles.push(resolved);
  }
  // 顶层分析结果
  const top = analyzeTopLevel(sourceFile);
  const detail: PanelImportDetail = {
    file: path.relative(root, absPath).split(path.sep).join('/'),
    imports,
    sideEffects: [...new Set([...top.sideEffects, ...(cssImports.length > 0 ? ['css-import'] : [])])],
    contexts: collectContexts(sourceFile),
    loadTimeCalls: top.loadTimeCalls,
    realSideEffects: top.realSideEffects,
    externalPackages,
    cssImports,
  };
  return { detail, localFiles };
}
