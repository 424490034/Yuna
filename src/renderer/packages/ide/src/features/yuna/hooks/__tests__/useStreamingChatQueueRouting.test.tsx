/**
 * 渲染层等待队列发送路由回归测试
 * - 执行中（本窗口持有该线程 in-flight 流）发送改走 queue:enqueue，不再调用 chat:send；
 * - chat:send 报 chat-in-flight（竞态漏判）时兜底改走入队，而非展示错误。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小 controls runtime；invoke 按 channel 返回可控回包 */
function buildRuntime(options: {
	/** 预置的 in-flight 线程集合（本窗口持有运行中回合） */
	inFlight: string[];
	/** 按 channel 派生回包 */
	respond: (channel: string) => unknown;
}) {
	const invoke = jest.fn((channel: string) => Promise.resolve(options.respond(channel)));
	const setComposerSegments = jest.fn();
	const flashComposerAttachErr = jest.fn();
	const loadMessages = jest.fn(() => Promise.resolve());
	// 大量字段只需满足类型形状，as unknown 收敛以聚焦被测行为
	const runtime = {
		shell: { invoke },
		currentId: 'thread-1',
		setCurrentId: jest.fn(),
		loadMessages,
		refreshThreads: jest.fn(() => Promise.resolve()),
		restoreAgentSession: jest.fn(),
		defaultModel: 'gpt-4o',
		currentThreadModelId: '',
		composerMode: 'agent',
		modelEntries: [],
		resendFromUserIndex: null,
		setResendFromUserIndex: jest.fn(),
		resendMessageId: null,
		setResendMessageId: jest.fn(),
		setInlineResendSegments: jest.fn(),
		setComposerSegments,
		setMessages: jest.fn(),
		setMessagesThreadId: jest.fn(),
		setStreamingThinking: jest.fn(),
		clearStreamingToolPreviewNow: jest.fn(),
		resetLiveAgentBlocks: jest.fn(),
		beginStream: jest.fn(() => 1),
		resetStreamingSession: jest.fn(),
		clearInFlightIpcRouting: jest.fn(),
		ipcInFlightChatThreadIdRef: { current: new Set(options.inFlight) },
		ipcStreamNonceRef: { current: new Map<string, number>() },
		offThreadStreamDraftsRef: { current: {} },
		flashComposerAttachErr,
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
	return { runtime, invoke, setComposerSegments, flashComposerAttachErr, loadMessages };
}

describe('useStreamingChatControls 发送路由', () => {
	it('执行中发送改走 queue:enqueue，且不调用 chat:send', async () => {
		const ctx = buildRuntime({ inFlight: ['thread-1'], respond: () => ({ ok: true, queue: [] }) });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('排队内容');
		});

		expect(ctx.invoke).toHaveBeenCalledWith(
			'queue:enqueue',
			expect.objectContaining({ threadId: 'thread-1', text: '排队内容', mode: 'agent', modelId: 'gpt-4o' }),
		);
		const channels = ctx.invoke.mock.calls.map((call) => call[0]);
		expect(channels).not.toContain('chat:send');
		expect(ctx.setComposerSegments).toHaveBeenCalledWith([]);
	});

	it('chat:send 报 chat-in-flight 时兜底入队而非报错', async () => {
		const ctx = buildRuntime({
			inFlight: [],
			respond: (channel) =>
				channel === 'chat:send' ? { ok: false, error: 'chat-in-flight' } : { ok: true, queue: [] },
		});
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await result.current.sendMessage('竞态内容');
		});

		expect(ctx.invoke).toHaveBeenCalledWith('queue:enqueue', expect.objectContaining({ text: '竞态内容' }));
		expect(ctx.flashComposerAttachErr).not.toHaveBeenCalled();
		expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
	});
});
