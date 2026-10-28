// info 静态断言：Edge 入口与 Edge AI API 不得再引用待退场的 components/ai/shared
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';

// info 仓库根目录
const REPO_ROOT = process.cwd();

// info 需要扫描的 Edge 源码目录
const EDGE_ROOTS = [
  'src/renderer/src/features/edge',
  'src/renderer/src/features/edgeElectron',
] as const;

// info 需要扫描的 Edge API 文件
const EDGE_FILES = ['src/renderer/src/apis/aiRuntime/edge.ts'] as const;

// info 跳过的目录名（测试可 mock 旧路径，不参与长期代码约束）
const SKIP_DIR_NAMES = new Set(['__tests__', '__mocks__', 'node_modules']);

// info 旧共享目录标记
const SHARED_MARKER = 'components/ai/shared';

// info 递归收集目录下的 TS/TSX 源码文件
function collectSourceFiles(root: string): string[] {
  // info 收集结果
  const files: string[] = [];

  // info 目录不存在时直接返回
  if (!statSync(root, { throwIfNoEntry: false })?.isDirectory()) {
    return files;
  }

  // info 待遍历目录栈
  const pending: string[] = [root];

  while (pending.length > 0) {
    // info 当前遍历目录
    const current = pending.pop() as string;

    for (const name of readdirSync(current)) {
      // info 当前条目绝对路径
      const full = path.join(current, name);
      // info 当前条目元信息
      const stats = statSync(full);

      if (stats.isDirectory()) {
        if (!SKIP_DIR_NAMES.has(name)) {
          pending.push(full);
        }
        continue;
      }

      if (/\.tsx?$/.test(name)) {
        files.push(full);
      }
    }
  }

  return files;
}

// info 判断模块说明符是否指向旧共享目录
function isSharedSpecifier(specifier: string): boolean {
  return specifier.replace(/\\/g, '/').includes(SHARED_MARKER);
}

// info 收集单个文件中的旧共享引用行号
function collectSharedHits(file: string): number[] {
  // info 文件源码
  const content = readFileSync(file, 'utf8');
  // info 解析后的源码树
  const sourceFile = ts.createSourceFile(
    file,
    content,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  // info 命中行号
  const hits: number[] = [];

  // info 记录命中位置
  const record = (specifier: string, node: ts.Node): void => {
    if (!isSharedSpecifier(specifier)) {
      return;
    }
    const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile));
    hits.push(line + 1);
  };

  // info AST 遍历
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      record(node.moduleSpecifier.text, node.moduleSpecifier);
    } else if (ts.isCallExpression(node)) {
      const isModuleLoad =
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      const argument = node.arguments[0];
      if (isModuleLoad && argument && ts.isStringLiteral(argument)) {
        record(argument.text, argument);
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);

  return hits;
}

// info 转仓库相对路径并统一分隔符
function toRepoRelative(absolutePath: string): string {
  return path.relative(REPO_ROOT, absolutePath).replace(/\\/g, '/');
}

describe('Edge 旧 shared 依赖隔离', () => {
  it('Edge 入口与 Edge AI API 不再引用 components/ai/shared', () => {
    // info 违规引用
    const violations: string[] = [];

    for (const relativeRoot of EDGE_ROOTS) {
      for (const file of collectSourceFiles(path.join(REPO_ROOT, relativeRoot))) {
        for (const line of collectSharedHits(file)) {
          violations.push(`${toRepoRelative(file)}:${line}`);
        }
      }
    }

    for (const relativeFile of EDGE_FILES) {
      for (const line of collectSharedHits(path.join(REPO_ROOT, relativeFile))) {
        violations.push(`${relativeFile}:${line}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
