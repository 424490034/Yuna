/**
 * useAgentFileRangePreview 测试 — 大文本按字节区间续读、回退、错误重试、二进制与过期响应丢弃。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES, useAgentFileRangePreview } from '../../../../../../agent-chat/src/hooks/useAgentFileRangePreview';
import type { AgentFilePreviewState } from '../../../../../../agent-chat/src/hooks/useAgentFileReview';

/** 构造首窗口已截断的预览状态 */
function makePreview(overrides: Partial<AgentFilePreviewState> = {}): AgentFilePreviewState {
	return {
		relPath: 'big.log',
		loading: false,
		content: 'AAAA',
		diff: '',
		isBinary: false,
		previewKind: 'large',
		fileSize: 10,
		unsupportedReason: null,
		readError: null,
		additions: 0,
		deletions: 0,
		reviewMode: 'readonly',
		truncated: true,
		nextOffset: 4,
		totalBytes: 10,
		previewToken: 1,
		...overrides,
	};
}

/** 构造 shell 桩：把 invoke 透传给测试提供的处理函数 */
function makeShell(
	handler: (channel: string, rel: string, options: Record<string, unknown>) => Promise<unknown>
): NonNullable<Window['yunaShell']> {
	const invoke = jest.fn(async (channel: string, ...args: unknown[]) =>
		handler(
			channel,
			String(args[0] ?? ''),
			(args[1] ?? {}) as Record<string, unknown>
		)
	);
	return { invoke } as unknown as NonNullable<Window['yunaShell']>;
}

describe('useAgentFileRangePreview', () => {
	it('首窗口截断后按 nextOffset 链式续读并透传 rootKey', async () => {
		const calls: Array<{ offset: number; length: number; rootKey?: string }> = [];
		const shell = makeShell(async (_channel, _rel, options) => {
			const offset = Number(options.offset ?? 0);
			calls.push({
				offset,
				length: Number(options.length),
				rootKey: typeof options.rootKey === 'string' ? options.rootKey : undefined,
			});
			if (offset === 4) {
				return { ok: true, content: 'BBBB', nextOffset: 8, truncated: true, binary: false, canReadText: true };
			}
			if (offset === 8) {
				return { ok: true, content: 'CC', nextOffset: 10, truncated: false, binary: false, canReadText: true };
			}
			return { ok: false, error: 'unexpected-offset' };
		});
		const preview = makePreview({ rootKey: 'ref' });
		const { result } = renderHook(() => useAgentFileRangePreview({ shell, preview }));

		expect(result.current.hasMore).toBe(true);
		expect(result.current.content).toBe('AAAA');

		await act(async () => {
			result.current.loadMore();
		});
		await waitFor(() => expect(result.current.content).toBe('AAAABBBB'));
		expect(calls[0]).toEqual({ offset: 4, length: AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES, rootKey: 'ref' });
		expect(result.current.hasMore).toBe(true);

		await act(async () => {
			result.current.loadMore();
		});
		await waitFor(() => expect(result.current.content).toBe('AAAABBBBCC'));
		expect(result.current.loadingMore).toBe(false);
		expect(result.current.hasMore).toBe(false);
		expect(calls[1]?.offset).toBe(8);
	});

	it('续读失败保留首窗口内容并允许重试', async () => {
		let attempt = 0;
		const shell = makeShell(async () => {
			attempt += 1;
			if (attempt === 1) {
				return { ok: false, error: 'boom' };
			}
			return { ok: true, content: 'ZZ', nextOffset: 10, truncated: false, binary: false, canReadText: true };
		});
		const { result } = renderHook(() => useAgentFileRangePreview({ shell, preview: makePreview() }));

		await act(async () => {
			result.current.loadMore();
		});
		await waitFor(() => expect(result.current.rangeError).toBe('boom'));
		expect(result.current.content).toBe('AAAA');
		expect(result.current.hasMore).toBe(true);

		await act(async () => {
			result.current.loadMore();
		});
		await waitFor(() => expect(result.current.content).toBe('AAAAZZ'));
		expect(result.current.rangeError).toBeNull();
		expect(result.current.hasMore).toBe(false);
		expect(attempt).toBe(2);
	});

	it('续读命中二进制时停止并保留已加载内容', async () => {
		const shell = makeShell(async () => ({
			ok: true,
			content: '',
			nextOffset: 4,
			truncated: true,
			binary: true,
			canReadText: false,
		}));
		const { result } = renderHook(() => useAgentFileRangePreview({ shell, preview: makePreview() }));

		await act(async () => {
			result.current.loadMore();
		});
		await waitFor(() => expect(result.current.binaryDetected).toBe(true));
		expect(result.current.content).toBe('AAAA');
		expect(result.current.hasMore).toBe(false);
	});

	it('预览会话切换后在途响应被丢弃', async () => {
		let resolveFirst: ((value: unknown) => void) | undefined;
		const shell = makeShell(
			() =>
				new Promise<unknown>((resolve) => {
					resolveFirst = resolve;
				})
		);
		const { result, rerender } = renderHook(
			(props: { shell: NonNullable<Window['yunaShell']>; preview: AgentFilePreviewState }) =>
				useAgentFileRangePreview(props),
			{ initialProps: { shell, preview: makePreview() } }
		);

		await act(async () => {
			result.current.loadMore();
		});
		expect(result.current.loadingMore).toBe(true);

		rerender({
			shell,
			preview: makePreview({ relPath: 'other.log', content: 'NEW', previewToken: 2 }),
		});
		await act(async () => {
			resolveFirst?.({ ok: true, content: 'STALE', nextOffset: 10, truncated: false, binary: false, canReadText: true });
		});
		expect(result.current.content).toBe('NEW');
		expect(result.current.loadingMore).toBe(false);
	});

	it('卸载后解析在途响应不抛错', async () => {
		let resolveFirst: ((value: unknown) => void) | undefined;
		const shell = makeShell(
			() =>
				new Promise<unknown>((resolve) => {
					resolveFirst = resolve;
				})
		);
		const { result, unmount } = renderHook(() => useAgentFileRangePreview({ shell, preview: makePreview() }));

		await act(async () => {
			result.current.loadMore();
		});
		unmount();
		await act(async () => {
			resolveFirst?.({ ok: true, content: 'LATE', nextOffset: 10, truncated: false, binary: false, canReadText: true });
		});
		expect(shell.invoke).toHaveBeenCalledTimes(1);
	});

	it('首窗口未截断时不发起任何续读请求', async () => {
		const shell = makeShell(async () => ({ ok: true, content: 'more', nextOffset: 10, truncated: false }));
		const { result } = renderHook(() =>
			useAgentFileRangePreview({ shell, preview: makePreview({ truncated: false, nextOffset: 10 }) })
		);

		expect(result.current.hasMore).toBe(false);
		await act(async () => {
			result.current.loadMore();
		});
		expect(shell.invoke).not.toHaveBeenCalled();
	});
});
