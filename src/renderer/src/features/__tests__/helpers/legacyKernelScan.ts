// info 旧内核依赖扫描器：递归解析 import/export/require/动态 import，拦截四入口回引旧内核模块
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as ts from 'typescript';

// info 旧对话内核模块（运行时/类型导入均拦截）
export const LEGACY_CHAT_MODULES = [
  'useAiChat',
  'useChatWithHistory',
  'useTopicMessages',
] as const;

// info 旧会话管理模块
export const LEGACY_SESSION_MODULES = [
  'useConversationSessions',
  'useEdgeConversationSessions',
  'useTerminalConversationSessions',
  'useWallpaperConversationSessions',
] as const;

// info 旧传输层模块（不含保留的 unifiedStreamSender）
export const LEGACY_TRANSPORT_MODULES = [
  'IpcChatTransport',
  'SSEChatTransport',
  'EventSourceStream',
  'TopicStreamSubscription',
  'streamDispatchCoordinator',
] as const;

// info 旧流式拉取与发送模块
export const LEGACY_STREAM_MODULES = [
  'fetchTerminalAiStream',
  'fetchWallpaperAiStream',
  'fetchEdgeAiStream',
  'fetchAppAiStream',
  'useEnsureActiveSessionSend',
] as const;

// info 扫描根跳过目录名（测试目录与 yunaPanel 不在拦截范围）
const SKIP_DIR_NAMES = new Set(['__tests__', 'node_modules', 'yunaPanel']);

// info 违规记录
export interface LegacyKernelViolation {
  // info 相对扫描根的违规文件路径
  file: string;
  // info 违规行号（1 起）
  line: number;
  // info 违规模块或标识符
  detail: string;
}

// info 扫描配置
export interface LegacyKernelScanOptions {
  // info 扫描根目录（绝对路径）
  root: string;
  // info 禁止导入的模块名（按路径末段精确匹配）
  forbiddenModules: readonly string[];
  // info 禁止导入的标识符（含 import type）
  forbiddenNames?: readonly string[];
  // info 待退场旧文件绝对路径（暂不纳入扫描）
  skipFiles?: readonly string[];
}

// info 递归收集根目录下的 TS/TSX 源码文件
function collectSourceFiles(root: string): string[] {
  // info 收集结果
  const files: string[] = [];
  // info 待遍历目录栈
  const pending: string[] = [root];

  while (pending.length > 0) {
    // info 当前遍历目录
    const current = pending.pop() as string;
    for (const name of readdirSync(current)) {
      // info 当前条目绝对路径
      const full = join(current, name);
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

// info 判断模块说明符是否命中禁止模块
function isForbiddenModule(
  specifier: string,
  forbiddenModules: readonly string[],
): boolean {
  // info 统一分隔符并去掉扩展名
  const normalized = specifier.replace(/\\/g, '/').replace(/\.(tsx?|jsx?)$/, '');
  // info 按路径分段
  const segments = normalized.split('/');
  // info 路径末段即模块名
  const last = segments[segments.length - 1];

  return forbiddenModules.includes(last);
}

// info 记录 import 子句中的禁止标识符
function collectImportNames(
  clause: ts.ImportClause | undefined,
  file: string,
  sourceFile: ts.SourceFile,
  forbiddenNames: ReadonlySet<string>,
  violations: LegacyKernelViolation[],
): void {
  if (!clause) {
    return;
  }

  // info 本条 import 引入的标识符
  const names: string[] = [];
  if (clause.name) {
    names.push(clause.name.text);
  }

  // info 命名绑定
  const bindings = clause.namedBindings;
  if (bindings && ts.isNamedImports(bindings)) {
    for (const element of bindings.elements) {
      names.push(element.propertyName?.text ?? element.name.text);
    }
  }

  for (const name of names) {
    if (!forbiddenNames.has(name)) {
      continue;
    }
    // info 违规位置
    const { line } = sourceFile.getLineAndCharacterOfPosition(
      clause.getStart(sourceFile),
    );
    violations.push({ file, line: line + 1, detail: name });
  }
}

// info 收集单个文件中的旧内核引用
function collectViolations(
  file: string,
  sourceFile: ts.SourceFile,
  forbiddenModules: readonly string[],
  forbiddenNames: ReadonlySet<string>,
  violations: LegacyKernelViolation[],
): void {
  // info AST 遍历回调
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      // info 违规位置
      const { line } = sourceFile.getLineAndCharacterOfPosition(
        node.getStart(sourceFile),
      );
      if (isForbiddenModule(node.moduleSpecifier.text, forbiddenModules)) {
        violations.push({ file, line: line + 1, detail: node.moduleSpecifier.text });
      }
      collectImportNames(
        node.importClause,
        file,
        sourceFile,
        forbiddenNames,
        violations,
      );
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      if (
        ts.isStringLiteral(node.moduleSpecifier) &&
        isForbiddenModule(node.moduleSpecifier.text, forbiddenModules)
      ) {
        // info 违规位置
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );
        violations.push({ file, line: line + 1, detail: node.moduleSpecifier.text });
      }
    } else if (ts.isCallExpression(node)) {
      // info 调用表达式
      const callee = node.expression;
      // info 是否为模块加载调用
      const isModuleLoad =
        callee.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(callee) && callee.text === 'require');
      // info 首个实参
      const argument = node.arguments[0];

      if (
        isModuleLoad &&
        argument &&
        ts.isStringLiteral(argument) &&
        isForbiddenModule(argument.text, forbiddenModules)
      ) {
        // info 违规位置
        const { line } = sourceFile.getLineAndCharacterOfPosition(
          node.getStart(sourceFile),
        );
        violations.push({ file, line: line + 1, detail: argument.text });
      }
    }

    ts.forEachChild(node, visit);
  };

  visit(sourceFile);
}

// info 扫描指定根目录下的旧内核依赖
export function scanLegacyKernelImports(
  options: LegacyKernelScanOptions,
): LegacyKernelViolation[] {
  const { root, forbiddenModules, forbiddenNames = [], skipFiles = [] } = options;
  // info 跳过的旧文件集合（统一小写便于比较）
  const skipped = new Set(skipFiles.map((file) => file.toLowerCase()));
  // info 禁止标识符集合
  const names = new Set(forbiddenNames);
  // info 违规结果
  const violations: LegacyKernelViolation[] = [];

  for (const full of collectSourceFiles(root)) {
    if (skipped.has(full.toLowerCase())) {
      continue;
    }

    // info 文件源码
    const content = readFileSync(full, 'utf8');
    // info 解析后的源码树
    const sourceFile = ts.createSourceFile(
      full,
      content,
      ts.ScriptTarget.Latest,
      true,
      full.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );

    collectViolations(
      relative(root, full).replace(/\\/g, '/'),
      sourceFile,
      forbiddenModules,
      names,
      violations,
    );
  }

  return violations;
}
