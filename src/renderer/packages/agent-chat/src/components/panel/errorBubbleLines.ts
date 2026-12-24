/**
 * errorBubbleLines — 错误气泡与错误横幅折叠纯函数。
 *
 * transcript 错误气泡超过 8 行时只保留前 8 行；失败轮错误横幅摘要最多 4 行。
 * 两者共用同一套折叠算法，仅阈值按场景拆分。
 */

/** transcript 错误气泡折叠前展示的最大行数 */
export const ERROR_BUBBLE_MAX_LINES = 8;

/** 失败轮错误横幅摘要展示的最大行数 */
export const ERROR_BANNER_MAX_LINES = 4;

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

/**
 * 计算失败轮错误横幅的摘要视图（默认 4 行）。
 * @param content 错误原文
 * @param maxLines 摘要阈值（缺省 ERROR_BANNER_MAX_LINES）
 */
export function splitErrorBannerLines(
  content: string,
  maxLines: number = ERROR_BANNER_MAX_LINES,
): ErrorBubbleView {
  // info 横幅与 transcript 共用折叠算法，仅阈值不同
  return splitErrorBubbleLines(content, maxLines);
}
