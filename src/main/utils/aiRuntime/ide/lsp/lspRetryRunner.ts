/**
 * lspRetryRunner — 带取消能力的请求重试执行器。
 *
 * 仅对调用方判定为「可重试」的错误重新发起请求；每次尝试前检查取消信号，
 * 被取消后不再发起新尝试，避免旧请求在新结果到达后继续占用服务器。
 */

/** 重试策略 */
export interface LspRetryPolicy {
	/** 首次失败后的最大重试次数（0 表示不重试） */
	retries: number;
	/** 重试间隔（毫秒） */
	delayMs: number;
	/** 判断错误是否可重试 */
	shouldRetry: (error: unknown) => boolean;
	/** 取消信号（触发后停止重试） */
	signal?: AbortSignal;
	/** 等待实现（测试可注入零延迟） */
	sleep?: (ms: number) => Promise<void>;
}

/** 单次执行结果 */
export interface LspRetryOutcome<T> {
	/** 是否成功拿到结果 */
	ok: boolean;
	/** 成功结果 */
	result?: T;
	/** 最终错误 */
	error?: unknown;
	/** 实际尝试次数 */
	attempts: number;
	/** 是否因取消而提前结束 */
	cancelled?: boolean;
}

/** 默认等待实现 */
function defaultSleep(ms: number): Promise<void> {
	return new Promise((resolve) => {
		setTimeout(resolve, ms);
	});
}

/** 按策略执行请求，返回成功结果或最终错误 */
export async function runWithRetry<T>(input: {
	/** 单次尝试（attempt 从 1 开始） */
	attempt: (attempt: number) => Promise<T>;
	/** 重试策略 */
	policy: LspRetryPolicy;
}): Promise<LspRetryOutcome<T>> {
	const { attempt, policy } = input;
	const sleep = policy.sleep ?? defaultSleep;
	let attempts = 0;
	for (;;) {
		if (policy.signal?.aborted) {
			return { ok: false, attempts, cancelled: true };
		}
		attempts += 1;
		try {
			return { ok: true, result: await attempt(attempts), attempts };
		} catch (error: unknown) {
			if (policy.signal?.aborted) {
				return { ok: false, error, attempts, cancelled: true };
			}
			if (attempts > policy.retries || !policy.shouldRetry(error)) {
				return { ok: false, error, attempts };
			}
			await sleep(policy.delayMs);
		}
	}
}
