/**
 * notifyRateLimitCore 单测 —— 合并计数、窗口过期、不同键隔离、错误放行与定时清理。
 */

import type { NotifyScheduler } from '../../../../chat/asyncNotifyCore';
import {
	NotifyRateLimiter,
	type NotifyRateLimitEmission,
} from '../notifyRateLimitCore';

/** 手动定时器：显式推进合并窗口，避免依赖真实时钟 */
function createManualScheduler(): {
	scheduler: NotifyScheduler;
	tick(): void;
	pending(): number;
} {
	let queue: Array<() => void> = [];
	return {
		scheduler: {
			schedule(run: () => void): { cancel(): void } {
				queue.push(run);
				return {
					cancel: () => {
						queue = queue.filter((item) => item !== run);
					},
				};
			},
		},
		tick(): void {
			const ready = queue;
			queue = [];
			for (const run of ready) run();
		},
		pending(): number {
			return queue.length;
		},
	};
}

/** 创建受测限流器与输出收集器 */
function makeLimiter(
	manual: ReturnType<typeof createManualScheduler>,
	threshold = 3,
): { limiter: NotifyRateLimiter<number>; emissions: NotifyRateLimitEmission<number>[] } {
	const emissions: NotifyRateLimitEmission<number>[] = [];
	const limiter = new NotifyRateLimiter<number>((emission) => emissions.push(emission), {
		windowMs: 1_000,
		threshold,
		scheduler: manual.scheduler,
	});
	return { limiter, emissions };
}

describe('notifyRateLimitCore 通知限流合并', () => {
	it('首次放行，同键重复累计到阈值只汇总一条并带真实合并数', () => {
		const manual = createManualScheduler();
		const { limiter, emissions } = makeLimiter(manual, 3);

		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 1 })).toBe(true);
		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 2 })).toBe(false);
		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 3 })).toBe(false);
		expect(emissions).toEqual([]);

		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 4 })).toBe(false);
		expect(emissions).toEqual([
			{ target: 't', text: 'x', count: 3, error: false, meta: 4 },
		]);
	});

	it('窗口过期结算剩余重复并清理状态，之后同键重新作为首次放行', () => {
		const manual = createManualScheduler();
		const { limiter, emissions } = makeLimiter(manual, 10);

		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 1 })).toBe(true);
		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 2 })).toBe(false);
		expect(limiter.size).toBe(1);

		manual.tick();
		expect(emissions).toEqual([{ target: 't', text: 'x', count: 1, error: false, meta: 2 }]);
		expect(limiter.size).toBe(0);

		expect(limiter.admit({ target: 't', text: 'x', error: false, meta: 3 })).toBe(true);
		expect(limiter.size).toBe(1);
	});

	it('不同目标与不同文本各自独立计数，互不吞没', () => {
		const manual = createManualScheduler();
		const { limiter, emissions } = makeLimiter(manual, 2);

		expect(limiter.admit({ target: 'a', text: 'x', error: false, meta: 1 })).toBe(true);
		expect(limiter.admit({ target: 'b', text: 'x', error: false, meta: 2 })).toBe(true);
		expect(limiter.admit({ target: 'a', text: 'y', error: false, meta: 3 })).toBe(true);
		expect(limiter.size).toBe(3);

		expect(limiter.admit({ target: 'a', text: 'x', error: false, meta: 4 })).toBe(false);
		expect(limiter.admit({ target: 'a', text: 'x', error: false, meta: 5 })).toBe(false);
		expect(emissions).toEqual([
			{ target: 'a', text: 'x', count: 2, error: false, meta: 5 },
		]);
		expect(limiter.size).toBe(3);
	});

	it('错误通知始终立即放行且不占用窗口计数', () => {
		const manual = createManualScheduler();
		const { limiter, emissions } = makeLimiter(manual, 1);

		expect(limiter.admit({ target: 't', text: 'x', error: true, meta: 1 })).toBe(true);
		expect(limiter.admit({ target: 't', text: 'x', error: true, meta: 2 })).toBe(true);
		expect(limiter.size).toBe(0);
		expect(manual.pending()).toBe(0);
		expect(emissions).toEqual([]);
	});

	it('dispose 取消全部定时器并清空键表，不再结算残留', () => {
		const manual = createManualScheduler();
		const { limiter, emissions } = makeLimiter(manual, 10);

		limiter.admit({ target: 't', text: 'x', error: false, meta: 1 });
		limiter.admit({ target: 't', text: 'x', error: false, meta: 2 });
		expect(limiter.size).toBe(1);
		expect(manual.pending()).toBe(1);

		limiter.dispose();
		expect(limiter.size).toBe(0);
		expect(manual.pending()).toBe(0);

		manual.tick();
		expect(emissions).toEqual([]);
	});
});
