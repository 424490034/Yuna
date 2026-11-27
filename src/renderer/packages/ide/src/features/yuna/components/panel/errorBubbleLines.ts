/**
 * errorBubbleLines — 错误气泡折叠纯函数。
 *
 * 超过 8 行时只保留前 8 行，并给出省略行数；未超限原样展示。
 */

/** 错误气泡折叠前展示的最大行数 */
export const ERROR_BUBBLE_MAX_LINES = 8;

/** 错误气泡折叠视图 */
export interface ErrorBubbleView {
  /** 折叠时展示的前缀文本；未折叠时等于原文 */
  visibleText: string;
  /** 被省略的行数 */
  hiddenLines: number;
  /** 是否需要折叠 */
  collapsed: boolean;
}

/**
 * 计算错误气泡的折叠视图。
 * @param content 错误原文
 * @param maxLines 折叠阈值（缺省 ERROR_BUBBLE_MAX_LINES）
 */
export function splitErrorBubbleLines(
  content: string,
  maxLines: number = ERROR_BUBBLE_MAX_LINES,
): ErrorBubbleView {
  // info 统一换行并去掉尾部空行，避免尾部空行触发无意义折叠
  const normalized = content.replace(/\r\n?/g, '\n').replace(/\n+$/g, '');
  const lines = normalized.split('\n');
  const limit = Math.max(1, Math.floor(maxLines));
  if (lines.length <= limit) {
    return { visibleText: content, hiddenLines: 0, collapsed: false };
  }
  return {
    visibleText: lines.slice(0, limit).join('\n'),
    hiddenLines: lines.length - limit,
    collapsed: true,
  };
}
