import { act, renderHook } from '@testing-library/react';
import { useTypewriter } from '../../../../../../agent-chat/src/hooks/useTypewriter';

describe('useTypewriter', () => {
	let frames: FrameRequestCallback[];
	/** rAF 句柄到回调的映射：支持 cancelAnimationFrame 真实移除队列帧 */
	const rafQueue = new Map<number, FrameRequestCallback>();
	const originalRaf = window.requestAnimationFrame;
	const originalCancelRaf = window.cancelAnimationFrame;

	beforeEach(() => {
		frames = [];
		rafQueue.clear();
		let nextRafId = 1;
		window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
			const id = nextRafId;
			nextRafId += 1;
			rafQueue.set(id, callback);
			frames.push(callback);
			return id;
		}) as typeof window.requestAnimationFrame;
		window.cancelAnimationFrame = ((id: number) => {
			const callback = rafQueue.get(id);
			if (callback === undefined) {
				return;
			}
			rafQueue.delete(id);
			const index = frames.indexOf(callback);
			if (index >= 0) {
				frames.splice(index, 1);
			}
		}) as typeof window.cancelAnimationFrame;
	});

	afterEach(() => {
		window.requestAnimationFrame = originalRaf;
		window.cancelAnimationFrame = originalCancelRaf;
	});

	/** 执行当前排队的一帧 */
	function runNextFrame(): void {
		const callback = frames.shift();
		callback?.(16);
	}

	it('文本已追平后停止继续调度 rAF', () => {
		const { result } = renderHook(
			({ text, active }: { text: string; active: boolean }) => useTypewriter(text, active),
			{ initialProps: { text: 'hello', active: true } },
		);

		expect(result.current).toBe('hello');
		expect(frames.length).toBeGreaterThan(0);

		act(() => {
			runNextFrame();
		});

		expect(frames).toHaveLength(0);
		expect(result.current).toBe('hello');
	});

	it('追加文本后重新调度一帧', () => {
		const { rerender } = renderHook(
			({ text, active }: { text: string; active: boolean }) => useTypewriter(text, active),
			{ initialProps: { text: 'hello', active: true } },
		);

		act(() => {
			runNextFrame();
		});
		expect(frames).toHaveLength(0);

		act(() => {
			rerender({ text: 'hello world', active: true });
		});
		expect(frames.length).toBe(1);
	});

	it('超过 MAX_ARRIVALS 上限时截断历史 arrival 并继续正常推进', () => {
		let nowMs = 0;
		const nowSpy = jest.spyOn(performance, 'now').mockImplementation(() => nowMs);
		const { result, rerender } = renderHook(
			({ text, active }: { text: string; active: boolean }) => useTypewriter(text, active),
			{ initialProps: { text: 'a', active: true } },
		);

		// 消化首帧，进入空帧队列
		act(() => {
			runNextFrame();
		});

		// 连续追加超过 MAX_ARRIVALS（600）次：覆盖截断路径
		// 每 8 次追加消费一帧：同一待处理帧期间的多次 rerender 只保留 1 帧（合并调度）
		let text = 'a';
		for (let i = 0; i < 620; i += 1) {
			nowMs += 2;
			text += 'x';
			act(() => {
				rerender({ text, active: true });
			});
			if (i % 8 === 7) {
				act(() => {
					runNextFrame();
				});
			}
		}
		expect(frames.length).toBeLessThanOrEqual(1);

		// 截断路径后打字机仍能推进到追平：逐帧推进并跨帧走时间，直至全显
		let guard = 0;
		while (frames.length > 0 && guard < 2000) {
			guard += 1;
			nowMs += 40;
			act(() => {
				runNextFrame();
			});
		}
		expect(result.current).toBe(text);
		nowSpy.mockRestore();
	});
});
