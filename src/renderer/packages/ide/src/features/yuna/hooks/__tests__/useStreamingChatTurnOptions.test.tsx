/**
 * yuna 发送选项回归：按轮联网开关透传，知识库持久选择与内联 chip 合并去重且跨轮保持。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import type { ComposerSegment } from '../../../../../../agent-chat/src/utils/composerSegments';

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小 controls runtime；invoke 按 channel 返回可控回包 */
function buildRuntime(options: {
	/** 预置的 in-flight 线程集合（本窗口持有运行中回合） */
	inFlight?: string[];
	/** 宿主常驻的知识库选择 */
	selectedKnowledgeBaseIds?: number[];
	/** 按 channel 派生回包 */
	respond?: (channel: string) => unknown;
}) {
	const invoke = jest.fn((channel: string) =>
		Promise.resolve(options.respond?.(channel) ?? { ok: true }),
	);
	const runtime = {
		shell: { invoke },
		currentId: 'thread-1',
		setCurrentId: jest.fn(),
		loadMessages: jest.fn(() => Promise.resolve()),
		refreshThreads: jest.fn(() => Promise.resolve()),
		restoreAgentSession: jest.fn(),
		defaultModel: 'gpt-4o',
		currentThreadModelId: '',
		composerMode: 'agent',
		selectedKnowledgeBaseIds: options.selectedKnowledgeBaseIds,
		modelEntries: [],
		resendFromUserIndex: null,
		setResendFromUserIndex: jest.fn(),
		resendMessageId: null,
		setResendMessageId: jest.fn(),
		setInlineResendSegments: jest.fn(),
		setComposerSegments: jest.fn(),
		setMessages: jest.fn(),
		setMessagesThreadId: jest.fn(),
		setStreamingThinking: jest.fn(),
		clearStreamingToolPreviewNow: jest.fn(),
		resetLiveAgentBlocks: jest.fn(),
		beginStream: jest.fn(() => 1),
		resetStreamingSession: jest.fn(),
		clearInFlightIpcRouting: jest.fn(),
		ipcInFlightChatThreadIdRef: { current: new Set(options.inFlight ?? []) },
		ipcStreamNonceRef: { current: new Map<string, number>() },
		offThreadStreamDraftsRef: { current: {} },
		flashComposerAttachErr: jest.fn(),
		t: (key: string) => key,
		clearAgentReviewForThread: jest.fn(),
		clearRootUserInputRequest: jest.fn(),
		startTeamSession: jest.fn(),
		clearPlanQuestion: jest.fn(),
		clearMistakeLimitRequest: jest.fn(),
		planBuildPendingMarkerRef: { current: null },
		setAwaitingReply: jest.fn(),
		setStreamingThreadId: jest.fn(),
		streamStartedAtRef: { current: null },
	} as unknown as ControlsRuntime;
	return { runtime, invoke };
}

/** 读取指定 channel 的全部载荷 */
function payloadsFor(invoke: jest.Mock, channel: string): Array<Record<string, unknown>> {
	return invoke.mock.calls
		.filter((call) => call[0] === channel)
		.map((call) => call[1] as Record<string, unknown>);
}

describe('useStreamingChatControls 按轮联网开关', () => {
	it('显式 false 随 chat:send 透传', async () => {
		const ctx = buildRuntime({});
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('关闭联网', { webSearch: false });
		});

		const [payload] = payloadsFor(ctx.invoke, 'chat:send');
		expect(payload.webSearch).toBe(false);
	});

	it('缺失 webSearch 时不附加字段', async () => {
		const ctx = buildRuntime({});
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('默认行为');
		});

		const [payload] = payloadsFor(ctx.invoke, 'chat:send');
		expect(payload).not.toHaveProperty('webSearch');
	});

	it('执行中入队同样携带按轮联网开关', async () => {
		const ctx = buildRuntime({
			inFlight: ['thread-1'],
			respond: () => ({ ok: true, queue: [] }),
		});
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('排队关闭联网', { webSearch: false });
		});

		const [payload] = payloadsFor(ctx.invoke, 'queue:enqueue');
		expect(payload.webSearch).toBe(false);
		expect(payloadsFor(ctx.invoke, 'chat:send')).toHaveLength(0);
	});
});

describe('useStreamingChatControls 知识库持久选择', () => {
	// info 内联 chip 同时包含持久选择与新增整库，验证合并去重
	const segments: ComposerSegment[] = [
		{ id: 'seg-text', kind: 'text', text: '请结合' },
		{ id: 'seg-kb-12', kind: 'knowledge_base', baseId: 12, name: '产品库' },
		{ id: 'seg-kb-13', kind: 'knowledge_base', baseId: 13, name: '接口库' },
		{ id: 'seg-kb-13-dup', kind: 'knowledge_base', baseId: 13, name: '接口库' },
	];

	it('持久选择与内联 chip 合并去重', async () => {
		const ctx = buildRuntime({ selectedKnowledgeBaseIds: [12] });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('问题', { segments });
		});

		const [payload] = payloadsFor(ctx.invoke, 'chat:send');
		expect(payload.knowledgeBaseIds).toEqual([12, 13]);
	});

	it('发送后下一轮仍携带持久选择', async () => {
		const ctx = buildRuntime({ selectedKnowledgeBaseIds: [12] });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('第一轮', { segments });
		});
		await act(async () => {
			await result.current.sendMessage('第二轮', {
				segments: [{ id: 'seg-kb-12', kind: 'knowledge_base', baseId: 12, name: '产品库' }],
			});
		});

		const payloads = payloadsFor(ctx.invoke, 'chat:send');
		expect(payloads).toHaveLength(2);
		expect(payloads[1].knowledgeBaseIds).toEqual([12]);
	});
});
