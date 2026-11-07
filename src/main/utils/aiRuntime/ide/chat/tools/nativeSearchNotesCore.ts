/**
 * nativeSearchNotesCore — 为原生 IDE 检索工具（grep/glob）结果文本补充截断提示的纯核心（无 IO）。
 *
 * 契约：
 * - 命中截断条件时在文本末尾空一行追加提示，其余情况原样返回；
 * - 已包含同类提示时不重复追加；
 * - 不改变入参文本的其他内容。
 */

/** 原生 grep 分页行中的总量下限标记 */
const NATIVE_GREP_TOTAL_MARK_RE = /Showing files \d+-\d+ of \d+\+/;

/** 原生 grep 命中上限提示文案（用于防重复判断） */
const NATIVE_GREP_NOTE_MARK = '(match limit reached';

/** 原生 grep 命中上限提示内容 */
const NATIVE_GREP_NOTE =
  '\n\n(match limit reached — results are INCOMPLETE, not proof of absence; narrow the pattern or paths, or page with skip)';

/** 原生 glob 结果上限提示文案（用于防重复判断） */
const NATIVE_GLOB_NOTE_MARK = '(result limit reached';

/**
 * 原生 grep 结果补充总量上限提示；未命中总量上限时原样返回。
 * @param text 原生 grep 工具返回文本
 */
export function appendNativeGrepTruncationNote(text: string): string {
  // 已包含提示时不重复追加
  if (text.includes(NATIVE_GREP_NOTE_MARK)) {
    return text;
  }

  // 未命中总量下限标记时原样返回
  if (!NATIVE_GREP_TOTAL_MARK_RE.test(text)) {
    return text;
  }

  // 命中标记时在末尾空一行追加提示
  return `${text}${NATIVE_GREP_NOTE}`;
}

/**
 * 原生 glob 结果补充结果数上限提示；未触发结果上限时原样返回。
 * @param text 原生 glob 工具返回文本
 * @param details glob 结果详情（resultLimitReached 为上限值，fileCount 为实际文件数）
 */
export function appendNativeGlobLimitNote(
  text: string,
  details: { resultLimitReached?: unknown; fileCount?: unknown } | undefined,
): string {
  // 已包含提示时不重复追加
  if (text.includes(NATIVE_GLOB_NOTE_MARK)) {
    return text;
  }

  // 上限值不是正数（含缺省/非 number/0）时视为未触发
  if (typeof details?.resultLimitReached !== 'number' || details.resultLimitReached <= 0) {
    return text;
  }

  // 展示数量优先取 fileCount，非 number 时回退用上限值
  const shown =
    typeof details.fileCount === 'number' ? details.fileCount : details.resultLimitReached;

  // 在文本末尾空一行追加提示
  return `${text}\n\n(result limit reached — only the first ${shown} paths are shown; narrow the pattern or scope for the rest)`;
}
