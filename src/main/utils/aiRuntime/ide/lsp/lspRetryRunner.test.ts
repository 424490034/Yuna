// info 带取消能力的重试执行器单元测试
import { runWithRetry } from './lspRetryRunner';
import type { LspRetryPolicy } from './lspRetryRunner';

/** 构造可重试错误 */
function retryableError(): Error & { code: number } {
	return Object.assign(new Error('cancelled'), { code: -32802 });
}

/** 默认策略 */
function policy(overrides: Partial<LspRetryPolicy> = {}): LspRetryPolicy {
	return {
		retries: 1,
		delayMs: 0,
		shouldRetry: () => true,
		sleep: async () => undefined,
		...overrides,
	};
}

describe('runWithRetry', () => {
	// info 可重试错误在次数上限内继续尝试
	it('可重试错误重试后返回成功结果', async () => {
		let calls = 0;
		const outcome = await runWithRetry({
			attempt: async () => {
				calls += 1;
				if (calls === 1) {
					throw retryableError();
				}
				return 'ok';
			},
			policy: policy(),
		});
		expect(outcome).toEqual({ ok: true, result: 'ok', attempts: 2 });
		expect(calls).toBe(2);
	});

	// info 达到重试上限后返回最终错误
	it('超过重试上限返回最终错误', async () => {
		const outcome = await runWithRetry({
			attempt: async () => {
				throw retryableError();
			},
			policy: policy(),
		});
		expect(outcome.ok).toBe(false);
		expect(outcome.attempts).toBe(2);
		expect(outcome.error).toBeInstanceOf(Error);
	});

	// info 不可重试错误立即结束
	it('不可重试错误只尝试一次', async () => {
		let calls = 0;
		const outcome = await runWithRetry({
			attempt: async () => {
				calls += 1;
				throw new Error('boom');
			},
			policy: policy({ shouldRetry: () => false }),
		});
		expect(outcome.ok).toBe(false);
		expect(calls).toBe(1);
	});

	// info 取消后不再发起新尝试
	it('取消信号触发后停止重试', async () => {
		const controller = new AbortController();
		controller.abort();
		const outcome = await runWithRetry({
			attempt: async () => 'never',
			policy: policy({ signal: controller.signal }),
		});
		expect(outcome).toEqual({ ok: false, attempts: 0, cancelled: true });
	});
});
