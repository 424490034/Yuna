// info 旧内核脱离断言：Edge 侧栏生产文件不再引用旧对话内核与旧投影工具
// info 基于 TypeScript AST 扫描 import/export/require/dynamic import，覆盖 import type 写法
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import * as ts from 'typescript';

// info 侧栏根目录
const SIDEBAR_ROOT = resolve(__dirname, '..');

// info 禁止引用的模块（旧对话内核）
const FORBIDDEN_MODULES = ['useChatWithHistory', 'useTopicMessages'];

// info 禁止导入的标识符（含类型导入）
const FORBIDDEN_NAMES = new Set([
  'useChatWithHistory',
  'useTopicMessages',
  'createEdgeDispatchSend',
  'createEdgeRegenerateFrom',
  'projectHistoryMessages',
  'projectLegacyMessages',
]);

// info 违规记录
interface Violation {
  // info 文件相对路径
  file: string;
  // info 行号（1 起）
  line: number;
  // info 违规内容
  detail: string;
}

// info 递归收集生产源文件（跳过测试目录）
function collectFiles(dir: string): string[] {
  const files: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const stats = statSync(full);
    if (stats.isDirectory()) {
      if (name === '__tests__') {
        continue;
      }
      files.push(...collectFiles(full));
      continue;
    }
    if (/\.tsx?$/.test(name)) {
      files.push(full);
    }
  }
  return files;
}

// info 判断模块说明符是否命中禁用模块
function isForbiddenModule(specifier: string): boolean {
  const normalized = specifier.replace(/\\/g, '/').replace(/\.(tsx?|jsx?)$/, '');
  return FORBIDDEN_MODULES.some(
    (name) => normalized === name || normalized.endsWith(`/${name}`),
  );
}

// info 记录 import 子句中的禁用标识符
function collectImportNames(
  clause: ts.ImportClause | undefined,
  file: string,
  sourceFile: ts.SourceFile,
  violations: Violation[],
): void {
  if (!clause) {
    return;
  }
  const names: string[] = [];
  if (clause.name) {
    names.push(clause.name.text);
  }
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      names.push(element.propertyName?.text ?? element.name.text);
    }
  }
  for (const name of names) {
    if (!FORBIDDEN_NAMES.has(name)) {
      continue;
    }
    const { line } = sourceFile.getLineAndCharacterOfPosition(clause.getStart(sourceFile));
    violations.push({ file, line: line + 1, detail: name });
  }
}

// info 收集单文件里的模块说明符与导入名
function collectViolations(
  file: string,
  sourceFile: ts.SourceFile,
  violations: Violation[],
): void {
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
      if (isForbiddenModule(node.moduleSpecifier.text)) {
        violations.push({ file, line: line + 1, detail: node.moduleSpecifier.text });
      }
      collectImportNames(node.importClause, file, sourceFile, violations);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      if (ts.isStringLiteral(node.moduleSpecifier) && isForbiddenModule(node.moduleSpecifier.text)) {
        const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
        violations.push({ file, line: line + 1, detail: node.moduleSpecifier.text });
      }
    } else if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const isModuleLoad =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require');
      const argument = node.arguments[0];
      if (isModuleLoad && argument && ts.isStringLiteral(argument)) {
        if (isForbiddenModule(argument.text)) {
          const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
          violations.push({ file, line: line + 1, detail: argument.text });
        }
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
}

describe('Edge 侧栏旧内核脱离', () => {
  it('生产文件（含 import type）不引用旧对话内核与旧投影工具', () => {
    const violations: Violation[] = [];

    for (const full of collectFiles(SIDEBAR_ROOT)) {
      const content = readFileSync(full, 'utf8');
      const sourceFile = ts.createSourceFile(
        full,
        content,
        ts.ScriptTarget.Latest,
        true,
        full.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      collectViolations(relative(SIDEBAR_ROOT, full), sourceFile, violations);
    }

    expect(violations).toEqual([]);
  });
});
