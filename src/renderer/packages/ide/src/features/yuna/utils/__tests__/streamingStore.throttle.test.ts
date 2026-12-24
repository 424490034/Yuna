import { act, renderHook } from '@testing-library/react';
import { streamingStore, useStreaming } from '../../../../../../agent-chat/src/utils/streamingStore';

describe('streamingStore 发布节流', () => {
	let frames: FrameRequestCallback[];
	const originalRaf = window.requestAnimationFrame;
	const originalCancelRaf = window.cancelAnimationFrame;

	beforeEach(() => {
		frames = [];
		window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
			frames.push(callback);
			return frames.length;
		}) as typeof window.requestAnimationFrame;
		window.cancelAnimationFrame = (() => undefined) as typeof window.cancelAnimationFrame;
	});

	afterEach(() => {
		window.requestAnimationFrame = originalRaf;
		window.cancelAnimationFrame = originalCancelRaf;
		streamingStore.flush();
	});

	/** 执行当前排队的一帧 */
	function runNextFrame(): void {
		const callback = frames.shift();
		callback?.(16);
	}

	it('33ms 内的连续 delta 合并到下一次发布', () => {
		const baseNow = performance.now();
		streamingStore.flush();
		const nowSpy = jest.spyOn(performance, 'now');

		const { result } = renderHook(() => useStreaming());
		expect(result.current).toBe('');

		nowSpy.mockReturnValue(baseNow + 1000);
		act(() => {
			streamingStore.setStreaming('a');
			runNextFrame();
		});
		expect(result.current).toBe('a');

		nowSpy.mockReturnValue(baseNow + 1010);
		act(() => {
			streamingStore.setStreaming('ab');
			runNextFrame();
		});
		expect(result.current).toBe('a');
		expect(frames).toHaveLength(1);

		nowSpy.mockReturnValue(baseNow + 1034);
		act(() => {
			runNextFrame();
		});
		expect(result.current).toBe('ab');
		nowSpy.mockRestore();
	});

	it('30fps 间隔生效且跳帧消除：等待超 2 帧强制发布，杜绝高频写入饥饿', () => {
		const baseNow = performance.now();
		// info 重置上一用例遗留的流式内容，保证初始快照为空
		streamingStore.setStreaming('');
		streamingStore.flush();
		// info mock 的 cancelAnimationFrame 不清队列：flush 已取消的重置帧是死帧，需手动移除
		frames.length = 0;
		const nowSpy = jest.spyOn(performance, 'now');

		const { result } = renderHook(() => useStreaming());
		expect(result.current).toBe('');

		// 首次发布建立基准时间戳
		nowSpy.mockReturnValue(baseNow + 2000);
		act(() => {
			streamingStore.setStreaming('a');
			runNextFrame();
		});
		expect(result.current).toBe('a');

		// 间隔内写入：跑帧只保留 pending，不发布（等待帧数 1）
		nowSpy.mockReturnValue(baseNow + 2005);
		act(() => {
			streamingStore.setStreaming('ab');
			runNextFrame();
		});
		expect(result.current).toBe('a');

		// 跳帧消除：等待达 2 帧强制发布（旧语义继续留帧会导致工具卡状态延迟）
		nowSpy.mockReturnValue(baseNow + 2015);
		act(() => {
			runNextFrame();
		});
		expect(result.current).toBe('ab');

		// 正常跨间隔帧照常发布
		nowSpy.mockReturnValue(baseNow + 2060);
		act(() => {
			streamingStore.setStreaming('abc');
			runNextFrame();
		});
		expect(result.current).toBe('abc');
		nowSpy.mockRestore();
	});
});
