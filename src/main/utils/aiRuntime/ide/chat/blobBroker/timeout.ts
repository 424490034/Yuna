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

/** 创建中止错误（优先保留信号携带的原始原因） */
function abortErrorOf(signal: AbortSignal): unknown {
	if (signal.reason !== undefined) {
		return signal.reason;
	}
	const error = new Error('The operation was aborted.');
	error.name = 'AbortError';
	return error;
}

/** 取消响应体（已消费/已锁定时忽略失败） */
async function cancelResponseBody(response: Response): Promise<void> {
	try {
		await response.body?.cancel();
	} catch {
		/* 响应体已消费或不可取消 */
	}
}

/**
 * 在超时/取消作用域内读取响应文本。
 * @param response 已返回响应头的响应
 * @param signal 合并了超时与外部取消的信号
 * @returns 响应文本；中止时主动取消响应体并抛出中止错误
 */
export async function readResponseText(
	response: Response,
	signal: AbortSignal,
): Promise<string> {
	if (signal.aborted) {
		// info 不等待 cancel：自定义 body 的 cancel 可能永不 resolve，传入信号已中止必须立即失败
		void cancelResponseBody(response);
		throw abortErrorOf(signal);
	}
	let settled = false;
	return new Promise<string>((resolve, reject) => {
		const onAbort = (): void => {
			if (settled) {
				return;
			}
			settled = true;
			signal.removeEventListener('abort', onAbort);
			void cancelResponseBody(response);
			reject(abortErrorOf(signal));
		};
		signal.addEventListener('abort', onAbort, { once: true });
		response.text().then(
			(text) => {
				if (settled) {
					return;
				}
				settled = true;
				signal.removeEventListener('abort', onAbort);
				resolve(text);
			},
			(error: unknown) => {
				if (settled) {
					return;
				}
				settled = true;
				signal.removeEventListener('abort', onAbort);
				reject(error);
			},
		);
	});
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
