/**
 * streamingStore 降频与跳帧消除测试（rAF 与 performance.now 经 jest 桩控制）。
 */
import type * as StreamingStoreModule from '../../../../../../agent-chat/src/utils/streamingStore';

/** 被测模块句柄（beforeEach 中 resetModules 后重新加载，隔离模块级节流状态） */
let mod: typeof StreamingStoreModule;

/** 手动驱动 rAF 队列（jsdom 无真实帧时钟） */
let rafQueue: Map<number, FrameRequestCallback> = new Map();
let rafSeq = 1;
beforeEach(() => {
	jest.resetModules();
	// 重新加载模块：清空模块级 lastPublishAt / pendingFrames / committed 状态
	// eslint-disable-next-line @typescript-eslint/no-require-imports
	mod = require('../../../../../../agent-chat/src/utils/streamingStore') as typeof StreamingStoreModule;
	rafQueue = new Map();
	rafSeq = 1;
	jest.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
		const id = rafSeq++;
		rafQueue.set(id, cb);
		return id;
	});
	jest.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
		rafQueue.delete(id);
	});
	jest.spyOn(performance, 'now').mockReturnValue(0);
	mod.setStreamingActiveVisible(true);
});

/** 触发全部挂起帧并把时钟前推 advanceMs */
function fireFrame(advanceMs: number) {
	const now = performance.now();
	jest.mocked(performance.now).mockReturnValue(now + advanceMs);
	const entries = [...rafQueue.entries()];
	rafQueue.clear();
	for (const [, cb] of entries) cb(now + advanceMs);
}

describe('streamingStore 双档降频', () => {
	it('激活档：30ms 间隔内的多次写入单帧一次发布', () => {
		let notified = 0;
		const unsub = mod.subscribeStreaming(() => {
			notified += 1;
		});
		mod.streamingStore.setStreaming((s) => s + 'a');
		fireFrame(5); // 距上次发布 5ms < 33ms → 跳过但重排
		expect(notified).toBe(0);
		fireFrame(30); // 累计 35ms ≥ 33ms → 发布
		expect(notified).toBe(1);
		unsub();
	});

	it('非激活档：250ms 间隔生效，flush 永不降频', () => {
		mod.setStreamingActiveVisible(false);
		let notified = 0;
		const unsub = mod.subscribeStreaming(() => {
			notified += 1;
		});
		mod.streamingStore.setStreaming((s) => s + 'a');
		fireFrame(50); // < 250ms → 跳过
		expect(notified).toBe(0);
		fireFrame(200); // 累计 250ms → 发布
		expect(notified).toBe(1);
		mod.streamingStore.setStreaming((s) => s + 'b');
		mod.streamingStore.flush(); // 终态强制
		expect(notified).toBe(2);
		unsub();
	});

	it('跳帧消除：连续帧写入第 2 帧必发布（无饥饿）', () => {
		let notified = 0;
		const unsub = mod.subscribeStreaming(() => {
			notified += 1;
		});
		mod.streamingStore.setStreaming((s) => s + 'a');
		fireFrame(5); // 第 1 帧：间隔不足，跳过（等待帧数=1）
		fireFrame(5); // 第 2 帧：等待 ≥2 帧 → 强制发布
		expect(notified).toBe(1);
		unsub();
	});

	it('切回激活立即发布滞留 pending', () => {
		mod.setStreamingActiveVisible(false);
		let notified = 0;
		const unsub = mod.subscribeStreaming(() => {
			notified += 1;
		});
		mod.streamingStore.setStreaming((s) => s + 'a');
		fireFrame(50); // 非激活档跳过
		expect(notified).toBe(0);
		mod.setStreamingActiveVisible(true); // 切回 → 立即发布
		expect(notified).toBe(1);
		unsub();
	});
});
