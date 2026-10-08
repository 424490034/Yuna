/**
 * @jest-environment node
 */
import { createExtCrashGuard } from './extCrashGuard';

/** 可手动推进的测试时钟 */
function createClock(start = 0): { now: () => number; advance: (ms: number) => void } {
	let current = start;
	return {
		now: () => current,
		advance: (ms: number) => {
			current += ms;
		},
	};
}

describe('createExtCrashGuard', () => {
	it('同一扩展窗口内崩溃达阈值即熔断', () => {
		const clock = createClock();
		const guard = createExtCrashGuard({ now: clock.now });

		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.isTripped('a.ext')).toBe(false);
		clock.advance(1000);
		expect(guard.reportCrash('a.ext')).toBe(true);
		expect(guard.isTripped('a.ext')).toBe(true);
	});

	it('不同扩展的崩溃计数互不累计', () => {
		const clock = createClock();
		const guard = createExtCrashGuard({ now: clock.now });

		// info 三个不同扩展各崩一次：全局计数会误判熔断，按扩展分组则都不熔断
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.reportCrash('b.ext')).toBe(false);
		expect(guard.reportCrash('c.ext')).toBe(false);
		expect(guard.isTripped('a.ext')).toBe(false);
		expect(guard.isTripped('c.ext')).toBe(false);

		// info 继续让 a.ext 崩到阈值，仅 a.ext 熔断
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.reportCrash('a.ext')).toBe(true);
		expect(guard.isTripped('a.ext')).toBe(true);
		expect(guard.isTripped('b.ext')).toBe(false);
	});

	it('未上报过的扩展视为未熔断', () => {
		const guard = createExtCrashGuard();
		expect(guard.isTripped('never.ext')).toBe(false);
	});

	it('reset 只清目标扩展的计数与熔断态', () => {
		const guard = createExtCrashGuard();
		for (let index = 0; index < 3; index += 1) {
			guard.reportCrash('a.ext');
			guard.reportCrash('b.ext');
		}
		expect(guard.isTripped('a.ext')).toBe(true);
		expect(guard.isTripped('b.ext')).toBe(true);

		guard.reset('a.ext');

		expect(guard.isTripped('a.ext')).toBe(false);
		// info reset 后重新从零计数：单次崩溃不应立即熔断
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.isTripped('b.ext')).toBe(true);
	});

	it('窗口外的历史崩溃不再累计（滑动窗口按扩展独立生效）', () => {
		const clock = createClock();
		const guard = createExtCrashGuard({ now: clock.now, windowMs: 10_000 });

		guard.reportCrash('a.ext');
		clock.advance(11_000);
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.reportCrash('a.ext')).toBe(false);
		expect(guard.isTripped('a.ext')).toBe(false);
	});
});
