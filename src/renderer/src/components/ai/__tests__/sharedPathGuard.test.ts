// info 旧 shared 路径守卫：长期代码只能引用 components/ai/base，不得新增对 components/ai/shared 的旧路径引用
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import * as ts from 'typescript';

// info 仓库根目录
const REPO_ROOT = process.cwd();

// info 渲染层源码根目录
const RENDERER_SRC = path.join(REPO_ROOT, 'src', 'renderer', 'src');

// info 待退场的旧共享目录
const SHARED_DIR = path.join(RENDERER_SRC, 'components', 'ai', 'shared');

// info 长期代码扫描根（四入口、操作台、yunaPanel、管理页）
const LONG_TERM_ROOTS = [
  'src/renderer/src/features/ai/pages',
  'src/renderer/src/features/ai/yunaPanel',
  'src/renderer/src/features/edge/components/AiSidebar',
  'src/renderer/src/features/terminal/shared/components/TerminalAiDrawer',
  'src/renderer/src/features/videoDesktop/components/WallpaperAiDrawer',
] as const;

// info 已登记的 P4-2 blocker 基线（文件 + 模块说明符），仅允许存量
const ALLOWED_IMPORTS = new Set([
  'src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeAiPanel.ts|../../../../../components/ai/shared/stores/unifiedStreamSending',
  'src/renderer/src/features/edge/components/AiSidebar/hooks/useEdgeConversationSessions.ts|../../../../../components/ai/shared/hooks/useConversationSessions',
]);

// info 源码扩展名
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.js', '.jsx', '.d.ts'];

// info 跳过的目录名
const SKIP_DIR_NAMES = new Set(['__tests__', '__mocks__', 'node_modules']);

// info 单条旧路径引用
interface SharedImportHit {
  // info 引用所在行号（1 起）
  line: number;
  // info 原始模块说明符
  specifier: string;
}

// info 递归收集目录下的源码文件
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

      if (SOURCE_EXTENSIONS.some((extension) => name.endsWith(extension))) {
        files.push(full);
      }
    }
  }

  return files;
}

// info 将模块说明符解析为绝对路径（支持相对路径与 @/ 别名）
function resolveSpecifier(specifier: string, fromFile: string): string | null {
  // info 解析基路径
  let base: string;

  if (specifier.startsWith('@/')) {
    base = path.join(RENDERER_SRC, specifier.slice(2));
  } else if (specifier.startsWith('.')) {
    base = path.resolve(path.dirname(fromFile), specifier);
  } else {
    return null;
  }

  // info 候选路径
  const candidates = [base];
  for (const extension of SOURCE_EXTENSIONS) {
    candidates.push(base + extension);
  }
  for (const extension of ['.ts', '.tsx', '.js', '.jsx']) {
    candidates.push(path.join(base, 'index' + extension));
  }

  for (const candidate of candidates) {
    if (statSync(candidate, { throwIfNoEntry: false })?.isFile()) {
      return path.resolve(candidate);
    }
  }

  return null;
}

// info 判断绝对路径是否落在旧共享目录内
function isSharedPath(absolutePath: string): boolean {
  // info 统一分隔符
  const normalized = path.resolve(absolutePath).replace(/\\/g, '/');
  // info 旧共享目录前缀
  const prefix = SHARED_DIR.replace(/\\/g, '/');

  return normalized === prefix || normalized.startsWith(prefix + '/');
}

// info 判断说明符文本是否指向旧共享目录（用于已被删除路径的兜底识别）
function isSharedSpecifier(specifier: string): boolean {
  // info 统一分隔符
  const normalized = specifier.replace(/\\/g, '/');

  return (
    normalized.startsWith('@/components/ai/shared') ||
    normalized.startsWith('components/ai/shared') ||
    normalized.includes('/components/ai/shared')
  );
}

// info 收集单个文件中的旧共享引用
function collectSharedImports(file: string): SharedImportHit[] {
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
  // info 命中结果
  const hits: SharedImportHit[] = [];

  // info 记录命中的模块说明符
  const record = (specifier: string, node: ts.Node): void => {
    const resolved = resolveSpecifier(specifier, file);
    if ((resolved && isSharedPath(resolved)) || isSharedSpecifier(specifier)) {
      // info 引用行号
      const { line } = sourceFile.getLineAndCharacterOfPosition(
        node.getStart(sourceFile),
      );
      hits.push({ line: line + 1, specifier });
    }
  };

  // info AST 遍历回调
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      record(node.moduleSpecifier.text, node.moduleSpecifier);
    } else if (ts.isImportEqualsDeclaration(node)) {
      const reference = node.moduleReference;
      if (
        ts.isExternalModuleReference(reference) &&
        ts.isStringLiteral(reference.expression)
      ) {
        record(reference.expression.text, reference.expression);
      }
    } else if (ts.isCallExpression(node)) {
      // info 是否为模块加载调用
      const isModuleLoad =
        node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require');
      // info 首个实参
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

// info 转为仓库相对路径并统一分隔符
function toRepoRelative(absolutePath: string): string {
  return path.relative(REPO_ROOT, absolutePath).replace(/\\/g, '/');
}

// info 收集长期代码范围内的全部旧共享引用
function collectAllSharedImports(): string[] {
  // info 命中键集合
  const keys: string[] = [];

  for (const relativeRoot of LONG_TERM_ROOTS) {
    for (const file of collectSourceFiles(path.join(REPO_ROOT, relativeRoot))) {
      for (const hit of collectSharedImports(file)) {
        keys.push(`${toRepoRelative(file)}|${hit.specifier}`);
      }
    }
  }

  return keys;
}

describe('components/ai/shared 旧路径守卫', () => {
  it('长期代码不得新增对 shared 的旧路径引用', () => {
    // info 未登记违规
    const violations: string[] = [];

    for (const relativeRoot of LONG_TERM_ROOTS) {
      for (const file of collectSourceFiles(path.join(REPO_ROOT, relativeRoot))) {
        for (const hit of collectSharedImports(file)) {
          const key = `${toRepoRelative(file)}|${hit.specifier}`;
          if (!ALLOWED_IMPORTS.has(key)) {
            violations.push(`${toRepoRelative(file)}:${hit.line} -> ${hit.specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });

  it('白名单与现存引用一一对应，避免白名单失效', () => {
    // info 现存引用集合
    const actual = new Set(collectAllSharedImports());

    expect(actual).toEqual(ALLOWED_IMPORTS);
  });
});
