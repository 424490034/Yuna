/**
 * editSyntaxGuardCore — 写文件/编辑文件后的语法回归检查纯核心（洋葱圈 Core 层）
 * ：write_file / edit_file 落盘成功后对新内容做轻量语法检查，
 * 检出问题以提示性警告附加到成功返回文本（成功语义保持 true），
 * 交由主模型在下一步自修复（单次修复，不硬失败以免误报阻塞编辑流程）。
 * 检查分层：JSON 精确解析 → TS/JS 仅解析诊断（按编辑区间过滤）→ 括号平衡启发式降级。
 */

import {
  MAX_SYNTAX_ISSUES,
  guardBracketBalance,
  guardEditedScriptSyntax,
  guardScriptSyntax,
  type EditSyntaxGuardResult,
  type EditSyntaxIssue,
  type SyntaxEditRange,
} from './editSyntaxGuardScriptCore';

// info 语法问题类型与脚本守卫经本模块统一导出（调用方单点引入）
export {
  MAX_SYNTAX_ISSUES,
  guardBracketBalance,
  guardEditedScriptSyntax,
  guardScriptSyntax,
};
export type { EditSyntaxGuardResult, EditSyntaxIssue, SyntaxEditRange };

/** 受语法检查支持的扩展名集合（小写） */
const SYNTAX_GUARD_EXTENSIONS = new Set([
  '.json',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.cjs',
]);

/** 未检查场景的统一空结果（ok=true 不产生警告） */
const uncheckedResult: EditSyntaxGuardResult = {
  checked: false,
  ok: true,
  source: 'heuristic',
  issues: [],
};

/** 判断路径是否属于受支持语法检查范围（按扩展名，大小写不敏感） */
export function isSyntaxGuardedPath(relPath: string): boolean {
  const dot = relPath.lastIndexOf('.');
  if (dot < 0) {
    return false;
  }
  return SYNTAX_GUARD_EXTENSIONS.has(relPath.slice(dot).toLowerCase());
}

/** 从 JSON.parse 错误信息提取 1-based 行号（position N 换算），无 position 时回退第 1 行 */
function jsonErrorLine(message: string, content: string): number {
  const match = /position (\d+)/i.exec(message);
  if (!match) {
    return 1;
  }
  const pos = Number(match[1]);
  const clamped = Math.min(pos, Math.max(content.length - 1, 0));
  return content.slice(0, clamped).split('\n').length;
}

/** JSON 语法检查（精确：JSON.parse，错误即确定性问题） */
export function guardJsonSyntax(content: string): EditSyntaxGuardResult {
  try {
    JSON.parse(content);
    return { checked: true, ok: true, source: 'exact', issues: [] };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      checked: true,
      ok: false,
      source: 'exact',
      issues: [{ line: jsonErrorLine(message, content), message: `JSON 解析失败: ${message}` }],
    };
  }
}

/** 扩展名归一（无扩展名返回空串） */
function extensionOf(relPath: string): string {
  const dot = relPath.lastIndexOf('.');
  return dot >= 0 ? relPath.slice(dot).toLowerCase() : '';
}

/** 按扩展名分派的语法检查入口（.json 精确 / 脚本扩展仅解析诊断 / 其余不检查） */
export async function guardFileSyntax(
  relPath: string,
  content: string,
): Promise<EditSyntaxGuardResult> {
  const ext = extensionOf(relPath);
  if (ext === '.json') {
    return guardJsonSyntax(content);
  }
  if (ext !== '' && SYNTAX_GUARD_EXTENSIONS.has(ext)) {
    return guardScriptSyntax(content, `source${ext}`);
  }
  return uncheckedResult;
}

/** 按编辑区间守卫的输入（baselineContent 为编辑前内容，用于差集去噪） */
export interface EditedSyntaxGuardInput {
  relPath: string;
  content: string;
  ranges?: readonly SyntaxEditRange[];
  baselineContent?: string;
}

/**
 * 按编辑区间守卫文件语法：
 * - JSON 精确解析；两边都坏时只保留落在编辑区间内的问题；
 * - 脚本按解析诊断差集 + 编辑区间过滤；
 * - 其余扩展名不检查。
 */
export async function guardFileSyntaxForEdit(
  input: EditedSyntaxGuardInput,
): Promise<EditSyntaxGuardResult> {
  const ext = extensionOf(input.relPath);
  if (ext === '.json') {
    const after = guardJsonSyntax(input.content);
    if (after.ok || input.ranges === undefined || input.ranges.length === 0) {
      return after;
    }
    const before =
      input.baselineContent !== undefined ? guardJsonSyntax(input.baselineContent) : undefined;
    // info 编辑前已损坏：无法区分新旧问题，只报告区间内问题；编辑前正常则新错误直接报告
    if (before === undefined || before.ok) {
      return after;
    }
    const within = after.issues.filter((issue) =>
      input.ranges?.some(
        (range) => issue.line >= range.startLine - 2 && issue.line <= range.endLine + 2,
      ),
    );
    return { ...after, ok: within.length === 0, issues: within };
  }
  if (ext !== '' && SYNTAX_GUARD_EXTENSIONS.has(ext)) {
    return guardEditedScriptSyntax({
      content: input.content,
      fileName: `source${ext}`,
      ...(input.ranges !== undefined ? { ranges: input.ranges } : {}),
      ...(input.baselineContent !== undefined ? { baselineContent: input.baselineContent } : {}),
    });
  }
  return uncheckedResult;
}

/** 构建附加到成功返回文本的语法警告段（未检查或无问题时返回 null） */
export function buildSyntaxGuardNotice(
  relPath: string,
  result: EditSyntaxGuardResult,
): string | null {
  if (!result.checked || result.ok) {
    return null;
  }
  // info 启发式来源标注提示性前缀（区分确定性与疑似问题）
  const heuristicPrefix = result.source === 'heuristic' ? '(启发式) ' : '';
  const lines = result.issues
    .slice(0, MAX_SYNTAX_ISSUES)
    .map((issue) => `- line ${issue.line}: ${heuristicPrefix}${issue.message}`);
  return `[syntax errors detected after edit in ${relPath} — fix ONLY the syntax error in the next step; keep the intended change and do not revert it]\n${lines.join('\n')}`;
}
