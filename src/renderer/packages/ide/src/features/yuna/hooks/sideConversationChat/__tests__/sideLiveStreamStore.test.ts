// sideLiveStreamStore 单测：rAF 合帧发布、无订阅者直写、reset/flushNow 语义

import { createSideLiveStore } from '../sideLiveStreamStore';

/** 帧回调队列（测试用可控 rAF） */
let frameQueue: Map<number, () => void>;
/** 下一帧句柄 */
let nextFrameId: number;

/** 执行并清空当前所有挂起帧 */
function flushFrames(): void {
	const pending = Array.from(frameQueue.values());
	frameQueue.clear();
	for (const run of pending) {
		run();
	}
}

beforeEach(() => {
	frameQueue = new Map();
	nextFrameId = 1;
	jest.spyOn(global, 'requestAnimationFrame').mockImplementation((cb: FrameRequestCallback) => {
		const id = nextFrameId;
		nextFrameId += 1;
		frameQueue.set(id, () => cb(performance.now()));
		return id;
	});
	jest.spyOn(global, 'cancelAnimationFrame').mockImplementation((id: number) => {
		frameQueue.delete(id);
	});
});

afterEach(() => {
	jest.restoreAllMocks();
});

describe('sideLiveStreamStore 合帧发布', () => {
	it('多次切片更新合并为每帧一次通知', () => {
		const store = createSideLiveStore();
		const listener = jest.fn();
		store.subscribe(listener);

		store.update('text', 'a');
		store.update('text', (prev) => `${prev}b`);
		store.update('thinking', '思考');

		expect(listener).not.toHaveBeenCalled();
		expect(store.getSnapshot().text).toBe('');

		flushFrames();

		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('ab');
		expect(store.getSnapshot().thinking).toBe('思考');
	});

	it('无订阅者时直接推进快照且不调度帧', () => {
		const store = createSideLiveStore();
		store.update('text', 'x');
		expect(frameQueue.size).toBe(0);
		expect(store.getSnapshot().text).toBe('x');
	});

	it('reset 立即发布空状态并取消挂起帧', () => {
		const store = createSideLiveStore();
		const listener = jest.fn();
		store.subscribe(listener);
		store.update('text', 'x');
		expect(frameQueue.size).toBe(1);

		store.reset();

		expect(frameQueue.size).toBe(0);
		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('');
	});

	it('flushNow 立即发布挂起更新并取消挂起帧', () => {
		const store = createSideLiveStore();
		const listener = jest.fn();
		store.subscribe(listener);
		store.update('text', 'y');

		store.flushNow();

		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('y');
		expect(frameQueue.size).toBe(0);
	});
});

describe('sideLiveStreamStore 非激活档位', () => {
	it('低档间隔未到时合帧延后，跨间隔后发布', () => {
		jest.useFakeTimers();
		jest.setSystemTime(0);
		const store = createSideLiveStore({ flushIntervalMs: 250 });
		const listener = jest.fn();
		const unsub = store.subscribe(listener);
		store.update('text', 'a');

		flushFrames(); // 首帧到期：未到 250ms 间隔 → setTimeout 重排
		expect(listener).not.toHaveBeenCalled();

		jest.advanceTimersByTime(300); // 低档回退定时器到点
		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('a');

		store.update('text', 'ab');
		flushFrames();
		jest.advanceTimersByTime(300); // 距上次发布 300ms ≥ 250ms → 首帧即发布
		expect(listener).toHaveBeenCalledTimes(2);

		unsub();
		jest.useRealTimers();
	});
});
