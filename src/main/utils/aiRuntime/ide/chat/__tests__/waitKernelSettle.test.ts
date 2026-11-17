/**
 * waitKernelCore 第一批切片单测 — 结算窗口、取消传播与幂等账本。
 *
 * 覆盖：近同时完成在结算窗口内合并、等待期间中止即时返回、
 * 账本对任务与消息的重复消费去重。
 */

import {
	runWaitKernel,
	WaitLedger,
	WAIT_SETTLE_WINDOW_MS,
	type WaitMessageView,
} from '../waitKernelCore';

describe('runWaitKernel 结算窗口', () => {
	it('近同时完成的多个任务在窗口内合并返回', async () => {
		const settled = new Set<string>();
		let polled = 0;
		const startedAt = Date.now();
		const result = await runWaitKernel({
			limitMs: 2_000,
			settleWindowMs: 40,
			pollIntervalMs: 5,
			isReady: () => {
				polled += 1;
				if (polled === 1) {
					settled.add('job-1');
					return true;
				}
				settled.add('job-2');
				return true;
			},
			settledIds: () => [...settled],
		});
		expect(result.outcome).toBe('completed');
		expect(result.settledIds).toEqual(['job-1', 'job-2']);
		expect(Date.now() - startedAt).toBeGreaterThanOrEqual(30);
		expect(WAIT_SETTLE_WINDOW_MS).toBe(1_500);
	});

	it('结算窗口内到达消息时消息优先，不消费任务结果', async () => {
		const result = await runWaitKernel({
			limitMs: 2_000,
			settleWindowMs: 40,
			pollIntervalMs: 5,
			isReady: () => true,
			settledIds: () => ['job-1'],
			drainMessages: () => [{ id: 'm1', from: 'peer', body: 'hi', ts: 1 }],
		});
		expect(result.outcome).toBe('message');
		expect(result.messages?.map((message) => message.id)).toEqual(['m1']);
		expect(result.settledIds ?? []).toEqual([]);
	});
});

describe('runWaitKernel 取消传播', () => {
	it('轮询间隔内中止信号即时打断等待', async () => {
		const controller = new AbortController();
		const startedAt = Date.now();
		setTimeout(() => controller.abort(), 20);
		const result = await runWaitKernel({
			limitMs: 5_000,
			pollIntervalMs: 1_000,
			isReady: () => false,
			signal: controller.signal,
		});
		expect(result.outcome).toBe('aborted');
		expect(Date.now() - startedAt).toBeLessThan(500);
	});
});

describe('WaitLedger 幂等账本', () => {
	it('同一任务只被消费一次', () => {
		const ledger = new WaitLedger();
		expect(ledger.consumeTasks(['a', 'a', 'b'])).toEqual(['a', 'b']);
		expect(ledger.consumeTasks(['a', 'b', 'c'])).toEqual(['c']);
		expect(ledger.consumeTasks(['c'])).toEqual([]);
	});

	it('同一消息只被消费一次', () => {
		const ledger = new WaitLedger();
		const messages: WaitMessageView[] = [
			{ id: 'm1', from: 'peer', body: 'one', ts: 1 },
			{ id: 'm1', from: 'peer', body: 'one', ts: 1 },
			{ id: 'm2', from: 'peer', body: 'two', ts: 2 },
		];
		expect(ledger.consumeMessages(messages).map((message) => message.id)).toEqual(['m1', 'm2']);
		expect(ledger.consumeMessages(messages)).toEqual([]);
	});

	it('内核按账本过滤重复结算 id', async () => {
		const ledger = new WaitLedger();
		const first = await runWaitKernel({
			limitMs: 1_000,
			isReady: () => true,
			settledIds: () => ['job-1'],
			settleWindowMs: 0,
			ledger,
		});
		expect(first.settledIds).toEqual(['job-1']);
		const second = await runWaitKernel({
			limitMs: 1_000,
			isReady: () => true,
			settledIds: () => ['job-1'],
			settleWindowMs: 0,
			ledger,
		});
		expect(second.settledIds).toEqual([]);
	});
});
