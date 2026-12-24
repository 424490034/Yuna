/**
 * useAgentSidebarFilePreview 测试 — 首窗口字节区间路由（大文件有界读取、小文件旧路径、
 * 失败回退、rootKey 透传、会话切换取消）。
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import { useRef, useState } from 'react';
import { useAgentSidebarFilePreview } from '../useAgentSidebarFilePreview';
import { AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES } from '../../../../../../agent-chat/src/hooks/useAgentFileRangePreview';
import type { AgentFilePreviewState } from '../../../../../../agent-chat/src/hooks/useAgentFileReview';

/** shell 调用处理器：channel + 已归一化的参数数组 */
type InvokeHandler = (channel: string, args: unknown[]) => Promise<unknown>;

/** 构造支持多通道的 shell 桩并返回 invoke 便于断言 */
function makeShell(handler: InvokeHandler) {
	const invoke = jest.fn((channel: string, ...args: unknown[]) => handler(channel, args));
	const shell = { invoke } as unknown as NonNullable<Window['yunaShell']>;
	return { shell, invoke };
}

/** 渲染预览打开 hook 并暴露状态 */
function renderOpener(shell: NonNullable<Window['yunaShell']>) {
	return renderHook(() => {
		const [preview, setPreview] = useState<AgentFilePreviewState | null>(null);
		const requestRef = useRef(0);
		const gitPackRef = useRef({
			gitStatusOk: true,
			gitChangedPaths: [] as string[],
			diffPreviews: {},
		});
		const open = useAgentSidebarFilePreview({
			shell,
			layoutMode: 'agent',
			currentId: null,
			openFileInTab: jest.fn(),
			agentGitPackRef: gitPackRef,
			setAgentRightSidebarView: jest.fn(),
			setAgentRightSidebarOpen: jest.fn(),
			setAgentFilePreview: setPreview,
			agentFilePreviewRequestRef: requestRef,
		});
		return { open, preview };
	});
}

/** 统计某通道被调用的次数 */
function callsOf(invoke: jest.Mock, channel: string): unknown[][] {
	return invoke.mock.calls.filter((call) => call[0] === channel);
}

