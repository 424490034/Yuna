/**
 * blobBroker/timeout — 可中止的请求超时包装。
 *
 * 不依赖 `AbortSignal.timeout`（jsdom/旧运行时可能缺失），
 * 用 AbortController + 定时器实现，并在请求结束后清理计时器。
 */

/**
 * 在超时窗口内执行请求；超时后 signal 触发中止。
 * @param timeoutMs 超时毫秒
 * @param run 接收 signal 的执行体
 * @returns 执行体结果
 */
export async function withTimeoutSignal<T>(
	timeoutMs: number,
	run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
	timer.unref?.();
	try {
		return await run(controller.signal);
	} finally {
		clearTimeout(timer);
	}
}
