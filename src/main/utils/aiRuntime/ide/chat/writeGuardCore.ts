/**
 * writeGuardCore — write_file 前置守卫纯核心（洋葱圈 Core 层）
 * ：两类数据丢失/污染防线——
 * ①截断投影守卫（K1）：待写内容以 read_file 截断标记结尾且短于现文件，
 *   判定为「模型拿截断读回显当全文回写」，拒绝并给重取指引；
 * ②read-selector 误派发守卫（K8a）：目标路径形如 `a.ts:1-2` / `;` 连列表
 *   （read selector 误当路径传入）且字面文件不存在，拒绝并给正确工具指引。
 */

/** 单条守卫结论（可辨识联合：blocked=true 时 reason 必有文案） */
export type WriteGuardResult =
  | { blocked: true; reason: string }
  | { blocked: false; reason: null };

/** read_file 截断/分页标记（header 分页提示 + footer 两种截断尾注） */
const READ_TRUNCATION_MARKERS: RegExp[] = [
  /\(First \d+ of \d+ lines; use offset and limit to paginate\.\)\s*$/,
  /\[output truncated at \d+ chars \(minified\/overlong line\); use grep[^\]]*\]\s*$/,
  /\[showing lines \d+-\d+ of \d+; use offset=\d+ to continue\]\s*$/,
];

/** 读工具的分页/截断通知（按末尾非空行判定） */
const READ_TRUNCATION_NOTICE_LINES: RegExp[] = [
  /^\[Showing (?=[^\]]*\b(?:lines?|bytes)\b)[^\]]*\bof\b[^\]]*\]$/i,
  /^\[Showing line .*\]$/i,
  /^\[\d+ more lines? in .* to continue\]$/i,
  /^\[More lines in .* to continue\]$/i,
  /^\[[^\]]*\d+ ln elided; re-read needed ranges\]$/i,
  /^\[Line \d+ .*exceeds .* limit.*\]$/i,
];

/**
 * 列宽截断通知：`[Some lines truncated to 512 chars]`，
 * 或与分页通知组合后的 `[Showing lines 1-4 of 5. … Some lines truncated to 512 chars]`。
 * 长行被截成 `…` 后长度不再能证明投影完整，写回必须无条件拒绝。
 */
const COLUMN_TRUNCATION_NOTICE =
  /^\[Some lines truncated to -?\d+(?:\.\d+)?(?:e[+-]\d+)? (?:chars|bytes)(?:\. .*)?\]$/u;
const COLUMN_TRUNCATION_IN_NOTICE =
  /^\[.*Some lines truncated to -?\d+(?:\.\d+)?(?:e[+-]\d+)? (?:chars|bytes)(?:\. .*)?\]$/u;

/** 取文本末个非空行（去尾部空白，按 CR/LF 回溯，不整串 split） */
function lastNonBlankLine(content: string): string {
  const trimmed = content.trimEnd();
  if (trimmed.length === 0) {
    return '';
  }
  const lf = trimmed.lastIndexOf('\n');
  const cr = trimmed.lastIndexOf('\r');
  return trimmed.slice(Math.max(lf, cr) + 1);
}

/** 判定投影末尾是否为列宽截断通知（含组合通知里的列宽条款） */
export function isColumnCutProjection(content: string): boolean {
  const line = lastNonBlankLine(content).trim();
  return COLUMN_TRUNCATION_NOTICE.test(line) || COLUMN_TRUNCATION_IN_NOTICE.test(line);
}

/** 判定投影末尾是否为读截断/分页通知（不含列宽通知本身） */
export function isTruncatedReadProjection(content: string): boolean {
  const line = lastNonBlankLine(content).trim();
  if (line.length === 0) {
    return false;
  }
  return (
    READ_TRUNCATION_MARKERS.some((re) => re.test(line)) ||
    READ_TRUNCATION_NOTICE_LINES.some((re) => re.test(line))
  );
}

/**
 * 截断投影守卫（K1）：
 * 待写内容以 read_file 截断/分页标记结尾、且现文件比待写内容长时，
 * 判定为「截断读回显被当全文回写」——放行会静默截断覆盖真实文件，拒绝。
 * @param content 待写入内容
 * @param existingLength 现文件字符长度（0 表示新建，新建无投影风险恒放行）
 */
export function guardWriteProjection(
  content: string,
  existingLength: number,
): WriteGuardResult {
  if (existingLength <= 0) {
    return { blocked: false, reason: null };
  }
  // info 列宽截断行以 `…` 替代尾部，长度不再能证明投影完整：无条件拒绝
  if (isColumnCutProjection(content)) {
    return {
      blocked: true,
      reason:
        `blocked: the content ends with a read column-cap notice (long lines were shown cut), so writing it back ` +
        `would replace the full lines with truncated echoes. Re-read the cut lines in full and write the complete file, ` +
        `or use edit_file for targeted changes.`,
    };
  }
  if (existingLength <= content.length || !isTruncatedReadProjection(content)) {
    return { blocked: false, reason: null };
  }
  return {
    blocked: true,
    reason:
      `blocked: the content ends with a read_file truncation/pagination marker and is shorter than the existing file ` +
      `(${content.length} < ${existingLength} chars) — you are about to overwrite the file with a truncated read echo. ` +
      `Re-read the file with offset/limit segments (or use edit_file for targeted changes) and write the full intended content.`,
  };
}

/**
 * read-selector 误派发守卫（K8a）：
 * 目标路径形如 `a.ts:1-2` / `a.ts:10`（read selector 误作路径）或 `;` 连接的多路径列表，
 * 且字面路径不存在时拒绝并指引正确工具。
 * @param relPath 待写目标路径
 * @param literalExists 字面路径（原样）在磁盘上是否已存在
 */
export function guardReadSelectorWrite(
  relPath: string,
  literalExists: boolean,
): WriteGuardResult {
  if (literalExists) {
    return { blocked: false, reason: null };
  }
  // info 行号 selector：路径 + 冒号行号（可选 -行号 区间）
  const lineSelectorRe = /^[^:\s]+\.[a-zA-Z0-9]+:\d+(?:-\d+)?$/;
  // info 分号连接的多路径列表（read selector 的多文件形态）
  const multiPathList = relPath.includes(';') && relPath.includes('.');
  if (!lineSelectorRe.test(relPath) && !multiPathList) {
    return { blocked: false, reason: null };
  }
  return {
    blocked: true,
    reason:
      `blocked: '${relPath}' looks like a read selector (path:lines or a multi-path list), not a literal file path, and no such file exists. ` +
      `Write one real file per write_file call (e.g. 'a.ts'); use read_file with offset/limit to inspect, or edit_file for targeted changes.`,
  };
}

/** edit 结果文本预算（防超长 notices 撑爆工具结果） */
export const EDIT_RESULT_MAX_CHARS = 32 * 1024;

/** edit 结果预算钳制（K8b）：超限截断并附省略标注 */
export function clampEditResultText(text: string): string {
  if (text.length <= EDIT_RESULT_MAX_CHARS) {
    return text;
  }
  return `${text.slice(0, EDIT_RESULT_MAX_CHARS)}\n[edit result truncated at ${EDIT_RESULT_MAX_CHARS} chars — narrow the change or split into multiple edits]`;
}
