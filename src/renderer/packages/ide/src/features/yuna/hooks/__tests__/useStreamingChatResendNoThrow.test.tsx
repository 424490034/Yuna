/**
 * 内联重发防御回归：
 * 1. 宿主下标越界时乐观截断夹取，不清空消息列表；
 * 2. editResend 拒绝/异常均不抛错，并回读消息。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造重发测试运行时 */
function buildRuntime(options: {
	editResult?: { ok?: boolean; error?: string };
	editThrows?: boolean;
	resendIndex?: number;
}) {
	// 宿主持有的历史消息（两条）
	let hostMessages: ChatMessage[] = [
		{ role: 'user', content: '旧问', id: 'u1' },
		{ role: 'assistant', content: '失败答复', id: 'a1', status: 'failed' },
	];
	const setMessages = jest.fn((updater: (prev: ChatMessage[]) => ChatMessage[]) => {
		hostMessages = updater(hostMessages);
	});
	const loadMessages = jest.fn(() => Promise.resolve());
	const invoke = jest.fn((channel: string) => {
		if (channel === 'chat:editResend') {
			return options.editThrows
				? Promise.reject(new Error('edit-resend-down'))
				: Promise.resolve(options.editResult ?? { ok: true });
		}
		return Promise.resolve({ ok: true });
	});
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
		resendFromUserIndex: options.resendIndex ?? 99,
		setResendFromUserIndex: jest.fn(),
		resendMessageId: 'a1',
		setResendMessageId: jest.fn(),
		setInlineResendSegments: jest.fn(),
		setComposerSegments: jest.fn(),
		setMessages,
		setMessagesThreadId: jest.fn(),
		setStreamingThinking: jest.fn(),
		clearStreamingToolPreviewNow: jest.fn(),
		resetLiveAgentBlocks: jest.fn(),
		beginStream: jest.fn(() => 1),
		resetStreamingSession: jest.fn(),
		clearInFlightIpcRouting: jest.fn(),
		ipcInFlightChatThreadIdRef: { current: new Set<string>() },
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
		messagesThreadIdRef: { current: 'thread-1' },
	} as unknown as ControlsRuntime;
	return {
		runtime,
		setMessages,
		loadMessages,
		invoke,
		/** 读取当前宿主消息列表 */
		getMessages: () => hostMessages,
	};
}

describe('useStreamingChat 内联重发防御', () => {
	it('下标越界时夹取，消息列表不被清空且调用 editResend', async () => {
		const ctx = buildRuntime({ resendIndex: 99 });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await expect(result.current.sendMessage('改写后的正文')).resolves.toBeUndefined();
		});

		expect(ctx.invoke).toHaveBeenCalledWith('chat:editResend', expect.objectContaining({ text: '改写后的正文' }));
		const messages = ctx.getMessages();
		expect(messages).toHaveLength(3);
		expect(messages.at(-1)).toMatchObject({ role: 'user', content: '改写后的正文' });
	});

	it('editResend 拒绝时不抛错并回读消息', async () => {
		const ctx = buildRuntime({ resendIndex: 1, editResult: { ok: false, error: 'aborted' } });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await expect(result.current.sendMessage('改写后的正文')).resolves.toBeUndefined();
		});

		expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
	});

	it('editResend 抛异常时不抛错并回读消息', async () => {
		const ctx = buildRuntime({ resendIndex: 1, editThrows: true });
		const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

		await act(async () => {
			await expect(result.current.sendMessage('改写后的正文')).resolves.toBeUndefined();
		});

		expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
	});
});
