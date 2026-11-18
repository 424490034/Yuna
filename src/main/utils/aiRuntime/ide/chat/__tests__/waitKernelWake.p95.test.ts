/**
 * @jest-environment node
 */
/**
 * W3 唤醒延迟实测：目标结算到 wait 工具返回的真实墙钟 p95。
 * 使用真实等待内核与真实事件订阅，不注入轮询替身。
 */

import { createSubAgentRegistry } from '../subAgentCore';
import {
	runWaitKernel,
	WAIT_SETTLE_WINDOW_MS,
	type WaitWakeSource,
} from '../waitKernelRun';

/** 计算百分位（输入无需预排序） */
function percentile(values: readonly number[], ratio: number): number {
	if (values.length === 0) {
		return 0;
	}
	const sorted = [...values].sort((left, right) => left - right);
	const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1));
	return sorted[index] ?? 0;
}

describe('W3 结算到 wait 返回 p95', () => {
	it('50 次真实结算唤醒 p95 ≤ 200ms，且不重复上报', async () => {
		const samples: number[] = [];
		const iterations = 50;
		const threadId = 'thread-w3-p95';
		const registry = createSubAgentRegistry();
		// info 使用单调高精度时钟，避免同毫秒内唤醒被记为 0ms
		const now = (): number => performance.now();
		for (let index = 0; index < iterations; index += 1) {
			const task = registry.create(threadId, `W3 等待目标 ${index}`);
			const settledIds = [task.id];
			const wake: WaitWakeSource = {
				subscribe: (listener) => registry.subscribeSettlement(threadId, listener),
			};
			const waiting = runWaitKernel({
				limitMs: 2_000,
				pollIntervalMs: 50,
				settleWindowMs: WAIT_SETTLE_WINDOW_MS,
				subject: 'the sub-agent task',
				rung: 4,
				nextWindowMs: 300_000,
				isReady: () => registry.get(task.id)?.status !== 'running',
				settledIds: () =>
					registry.get(task.id)?.status !== 'running' ? settledIds : [],
				isFullySettled: () => registry.get(task.id)?.status !== 'running',
				wake,
			});
			// info 真实异步结算：让 wait 先进入事件等待，再通过注册表结算并记录墙钟
			await new Promise<void>((resolve) => setTimeout(resolve, 5));
			const settledAt = now();
			registry.finish(task.id, 'completed', 'W3 完成');
			const result = await waiting;
			const elapsed = now() - settledAt;
			samples.push(Math.max(0, elapsed));
			expect(result.outcome).toBe('completed');
			expect(result.settledIds).toEqual(settledIds);
		}
		const p50 = percentile(samples, 0.5);
		const p95 = percentile(samples, 0.95);
		const max = Math.max(...samples);
		// info 实测数值写入测试输出，供证据落档
		console.log(
			`[W3] 结算→wait 返回延迟：p50=${p50}ms p95=${p95}ms max=${max}ms samples=${iterations}`,
		);
		expect(p95).toBeLessThanOrEqual(200);
		expect(max).toBeLessThanOrEqual(500);
	});
});
