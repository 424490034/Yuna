/**
 * editSyntaxGuardScriptCore — 脚本类文件（TS/JS）的解析式语法守卫
 * 使用 TypeScript 仅解析（createSourceFile + parseDiagnostics）替代全量 transpile，
 * 支持按编辑行区间过滤诊断，并可与编辑前基线诊断做差集，避免报告未改动区域的既有问题。
 */

import {
  MAX_SYNTAX_ISSUES,
  guardBracketBalance,
  type EditSyntaxGuardResult,
  type EditSyntaxIssue,
} from './editSyntaxGuardBracketCore';

// info 公共类型/括号兜底经本模块再导出，脚本守卫调用方单点引入
export { MAX_SYNTAX_ISSUES, guardBracketBalance };
export type { EditSyntaxGuardResult, EditSyntaxIssue };

/** 解析式守卫的字符上限：超过即降级括号启发式，避免大文件解析阻塞主线程 */
const MAX_SCRIPT_GUARD_CHARS = 2_000_000;

/** 编辑行区间允许的诊断行号容差（解析器可能把错误挂到相邻行） */
const RANGE_LINE_TOLERANCE = 2;

/** 本次编辑涉及的行区间（1-based 闭区间） */
export interface SyntaxEditRange {
  startLine: number;
  endLine: number;
}

/** 当前运行时可用的 TypeScript 诊断最小形状（避免顶层静态引入大模块） */
interface ParseDiagnosticLike {
  start?: number;
  messageText: string | { messageText?: string } | readonly unknown[];
}

/** TypeScript 模块最小形状（解析路径只用到这些成员） */
interface TypeScriptParserModule {
  ScriptTarget: { Latest: number };
  ScriptKind: { TS: number; TSX: number; JS: number; JSX: number };
  createSourceFile: (
    fileName: string,
    text: string,
    target: number,
    setParentNodes: boolean,
    kind: number,
  ) => {
    parseDiagnostics?: readonly ParseDiagnosticLike[];
    getLineAndCharacterOfPosition: (pos: number) => { line: number };
  };
  flattenDiagnosticMessageText: (messageText: unknown, newLine: string) => string;
}

/** 按扩展名推断 ScriptKind（与编译器解析口径一致） */
function scriptKindOf(ts: TypeScriptParserModule, fileName: string): number {
  const lower = fileName.toLowerCase();
  if (lower.endsWith('.tsx')) {
    return ts.ScriptKind.TSX;
  }
  if (lower.endsWith('.jsx')) {
    return ts.ScriptKind.JSX;
  }
  if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) {
    return ts.ScriptKind.JS;
  }
  return ts.ScriptKind.TS;
}

/**
 * 仅解析源文件并提取错误级诊断（不生成代码）。
 * @returns 诊断列表；TypeScript 不可用时返回 null（调用方降级括号启发式）
 */
async function parseScriptIssues(
  content: string,
  fileName: string,
): Promise<EditSyntaxIssue[] | null> {
  try {
    const ts = (await import('typescript')) as unknown as TypeScriptParserModule;
    const source = ts.createSourceFile(
      fileName,
      content,
      ts.ScriptTarget.Latest,
      true,
      scriptKindOf(ts, fileName),
    );
    const diagnostics = source.parseDiagnostics ?? [];
    return diagnostics.map((diag) => {
      // info 解析诊断均为错误级；start 缺失时回退第 1 行
      const line =
        typeof diag.start === 'number'
          ? source.getLineAndCharacterOfPosition(diag.start).line + 1
          : 1;
      const message = ts.flattenDiagnosticMessageText(diag.messageText, '\n');
      return { line, message: `TS 语法错误: ${message}` };
    });
  } catch {
    return null;
  }
}

/** 诊断去重键（基线差集用：行号 + 消息） */
function issueKey(issue: EditSyntaxIssue): string {
  return `${issue.line}:${issue.message}`;
}

/**
 * TS/JS 语法检查（仅解析，不生成代码；TypeScript 不可用时降级括号启发式）
 */
export async function guardScriptSyntax(
  content: string,
  fileName: string,
): Promise<EditSyntaxGuardResult> {
  if (content.length > MAX_SCRIPT_GUARD_CHARS) {
    return guardBracketBalance(content);
  }
  const issues = await parseScriptIssues(content, fileName);
  if (issues === null) {
    return guardBracketBalance(content);
  }
  return {
    checked: true,
    ok: issues.length === 0,
    source: 'compiler',
    issues: issues.slice(0, MAX_SYNTAX_ISSUES),
  };
}

/** 按编辑区间过滤诊断（保留区间邻域，抑制未改动区域的既有问题） */
function filterByRanges(
  issues: readonly EditSyntaxIssue[],
  ranges: readonly SyntaxEditRange[],
): EditSyntaxIssue[] {
  return issues.filter((issue) =>
    ranges.some(
      (range) =>
        issue.line >= range.startLine - RANGE_LINE_TOLERANCE &&
        issue.line <= range.endLine + RANGE_LINE_TOLERANCE,
    ),
  );
}

/**
 * 按编辑区间做脚本语法守卫：
 * - 有基线时先做诊断差集，只保留本次编辑新增的诊断；
 * - 有编辑区间时再按行区间过滤，未命中区间视为通过（不报告未改动区域的旧问题）。
 */
export async function guardEditedScriptSyntax(input: {
  content: string;
  fileName: string;
  ranges?: readonly SyntaxEditRange[];
  baselineContent?: string;
}): Promise<EditSyntaxGuardResult> {
  const { content, fileName, ranges, baselineContent } = input;
  if (content.length > MAX_SCRIPT_GUARD_CHARS) {
    return guardBracketBalance(content);
  }
  const issues = await parseScriptIssues(content, fileName);
  if (issues === null) {
    return guardBracketBalance(content);
  }
  const baselineIssues =
    baselineContent !== undefined ? await parseScriptIssues(baselineContent, fileName) : [];
  const baselineKeys = new Set((baselineIssues ?? []).map(issueKey));
  let filtered = issues.filter((issue) => !baselineKeys.has(issueKey(issue)));
  if (ranges !== undefined && ranges.length > 0) {
    filtered = filterByRanges(filtered, ranges);
  }
  return {
    checked: true,
    ok: filtered.length === 0,
    source: 'compiler',
    issues: filtered.slice(0, MAX_SYNTAX_ISSUES),
  };
}
