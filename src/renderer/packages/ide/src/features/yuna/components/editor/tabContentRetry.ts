/**
 * tabContentRetry：编辑器组面板内容读取失败的自愈重试策略（纯函数，便于单测）。
 * 读取失败不落缓存（防空串固化永久空白），改用「有界重试 + 冷却」避免空闲窗口永久空白。
 */

/** 组面板内容读取失败的最大自动重试次数（有界，防重渲染风暴） */
export const MAX_TAB_CONTENT_RETRY = 3;

/** 读取失败冷却窗口（ms），与 loadTabContent 失败节流保持一致 */
export const TAB_CONTENT_RETRY_DELAY_MS = 5000;

/** 是否还允许重试：attempts 为已发生的重试次数 */
export function shouldRetryTabContent(attempts: number): boolean {
	return attempts < MAX_TAB_CONTENT_RETRY;
}
