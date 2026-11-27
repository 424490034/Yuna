/**
 * errorMessageCore — 守护进程侧统一的错误文案提取。
 *
 * 守护进程的日志、回执与请求失败一律经此转换，避免各处重复拼装同一份逻辑。
 */

/**
 * 提取错误消息。
 * @param error 任意抛出值
 * @returns Error 取其 message，其余转为字符串
 */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}
