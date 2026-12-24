// sideLiveStreamStore 单测：rAF 合帧发布、无订阅者直写、reset/flushNow 语义、低档间隔门控
// info 定时策略：仅 fake setTimeout/Date（doNotFake 排除 rAF），帧回调由手动队列确定性驱动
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
		jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
		jest.setSystemTime(0);
		const store = createSideLiveStore({ flushIntervalMs: 250 });
		const listener = jest.fn();
		const unsub = store.subscribe(listener);
		store.update('text', 'a');

		flushFrames(); // 首帧到期：未到 250ms 间隔 → 回退定时器补发布
		expect(listener).not.toHaveBeenCalled();

		jest.advanceTimersByTime(300); // 低档回退定时器到点
		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('a');

		store.update('text', (prev) => prev + 'b');
		flushFrames(); // 距上次发布 0ms < 250ms → 延后
		expect(listener).toHaveBeenCalledTimes(1);

		jest.advanceTimersByTime(300); // 回退定时器到点
		expect(listener).toHaveBeenCalledTimes(2);
		expect(store.getSnapshot().text).toBe('ab');

		unsub();
		jest.useRealTimers();
	});
});

describe('sideLiveStreamStore 运行时档位切换', () => {
	it('setFlushIntervalMs 运行时切换低档/高档', () => {
		jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
		jest.setSystemTime(0);
		const store = createSideLiveStore();
		const listener = jest.fn();
		const unsub = store.subscribe(listener);

		// 高档默认：首帧即发布
		store.update('text', 'a');
		flushFrames();
		expect(listener).toHaveBeenCalledTimes(1);

		// 运行时切低档：间隔未到时帧回调延后
		store.setFlushIntervalMs(250);
		store.update('text', (prev) => prev + 'b');
		flushFrames();
		expect(listener).toHaveBeenCalledTimes(1);
		jest.advanceTimersByTime(300);
		expect(listener).toHaveBeenCalledTimes(2);
		expect(store.getSnapshot().text).toBe('ab');

		// 切回高档：首帧立即发布
		store.setFlushIntervalMs(undefined);
		store.update('text', (prev) => prev + 'c');
		flushFrames();
		expect(listener).toHaveBeenCalledTimes(3);
		expect(store.getSnapshot().text).toBe('abc');

		unsub();
		jest.useRealTimers();
	});

	it('flushNow 绕过低档间隔立即发布', () => {
		jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
		jest.setSystemTime(0);
		const store = createSideLiveStore({ flushIntervalMs: 250 });
		const listener = jest.fn();
		const unsub = store.subscribe(listener);

		store.update('text', 'a');
		flushFrames(); // 首帧到期：低档间隔未到 → 回退定时器挂起
		expect(listener).not.toHaveBeenCalled();

		// flushNow 绕过间隔立即发布
		store.flushNow();
		expect(listener).toHaveBeenCalledTimes(1);
		expect(store.getSnapshot().text).toBe('a');

		// 回退定时器已清理：后续推进不重复发布
		jest.advanceTimersByTime(1000);
		expect(listener).toHaveBeenCalledTimes(1);

		unsub();
		jest.useRealTimers();
	});

	it('高档发布后切低档：未到间隔的首帧延后（lastPublishAt 门控）', () => {
		jest.useFakeTimers({ doNotFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
		// 非 0 时钟起点：与初始 lastPublishAt=0 区分，锁死 commit 更新时间戳的语义
		jest.setSystemTime(1000);
		const store = createSideLiveStore();
		const listener = jest.fn();
		const unsub = store.subscribe(listener);

		store.update('text', 'a');
		flushFrames(); // 高档首帧立即发布，lastPublishAt=1000
		expect(listener).toHaveBeenCalledTimes(1);

		store.setFlushIntervalMs(250);
		store.update('text', (prev) => prev + 'b');
		flushFrames(); // wait = 1000+250-1000 = 250 > 0 → 延后
		expect(listener).toHaveBeenCalledTimes(1);

		jest.advanceTimersByTime(300); // 回退定时器到点发布
		expect(listener).toHaveBeenCalledTimes(2);
		expect(store.getSnapshot().text).toBe('ab');

		unsub();
		jest.useRealTimers();
	});
});
