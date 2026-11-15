/**
 * blobBroker/timeout — 可中止的请求超时包装。
 *
 * 不依赖 `AbortSignal.timeout`（jsdom/旧运行时可能缺失），
 * 用 AbortController + 定时器实现，并在请求结束后清理计时器；
 * 支持接入会话/请求级取消信号（外部中止立即透传到 fetch）。
 */

/** 判断错误是否由中止引起（AbortError / TimeoutError） */
export function isAbortError(error: unknown): boolean {
	if (!error || typeof error !== 'object') {
		return false;
	}
	const name = (error as { name?: unknown }).name;
	return name === 'AbortError' || name === 'TimeoutError';
}

/**
 * 在超时窗口内执行请求；超时或外部信号中止后 signal 触发中止。
 * @param timeoutMs 超时毫秒
 * @param run 接收 signal 的执行体
 * @param external 外部取消信号（会话/请求级）
 * @returns 执行体结果
 */
export async function withTimeoutSignal<T>(
	timeoutMs: number,
	run: (signal: AbortSignal) => Promise<T>,
	external?: AbortSignal,
): Promise<T> {
	const controller = new AbortController();
	const onExternalAbort = (): void => controller.abort(external?.reason);
	if (external) {
		if (external.aborted) {
			controller.abort(external.reason);
		} else {
			external.addEventListener('abort', onExternalAbort, { once: true });
		}
	}
	const timer = setTimeout(() => controller.abort(), Math.max(1, timeoutMs));
	timer.unref?.();
	try {
		return await run(controller.signal);
	} finally {
		clearTimeout(timer);
		if (external) {
			external.removeEventListener('abort', onExternalAbort);
		}
	}
}
