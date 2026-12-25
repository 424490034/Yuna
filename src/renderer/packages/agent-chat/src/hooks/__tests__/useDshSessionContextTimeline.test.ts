import { act, renderHook, waitFor } from '@testing-library/react';
import { useDshSessionContextTimeline } from '../useDshSessionContextTimeline';

/** 构造事件页响应 */
function pageResponse(seqs: number[], hasMore = false) {
	return {
		ok: true,
		window: {
			hasMore,
			entries: seqs.map((seq) => ({
				type: 'event',
				event: { type: 'step/start', seq, time: 1000 + seq, data: { turn: 1, step: seq } },
			})),
		},
	};
}

/** 构造 dsh_session_event 通知载荷 */
function eventNotification(threadId: string, seq: number) {
	return {
		type: 'dsh_session_event',
		threadId,
		event: { type: 'step/start', seq, time: 1000 + seq, data: { turn: 1, step: seq } },
	};
}

describe('useDshSessionContextTimeline', () => {
	/** 宿主桥 invoke mock */
	const invoke = jest.fn();
	/** 聊天订阅退订 mock */
	const unsubscribe = jest.fn();
	/** 最近一次注册的聊天订阅回调 */
	let chatHandler: ((payload: unknown) => void) | null = null;

	beforeEach(() => {
		invoke.mockReset();
		unsubscribe.mockReset();
		chatHandler = null;
		Object.defineProperty(window, 'yunaShell', {
			configurable: true,
			writable: true,
			value: {
				invoke,
				subscribeChat: jest.fn((handler: (payload: unknown) => void) => {
					chatHandler = handler;
					return unsubscribe;
				}),
			},
		});
	});

	afterEach(() => {
		Object.defineProperty(window, 'yunaShell', { configurable: true, writable: true, value: undefined });
	});

	it('完整加载多页历史并按 seq 升序合并', async () => {
		invoke.mockImplementation(async (_channel: string, args: { fromSeq?: number }) => {
			if (args.fromSeq === undefined) {
				return pageResponse([1, 2], true);
			}
			if (args.fromSeq === 0) {
				return pageResponse([0], false);
			}
			return pageResponse([], false);
		});
		const { result } = renderHook(() => useDshSessionContextTimeline('thread-1'));
		await waitFor(() => expect(result.current.events).toHaveLength(3));
		expect(result.current.events.map((event) => event.seq)).toEqual([0, 1, 2]);
		expect(result.current.loading).toBe(false);
		expect(result.current.error).toBeNull();
	});

	it('实时通知触发防抖尾部增量刷新', async () => {
		invoke.mockImplementation(async (_channel: string, args: { fromSeq?: number }) => {
			if (args.fromSeq === undefined) {
				return pageResponse([1, 2], true);
			}
			if (args.fromSeq === 0) {
				return pageResponse([0], false);
			}
			if (args.fromSeq === 3) {
				return pageResponse([3], false);
			}
			return pageResponse([], false);
		});
		const { result } = renderHook(() => useDshSessionContextTimeline('thread-1'));
		await waitFor(() => expect(result.current.events).toHaveLength(3));
		await act(async () => {
			chatHandler?.(eventNotification('thread-1', 3));
		});
		await waitFor(() => expect(result.current.events).toHaveLength(4), { timeout: 2000 });
		expect(result.current.events.map((event) => event.seq)).toEqual([0, 1, 2, 3]);
	});

	it('过滤其他线程通知，卸载后取消订阅', async () => {
		invoke.mockImplementation(async () => pageResponse([0], false));
		const { result, unmount } = renderHook(() => useDshSessionContextTimeline('thread-1'));
		await waitFor(() => expect(result.current.events).toHaveLength(1));
		const callsBefore = invoke.mock.calls.length;
		await act(async () => {
			chatHandler?.(eventNotification('thread-other', 1));
		});
		await new Promise((resolve) => setTimeout(resolve, 350));
		expect(invoke.mock.calls.length).toBe(callsBefore);
		unmount();
		expect(unsubscribe).toHaveBeenCalledTimes(1);
	});

	it('空 sessionId 时不发请求并保持空状态', () => {
		const { result } = renderHook(() => useDshSessionContextTimeline(null));
		expect(result.current).toEqual({ loading: false, error: null, events: [] });
		expect(invoke).not.toHaveBeenCalled();
	});
});
