// info Passes 调度单测：并发合并最多两轮、setup 门、可中断、idle 等待、健康上报

import { createPasses, PASS_INTERVAL_MS } from './passesCore';

/** 可控的延迟 */
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

describe('Passes 调度', () => {
	it('心跳间隔为 2 秒', () => {
		expect(PASS_INTERVAL_MS).toBe(2000);
	});

	it('并发请求最多跑两轮（当前 + 后续）', async () => {
		/** 已跑的轮次 */
		let rounds = 0;
		const passes = createPasses({
			configured: () => true,
			closing: () => false,
			kickEffects: async () => {
				rounds += 1;
				await delay(12);
			},
			evaluateDue: async () => {
				await delay(6);
			},
		});

		// info 100 次并发请求
		for (let i = 0; i < 100; i += 1) {
			passes.request();
		}
		await passes.idle();
		expect(rounds).toBeLessThanOrEqual(2);
		expect(rounds).toBeGreaterThanOrEqual(1);
	});

	it('串行请求逐轮执行', async () => {
		/** 已跑的轮次 */
		let rounds = 0;
		const passes = createPasses({
			configured: () => true,
			closing: () => false,
			kickEffects: () => {
				rounds += 1;
			},
			evaluateDue: () => undefined,
		});

		passes.request();
		await passes.idle();
		const afterFirst = rounds;

		passes.request();
		await passes.idle();
		expect(rounds).toBe(afterFirst + 1);
	});

	it('setup 未完成时不跑', async () => {
		/** 已跑的轮次 */
		let rounds = 0;
		const passes = createPasses({
			configured: () => false,
			closing: () => false,
			kickEffects: () => {
				rounds += 1;
			},
			evaluateDue: () => undefined,
		});

		passes.request();
		await passes.idle();
		expect(rounds).toBe(0);
		expect(passes.passCount).toBe(0);
	});

	it('closing 时不跑', async () => {
		/** 已跑的轮次 */
		let rounds = 0;
		const passes = createPasses({
			configured: () => true,
			closing: () => true,
			kickEffects: () => {
				rounds += 1;
			},
			evaluateDue: () => undefined,
		});

		passes.request();
		await passes.idle();
		expect(rounds).toBe(0);
	});

	it('kickEffects 后若进入 closing 则不再评估', async () => {
		/** 是否已进入关闭 */
		let closing = false;
		/** 评估次数 */
		let evaluations = 0;
		const passes = createPasses({
			configured: () => true,
			closing: () => closing,
			kickEffects: () => {
				closing = true;
			},
			evaluateDue: () => {
				evaluations += 1;
			},
		});

		passes.request();
		await passes.idle();
		expect(evaluations).toBe(0);
	});

	it('失败上报 error，成功上报 ready', async () => {
		/** 健康上报记录 */
		const health: Array<{ state: string; detail: string }> = [];
		/** 首轮是否失败 */
		let failNext = true;
		const passes = createPasses({
			configured: () => true,
			closing: () => false,
			kickEffects: () => {
				if (failNext) {
					failNext = false;
					throw new Error('boom');
				}
			},
			evaluateDue: () => undefined,
			reportHealth: (state) => {
				health.push({ state: state.state, detail: state.detail });
			},
		});

		passes.request();
		await passes.idle();
		expect(health.some((h) => h.state === 'error')).toBe(true);

		passes.request();
		await passes.idle();
		expect(health[health.length - 1].state).toBe('ready');
	});

	it('持续成功时只在 error 恢复后上报一次 ready', async () => {
		/** 健康上报记录 */
		const health: Array<{ state: string }> = [];
		/** 首轮是否失败 */
		let failNext = true;
		const passes = createPasses({
			configured: () => true,
			closing: () => false,
			kickEffects: () => {
				if (failNext) {
					failNext = false;
					throw new Error('boom');
				}
			},
			evaluateDue: () => undefined,
			reportHealth: (state) => {
				health.push({ state: state.state });
			},
		});

		// info 失败 → error，恢复后第一轮报 ready
		passes.request();
		await passes.idle();
		passes.request();
		await passes.idle();
		// info 之后连续成功不应重复上报 ready
		passes.request();
		await passes.idle();
		passes.request();
		await passes.idle();

		expect(health.map((h) => h.state)).toEqual(['error', 'ready']);
	});

	it('start/stop 控制心跳，stop 后不再自动跑', async () => {
		/** 已跑的轮次 */
		let rounds = 0;
		const passes = createPasses(
			{
				configured: () => true,
				closing: () => false,
				kickEffects: () => {
					rounds += 1;
				},
				evaluateDue: () => undefined,
			},
			20,
		);

		passes.start();
		expect(passes.isRunning()).toBe(true);
		await delay(70);
		passes.stop();
		expect(passes.isRunning()).toBe(false);

		const roundsAtStop = rounds;
		expect(roundsAtStop).toBeGreaterThan(0);
		await delay(60);
		expect(rounds).toBe(roundsAtStop);
	});

	it('effectsIdle 在 idle 等待中被调用', async () => {
		/** effectsIdle 调用次数 */
		let idleCalls = 0;
		const passes = createPasses({
			configured: () => true,
			closing: () => false,
			kickEffects: () => undefined,
			evaluateDue: () => undefined,
			effectsIdle: async () => {
				idleCalls += 1;
			},
		});

		passes.request();
		await passes.idle();
		expect(idleCalls).toBeGreaterThan(0);
	});
});
