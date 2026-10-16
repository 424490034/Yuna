/**
 * lspWarmCore 测试 — 预热状态机：单飞、超时重触发、失败退避、重置
 */
import { createLspWarmTracker } from './lspWarmCore';

/** 可控时钟（毫秒） */
function makeClock(start = 1000): { now: () => number; advance: (ms: number) => void } {
	let t = start;
	return {
		now: () => t,
		advance: (ms) => {
			t += ms;
		},
	};
}

describe('createLspWarmTracker', () => {
	it('cold 起步：beginWarm 触发并进入 warming 窗口', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		expect(tracker.status('/ws')).toBe('cold');
		expect(tracker.isWarming('/ws')).toBe(false);
		expect(tracker.beginWarm('/ws')).toBe(true);
		expect(tracker.status('/ws')).toBe('warming');
		expect(tracker.isWarming('/ws')).toBe(true);
	});

	it('预热窗口内重复触发被拒（单飞）', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		expect(tracker.beginWarm('/ws')).toBe(true);
		clock.advance(1000);
		expect(tracker.beginWarm('/ws')).toBe(false);
	});

	it('成功后 ready 且不再触发', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		tracker.beginWarm('/ws');
		tracker.settleWarm('/ws', true);
		expect(tracker.status('/ws')).toBe('ready');
		expect(tracker.isWarming('/ws')).toBe(false);
		expect(tracker.beginWarm('/ws')).toBe(false);
	});

	it('失败后进入退避窗口，退避结束可重试', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now, failureBackoffMs: 3000 });
		tracker.beginWarm('/ws');
		tracker.settleWarm('/ws', false);
		expect(tracker.status('/ws')).toBe('failed');
		expect(tracker.isWarming('/ws')).toBe(false);
		clock.advance(2999);
		expect(tracker.beginWarm('/ws')).toBe(false);
		clock.advance(1);
		expect(tracker.beginWarm('/ws')).toBe(true);
		expect(tracker.status('/ws')).toBe('warming');
	});

	it('预热超时视为未热：isWarming 落 false 且允许重新触发（懒加载兜底语义）', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now, warmupTimeoutMs: 5000 });
		expect(tracker.beginWarm('/ws')).toBe(true);
		clock.advance(5000);
		expect(tracker.isWarming('/ws')).toBe(false);
		expect(tracker.status('/ws')).toBe('warming');
		expect(tracker.beginWarm('/ws')).toBe(true);
	});

	it('迟到的 settle 只生效于 warming 状态：ready 后失败不降级', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		tracker.beginWarm('/ws');
		tracker.settleWarm('/ws', true);
		tracker.settleWarm('/ws', false);
		expect(tracker.status('/ws')).toBe('ready');
	});

	it('未 known 的根 settle 为 no-op', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		tracker.settleWarm('/ghost', true);
		expect(tracker.status('/ghost')).toBe('cold');
	});

	it('根键规范化：斜杠与尾斜杠等价同键', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		expect(tracker.beginWarm('\\ws\\')).toBe(true);
		expect(tracker.isWarming('/ws')).toBe(true);
		expect(tracker.beginWarm('/ws/')).toBe(false);
	});

	it('reset 清空全部状态（worker 回收后回到 cold）', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		tracker.beginWarm('/ws');
		tracker.settleWarm('/ws', true);
		tracker.reset();
		expect(tracker.status('/ws')).toBe('cold');
		expect(tracker.beginWarm('/ws')).toBe(true);
	});

	it('reset 后迟到的 settle 为 no-op（不把已回收的 worker 标记为 ready/failed）', () => {
		const clock = makeClock();
		const tracker = createLspWarmTracker({ now: clock.now });
		tracker.beginWarm('/ws');
		tracker.reset();
		tracker.settleWarm('/ws', true);
		expect(tracker.status('/ws')).toBe('cold');
		tracker.settleWarm('/ws', false);
		expect(tracker.beginWarm('/ws')).toBe(true);
	});
});
