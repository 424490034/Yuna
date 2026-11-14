/**
 * compactionDisplaySummaryCore — 压缩卡「显示用短摘要」纯核心（无 IO）。
 *
 * 从完整压缩摘要正文派生一段适合折叠态展示的短文本；
 * 只服务展示层，不参与摘要生成、历史改写与上下文预算。
 */

/** 显示用短摘要默认长度上限（字符） */
export const COMPACTION_DISPLAY_SUMMARY_MAX_CHARS = 120;

/** 短摘要派生选项 */
export interface CompactionDisplaySummaryOptions {
  /** 长度上限（缺省取默认值；非法值回落默认值） */
  maxChars?: number;
}

/**
 * 清理单行展示噪声：去掉 markdown 标题/列表/引用前缀并折叠空白。
 * @param line 原始行
 * @returns 清理后的行（空串表示该行无展示价值）
 */
function cleanSummaryLine(line: string): string {
  return line
    .replace(/^\s{0,3}#{1,6}\s*/, '')
    .replace(/^\s{0,3}[-*+]\s+/, '')
    .replace(/^\s{0,3}>\s*/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 从完整摘要派生显示用短摘要：取首个有内容的行，超长按上限截断并加省略号。
 * @param text 完整摘要正文
 * @param options 派生选项
 * @returns 短摘要；无可用文本返回 undefined
 */
export function buildCompactionDisplaySummary(
  text: string,
  options?: CompactionDisplaySummaryOptions,
): string | undefined {
  const rawMax = options?.maxChars;
  const maxChars =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
      ? Math.floor(rawMax)
      : COMPACTION_DISPLAY_SUMMARY_MAX_CHARS;
  for (const line of String(text ?? '').split(/\r?\n/)) {
    const cleaned = cleanSummaryLine(line);
    if (!cleaned) {
      continue;
    }
    return cleaned.length > maxChars ? `${cleaned.slice(0, maxChars).trimEnd()}…` : cleaned;
  }
  return undefined;
}
