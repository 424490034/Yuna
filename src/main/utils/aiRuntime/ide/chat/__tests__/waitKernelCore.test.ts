/**
 * waitKernelCore 单测 — 等待内核。
 *
 * 覆盖：等待上限归一化（缺省 30 分钟、模型只能传更短）；完成即返回；
 * 消息打断；上限到期；中止打断；结束文案。
 */

import {
	formatWaitOutcome,
	resolveWaitLimit,
	runWaitKernel,
	WAIT_DEFAULT_LIMIT_MS,
	WAIT_MAX_LIMIT_MS,
} from '../waitKernelCore';

describe('resolveWaitLimit', () => {
	it('未提供时取缺省 30 分钟', () => {
		expect(resolveWaitLimit()).toBe(WAIT_DEFAULT_LIMIT_MS);
	});

	it('非法值回落缺省', () => {
		expect(resolveWaitLimit(0)).toBe(WAIT_DEFAULT_LIMIT_MS);
		expect(resolveWaitLimit(Number.NaN)).toBe(WAIT_DEFAULT_LIMIT_MS);
	});

	it('模型只能传更短的上限', () => {
		expect(resolveWaitLimit(1000)).toBe(1000);
		expect(resolveWaitLimit(WAIT_MAX_LIMIT_MS * 10)).toBe(WAIT_MAX_LIMIT_MS);
	});
});

describe('runWaitKernel', () => {
	it('条件就绪时立即返回已完成', async () => {
		const result = await runWaitKernel({
			limitMs: 1000,
			isReady: () => true,
		});
		expect(result.outcome).toBe('completed');
	});

	it('消息到达时打断等待', async () => {
		const result = await runWaitKernel({
			limitMs: 5000,
			isReady: () => false,
			hasMessage: () => true,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('message');
	});

	it('达到上限时按超时结束', async () => {
		const result = await runWaitKernel({
			limitMs: 30,
			isReady: () => false,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('timeout');
	});

	it('中止信号触发时按中止结束', async () => {
		const controller = new AbortController();
		controller.abort();
		const result = await runWaitKernel({
			limitMs: 5000,
			isReady: () => false,
			signal: controller.signal,
			pollIntervalMs: 5,
		});
		expect(result.outcome).toBe('aborted');
	});
});

describe('formatWaitOutcome', () => {
	it('各类结束原因有可辨文案', () => {
		expect(formatWaitOutcome('completed', 'job_1')).toContain('job_1');
		expect(formatWaitOutcome('message')).toContain('message');
		expect(formatWaitOutcome('timeout')).toContain('limit reached');
		expect(formatWaitOutcome('aborted')).toContain('aborted');
	});
});
