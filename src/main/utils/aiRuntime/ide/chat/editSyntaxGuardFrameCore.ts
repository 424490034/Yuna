/**
 * editSyntaxGuardFrameCore — 语法守卫 worker 的帧解析/区间过滤纯逻辑（主线程与 worker 共用口径）。
 * 只做无 IO 的 JSON/诊断后处理；TypeScript 解析在 worker 内完成，主线程不加载编译器模块。
 */

/** 单次报告的语法问题上限（与主线程守卫一致） */
export const MAX_SYNTAX_ISSUES = 5;

/** 编辑行区间允许的诊断行号容差（解析器可能把错误挂到相邻行） */
export const SYNTAX_RANGE_LINE_TOLERANCE = 2;

/** 单条语法问题（line 为 1-based 行号） */
export interface SyntaxIssueLike {
  line: number;
  message: string;
}

/** 语法守卫结果（与主线程 EditSyntaxGuardResult 同构） */
export interface SyntaxGuardResultLike {
  checked: boolean;
  ok: boolean;
  source: 'exact' | 'compiler' | 'heuristic';
  issues: SyntaxIssueLike[];
}

/** 编辑区间（1-based 闭区间） */
export interface SyntaxRangeLike {
  startLine: number;
  endLine: number;
}

/** 按编辑区间过滤诊断（保留区间邻域，抑制未改动区域的既有问题） */
export function filterSyntaxIssuesByRange(
  issues: readonly SyntaxIssueLike[],
  ranges: readonly SyntaxRangeLike[],
): SyntaxIssueLike[] {
  return issues.filter((issue) =>
    ranges.some(
      (range) =>
        issue.line >= range.startLine - SYNTAX_RANGE_LINE_TOLERANCE &&
        issue.line <= range.endLine + SYNTAX_RANGE_LINE_TOLERANCE,
    ),
  );
}

/** 诊断去重键（基线差集用：行号 + 消息） */
export function syntaxIssueKey(issue: SyntaxIssueLike): string {
  return `${issue.line}:${issue.message}`;
}

/** 对基线诊断做差集：只保留新增诊断 */
export function diffSyntaxIssues(
  issues: readonly SyntaxIssueLike[],
  baselineIssues: readonly SyntaxIssueLike[],
): SyntaxIssueLike[] {
  const baselineKeys = new Set(baselineIssues.map(syntaxIssueKey));
  return issues.filter((issue) => !baselineKeys.has(syntaxIssueKey(issue)));
}