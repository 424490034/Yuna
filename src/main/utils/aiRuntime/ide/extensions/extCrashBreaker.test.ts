/**
 * @jest-environment node
 */
import { createExtCrashBreaker } from './extCrashBreaker';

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

describe('createExtCrashBreaker', () => {
	it('默认 60s 窗口内崩溃 3 次触发熔断', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now });

		expect(breaker.recordCrash()).toBe(false);
		clock.advance(1000);
		expect(breaker.recordCrash()).toBe(false);
		expect(breaker.isTripped()).toBe(false);
		clock.advance(1000);
		expect(breaker.recordCrash()).toBe(true);
		expect(breaker.isTripped()).toBe(true);
	});

	it('窗口外的历史崩溃不再累计（滑动窗口）', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now });

		breaker.recordCrash();
		clock.advance(61_000);
		breaker.recordCrash();
		// info 首次崩溃已滑出 60s 窗口，仅剩 1 次
		expect(breaker.crashCount()).toBe(1);
		expect(breaker.isTripped()).toBe(false);

		clock.advance(1000);
		// info 窗口内累计仅 2 次，不应熔断——若未滑动窗口（错误累计 3 次）此处会熔断
		expect(breaker.recordCrash()).toBe(false);
		expect(breaker.isTripped()).toBe(false);
	});

	it('熔断后继续崩溃仍返回已熔断（幂等）', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now });

		for (let index = 0; index < 3; index += 1) {
			breaker.recordCrash();
			clock.advance(100);
		}
		expect(breaker.isTripped()).toBe(true);
		expect(breaker.recordCrash()).toBe(true);
		expect(breaker.isTripped()).toBe(true);
	});

	it('reset 清空计数与熔断态', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now });
		for (let index = 0; index < 3; index += 1) {
			breaker.recordCrash();
		}
		expect(breaker.isTripped()).toBe(true);

		breaker.reset();

		expect(breaker.isTripped()).toBe(false);
		expect(breaker.crashCount()).toBe(0);
		expect(breaker.recordCrash()).toBe(false);
	});

	it('可配置窗口与阈值', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now, windowMs: 1000, threshold: 2 });

		expect(breaker.recordCrash()).toBe(false);
		clock.advance(500);
		expect(breaker.recordCrash()).toBe(true);
	});

	it('crashCount 只统计窗口内次数', () => {
		const clock = createClock();
		const breaker = createExtCrashBreaker({ now: clock.now, windowMs: 10_000 });

		breaker.recordCrash();
		clock.advance(3000);
		breaker.recordCrash();
		expect(breaker.crashCount()).toBe(2);
		clock.advance(8000);
		// info 首次崩溃已滑出 10s 窗口，第二次仍在窗口内
		expect(breaker.crashCount()).toBe(1);
		clock.advance(3000);
		// info 第二次崩溃亦滑出窗口
		expect(breaker.crashCount()).toBe(0);
	});
});