describe('useAgentSidebarFilePreview 首窗口字节区间路由', () => {
	it('大文件首窗口直接走 fs:readFileRange 且长度有界', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:stat') {
				return { ok: true, isFile: true, size: 400_000, mtimeMs: 0 };
			}
			if (channel === 'fs:readFileRange') {
				return {
					ok: true,
					content: 'AAAA',
					offset: 0,
					bytesRead: 4,
					nextOffset: 4,
					totalBytes: 400_000,
					size: 400_000,
					truncated: true,
					binary: false,
					canReadText: true,
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('big.txt');
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(callsOf(invoke, 'fs:readFileRange')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readTextPreview')).toHaveLength(0);
		const rangeArgs = callsOf(invoke, 'fs:readFileRange')[0]?.[2] as Record<string, unknown>;
		expect(rangeArgs.offset).toBe(0);
		expect(rangeArgs.length).toBe(AGENT_FILE_PREVIEW_RANGE_CHUNK_BYTES);
		expect(preview.content).toBe('AAAA');
		expect(preview.truncated).toBe(true);
		expect(preview.nextOffset).toBe(4);
		expect(preview.totalBytes).toBe(400_000);
		expect(preview.previewKind).toBe('large');
	});

	it('小文件保持 fs:readTextPreview 旧路径且不发起区间请求', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:stat') {
				return { ok: true, isFile: true, size: 5, mtimeMs: 0 };
			}
			if (channel === 'fs:readTextPreview') {
				return {
					ok: true,
					canReadText: true,
					content: 'hello',
					fileSize: 5,
					totalBytes: 5,
					bytesRead: 5,
					truncated: false,
					previewKind: 'text',
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('small.txt');
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(callsOf(invoke, 'fs:readTextPreview')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readFileRange')).toHaveLength(0);
		expect(preview.content).toBe('hello');
		expect(preview.truncated).toBe(false);
	});

	it('审阅 diff 场景的大文件仍走旧文本预览接口避免截断差异', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:readTextPreview') {
				return {
					ok: true,
					canReadText: true,
					content: 'FULL',
					fileSize: 400_000,
					totalBytes: 400_000,
					bytesRead: 4,
					truncated: true,
					previewKind: 'large',
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('big.txt', undefined, undefined, { allowReviewActions: true });
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		expect(callsOf(invoke, 'fs:stat')).toHaveLength(0);
		expect(callsOf(invoke, 'fs:readTextPreview')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readFileRange')).toHaveLength(0);
		expect(result.current.preview?.content).toBe('FULL');
	});

	it('大文件区间读取失败时回退旧文本预览接口', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:stat') {
				return { ok: true, isFile: true, size: 400_000, mtimeMs: 0 };
			}
			if (channel === 'fs:readFileRange') {
				return { ok: false, error: 'range-boom' };
			}
			if (channel === 'fs:readTextPreview') {
				return {
					ok: true,
					canReadText: true,
					content: 'FALLBACK',
					fileSize: 400_000,
					totalBytes: 400_000,
					bytesRead: 8,
					truncated: true,
					previewKind: 'large',
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('big.txt');
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(callsOf(invoke, 'fs:readFileRange')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readTextPreview')).toHaveLength(1);
		expect(preview.content).toBe('FALLBACK');
		expect(preview.readError).toBeNull();
		expect(preview.truncated).toBe(true);
	});

	it('大小探测失败时回退旧文本预览接口', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:stat') {
				return { ok: false, error: 'not-found' };
			}
			if (channel === 'fs:readTextPreview') {
				return { ok: true, canReadText: true, content: 'hello', fileSize: 5, totalBytes: 5 };
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('unknown.txt');
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(callsOf(invoke, 'fs:readTextPreview')).toHaveLength(1);
		expect(callsOf(invoke, 'fs:readFileRange')).toHaveLength(0);
		expect(preview.content).toBe('hello');
	});

	it('大文件首窗口把 rootKey 透传给 stat 与区间请求', async () => {
		const { shell, invoke } = makeShell(async (channel) => {
			if (channel === 'fs:stat') {
				return { ok: true, isFile: true, size: 300_000, mtimeMs: 0 };
			}
			if (channel === 'fs:readFileRange') {
				return {
					ok: true,
					content: 'REF',
					bytesRead: 3,
					nextOffset: 3,
					totalBytes: 300_000,
					truncated: true,
					binary: false,
					canReadText: true,
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		await act(async () => {
			await result.current.open('big.txt', undefined, undefined, { rootKey: 'ref' });
		});
		await waitFor(() => expect(result.current.preview?.loading).toBe(false));

		const preview = result.current.preview as AgentFilePreviewState;
		expect(preview.rootKey).toBe('ref');
		const statArgs = callsOf(invoke, 'fs:stat')[0]?.[2] as Record<string, unknown>;
		const rangeArgs = callsOf(invoke, 'fs:readFileRange')[0]?.[2] as Record<string, unknown>;
		expect(statArgs.rootKey).toBe('ref');
		expect(rangeArgs.rootKey).toBe('ref');
	});

	it('会话切换后过期的首窗口读取被丢弃', async () => {
		let resolveFirstRange: ((value: unknown) => void) | undefined;
		const { shell } = makeShell(async (channel, args) => {
			const rel = String(args[0] ?? '');
			if (channel === 'fs:stat') {
				return { ok: true, isFile: true, size: 400_000, mtimeMs: 0 };
			}
			if (channel === 'fs:readFileRange') {
				if (rel === 'first.txt') {
					return new Promise((resolve) => {
						resolveFirstRange = resolve;
					});
				}
				return {
					ok: true,
					content: 'SECOND',
					nextOffset: 6,
					totalBytes: 400_000,
					truncated: true,
					binary: false,
					canReadText: true,
				};
			}
			return { ok: false, error: `unexpected:${channel}` };
		});
		const { result } = renderOpener(shell);

		act(() => {
			void result.current.open('first.txt');
		});
		await act(async () => {
			await result.current.open('second.txt');
		});
		await waitFor(() => expect(result.current.preview?.relPath).toBe('second.txt'));

		await act(async () => {
			resolveFirstRange?.({
				ok: true,
				content: 'STALE',
				nextOffset: 5,
				totalBytes: 400_000,
				truncated: true,
				binary: false,
				canReadText: true,
			});
		});
		expect(result.current.preview?.relPath).toBe('second.txt');
		expect(result.current.preview?.content).toBe('SECOND');
	});
});
