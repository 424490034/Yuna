/**
 * writeGuardCore — write_file 前置守卫纯核心（洋葱圈 Core 层）
 * ：两类数据丢失/污染防线——
 * ①截断投影守卫（K1）：待写内容以读投影截断/列宽标记结尾时，判定为
 *   「模型拿不完整读回显当全文回写」；列宽投影任意长度都拒绝，分页投影仅在
 *   可见载荷短于现文件时拒绝（新建文件放行）；
 * ②read-selector 误派发守卫（K8a）：目标路径形如 `a.ts:1-2` / `;` 连列表
 *   （read selector 误当路径传入）且字面文件不存在，拒绝并给正确工具指引。
 */

/** 单条守卫结论（可辨识联合：blocked=true 时 reason 必有文案） */
export type WriteGuardResult =
  | { blocked: true; reason: string }
  | { blocked: false; reason: null };

/** 读投影末尾形态：完整 / 分页截断 / 列宽裁切 / 结构摘要 */
export type ReadProjectionEnd = 'complete' | 'truncated' | 'column-cut' | 'outline';

/** 首行分页括号提示（无方括号包裹的独立形态） */
const FIRST_PAGE_NOTICE_RE = /^\(First \d+ of \d+ lines?; use offset and limit to paginate\.\)$/i;
/** 结构摘要投影末尾（存在折叠块意味着正文行未完整展示） */
const OUTLINE_NOTICE_RE = /^\[outline\] \d+ lines, [1-9]\d* folded blocks?\b/i;
/** 列宽裁切通知（独立或拼接在其他通知之后） */
const COLUMN_CUT_CLAUSE_RE = /\bSome lines truncated to \d+(?:\.\d+)? (?:chars|bytes)\b/i;

/** 取行内方括号通知正文（非方括号包裹返回 null） */
function bracketBody(line: string): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('[') || !trimmed.endsWith(']')) {
    return null;
  }
  return trimmed.slice(1, -1);
}

/** 判定单行是否为读投影截断/分页通知（不含列宽裁切） */
export function isReadTruncationNoticeLine(line: string): boolean {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return false;
  }
  // info 首行分页提示不包裹方括号（结构摘要另行判定）
  if (FIRST_PAGE_NOTICE_RE.test(trimmed)) {
    return true;
  }
  const body = bracketBody(trimmed);
  if (body === null) {
    return false;
  }
  const lower = body.toLowerCase();
  // info 分页总览：Showing … lines/bytes/chars … of/elided（files 分页不算内容投影）
  const showingNotice =
    lower.startsWith('showing ') &&
    (lower.includes(' line') || lower.includes('lines ') || lower.includes('bytes ') || lower.includes(' chars')) &&
    (lower.includes(' of ') || lower.includes(' elided'));
  // info 剩余行提示：More lines in … / N more lines in …. Use … to continue
  const moreNotice =
    (lower.startsWith('more lines in ') || /\b\d+ more lines?\b/.test(lower)) &&
    lower.includes(' in ') &&
    lower.includes('. use ') &&
    lower.trimEnd().endsWith('to continue');
  // info 省略提示：…Nln elided; re-read needed ranges…
  const elidedNotice =
    (body.startsWith('…') || body.startsWith('...')) &&
    lower.includes('ln elided;') &&
    lower.includes('re-read needed ranges');
  // info 超长单行：Line N … exceeds … limit.
  const oversizedNotice =
    body.startsWith('Line ') && body.includes(' exceeds ') && body.includes(' limit.');
  // info 本仓 JSON 查询与字符闸尾注：output truncated at …
  const outputTruncatedNotice = lower.startsWith('output truncated at ');
  return (
    showingNotice ||
    moreNotice ||
    elidedNotice ||
    oversizedNotice ||
    outputTruncatedNotice
  );
}

/** 判定单行是否为列宽裁切通知（cut 行尾部已用省略号替换） */
export function isColumnCutNoticeLine(line: string): boolean {
  return COLUMN_CUT_CLAUSE_RE.test(line) && bracketBody(line) !== null;
}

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

/** 判定投影末尾形态：只考察最后非空行，正文中间出现类似标记不影响判定 */
export function classifyReadProjectionEnd(content: string): ReadProjectionEnd {
  const line = lastNonBlankLine(content);
  if (line.length === 0) {
    return 'complete';
  }
  if (OUTLINE_NOTICE_RE.test(line.trim())) {
    return 'outline';
  }
  if (isColumnCutNoticeLine(line)) {
    return 'column-cut';
  }
  return isReadTruncationNoticeLine(line) ? 'truncated' : 'complete';
}

/** 判定投影末尾是否为读截断/分页/列宽通知 */
export function isTruncatedReadProjection(content: string): boolean {
  return classifyReadProjectionEnd(content) !== 'complete';
}

/**
 * 读投影可见载荷长度（去除末尾通知与分隔空行后的 LF 归一长度）；
 * 末尾不是通知时返回 undefined。列宽裁切同样计入（其 cut 行已丢失尾部）。
 * @param content 读投影回显文本
 */
export function readProjectionPayloadLength(content: string): number | undefined {
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === '') {
    end -= 1;
  }
  if (end === 0 || !isReadTruncationNoticeLine(lines[end - 1])) {
    return undefined;
  }
  // info 跳过通知行及其前的分隔空行，剩余部分即模型可见载荷
  end -= 1;
  while (end > 0 && lines[end - 1].trim() === '') {
    end -= 1;
  }
  return Math.max(0, lines.slice(0, end).join('\n').length);
}

/**
 * 截断投影守卫（K1）：
 * 待写内容以读投影标记结尾时，判断它是否可能覆盖掉未展示的源内容。
 * - 列宽裁切：cut 行尾部已丢失，任意长度都拒绝；
 * - 分页截断：仅当可见载荷短于现文件长度时拒绝，避免误拦合法覆盖；
 * - 新建文件（现文件长度为 0）恒放行。
 * @param content 待写入内容
 * @param existingLength 现文件字符长度（0 表示新建）
 */
export function guardWriteProjection(
  content: string,
  existingLength: number,
): WriteGuardResult {
  const projectionEnd = classifyReadProjectionEnd(content);
  if (existingLength <= 0 || projectionEnd === 'complete') {
    return { blocked: false, reason: null };
  }
  if (projectionEnd === 'column-cut') {
    return {
      blocked: true,
      reason:
        `blocked: the content ends with a read projection column-cap notice, so its cut line tails would replace the full ones. ` +
        `Re-read the cut lines in raw mode and write the complete file, or use edit_file for targeted changes.`,
    };
  }
  if (projectionEnd === 'outline') {
    return {
      blocked: true,
      reason:
        `blocked: the content ends with a structural read outline whose folded blocks omit source lines. ` +
        `Re-read the ranges you need (or use edit_file for targeted changes) and write the full intended content.`,
    };
  }
  const payloadLength = readProjectionPayloadLength(content) ?? content.length;
  if (payloadLength >= existingLength) {
    return { blocked: false, reason: null };
  }
  return {
    blocked: true,
    reason:
      `blocked: the content ends with a read_file truncation/pagination marker and covers less than the existing file ` +
      `(${payloadLength} < ${existingLength} chars) — you are about to overwrite the file with an incomplete read projection. ` +
      `Re-read the omitted ranges with offset/limit (or use edit_file for targeted changes) and write the full intended content.`,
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
