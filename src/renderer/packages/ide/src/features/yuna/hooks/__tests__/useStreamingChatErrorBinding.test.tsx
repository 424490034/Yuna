/**
 * useStreamingChatSubscription 错误收尾线程绑定回归测试
 *
 * 模型调用报错（如 400）时，error 事件需在追加错误行后同步绑定 messagesThreadId，
 * 否则 currentId 与 messagesThreadId 长期不一致，会让「加载消息」与「Plan 对账」两个 effect
 * 永久互相激活，最终抛 `Maximum update depth exceeded`。
 */
import { renderHook } from '@testing-library/react';
import { useStreamingChatSubscription } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];

/** 捕获订阅回调并记录关键调用的最小 runtime 构造器（可见线程 = thread-1） */
function buildRuntime(options: { threadId: string; nonce?: number }) {
  const loadMessages = jest.fn(() => Promise.resolve());
  const refreshThreads = jest.fn(() => Promise.resolve());
  const setMessagesThreadId = jest.fn();
  const resetStreamingSession = jest.fn();
  const setMessages = jest.fn();
  let chatHandler: ((raw: unknown) => void) | null = null;
  const runtime = {
    shell: {
      subscribeChat: jest.fn((cb: (raw: unknown) => void) => {
        chatHandler = cb;
        return () => undefined;
      }),
      invoke: jest.fn(() => Promise.resolve({})),
    },
    composerMode: 'agent',
    streamThreadRef: { current: null },
    ipcInFlightChatThreadIdRef: { current: new Set([options.threadId]) },
    ipcStreamNonceRef: {
      current: options.nonce === undefined ? new Map<string, number>() : new Map([['thread-1', options.nonce]]),
    },
    offThreadStreamDraftsRef: { current: {} as Record<string, unknown> },
    streamingToolPreviewClearTimerRef: { current: null },
    setStreamingToolPreview: jest.fn(),
    setLiveAssistantBlocks: jest.fn(),
    markFirstToken: jest.fn(),
    setAwaitingReply: jest.fn(),
    setStreamingThreadId: jest.fn(),
    markAwaitingAsyncWork: jest.fn(),
    setContinuationNoticeByThread: jest.fn(),
    setStreaming: jest.fn(),
    setStreamingThinking: jest.fn(),
    setToolApprovalRequest: jest.fn(),
    setCfgApprovalRequest: jest.fn(),
    setRootUserInputRequest: jest.fn(),
    clearRootUserInputRequest: jest.fn(),
    setPlanQuestion: jest.fn(),
    setPlanQuestionRequestId: jest.fn(),
    setMistakeLimitRequest: jest.fn(),
    // info 首块门禁请求：done/error 收尾路径会调用，stub 缺失会抛 is not a function
    setFirstChunkGateRequest: jest.fn(),
    t: (key: string) => key,
    showTransientToast: jest.fn(),
    restoreAgentSession: jest.fn(),
    recordThoughtSeconds: jest.fn(() => 0),
    setLastTurnUsage: jest.fn(),
    resetStreamingSession,
    clearStreamingToolPreviewNow: jest.fn(),
    resetLiveAgentBlocks: jest.fn(),
    setFileChangesDismissed: jest.fn(),
    setDismissedFiles: jest.fn(),
    planBuildPendingMarkerRef: { current: null },
    currentIdRef: { current: options.threadId },
    setExecutedPlanKeys: jest.fn(),
    setAgentReviewPendingByThread: jest.fn(),
    setMessages,
    setMessagesThreadId,
    setParsedPlan: jest.fn(),
    setPlanFilePath: jest.fn(),
    setPlanFileRelPath: jest.fn(),
    loadMessages,
    refreshThreads,
    applyTeamPayload: jest.fn(),
    syncTeamSessionIfDrifted: jest.fn(),
    markThreadUnread: jest.fn(),
    workspaceRoot: null,
    applyExternalFocus: jest.fn(),
    recoverPendingInteractions: jest.fn(),
  } as unknown as SubscriptionRuntime;
  return {
    runtime,
    setMessagesThreadId,
    resetStreamingSession,
    setMessages,
    /** 向已挂载的订阅推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

describe('useStreamingChatSubscription 错误收尾线程绑定', () => {
  it('error 事件追加错误行并绑定 messagesThreadId', () => {
    const ctx = buildRuntime({ threadId: 'thread-1', nonce: 0 });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'error',
      threadId: 'thread-1',
      message: 'Bad Request (400)',
      streamNonce: 0,
    });

    expect(ctx.setMessages).toHaveBeenCalled();
    expect(ctx.setMessagesThreadId).toHaveBeenCalledWith('thread-1');
    expect(ctx.resetStreamingSession).toHaveBeenCalled();
  });

  it('done 事件追加终答并绑定 messagesThreadId', () => {
    const ctx = buildRuntime({ threadId: 'thread-1', nonce: 0 });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'done',
      threadId: 'thread-1',
      text: 'final answer',
      streamNonce: 0,
    });

    expect(ctx.setMessagesThreadId).toHaveBeenCalledWith('thread-1');
  });

  it('非当前线程的 error 事件不绑定当前视图线程', () => {
    const ctx = buildRuntime({ threadId: 'thread-1', nonce: 0 });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    // 门控：payload.threadId 与 inFlight 不一致 → 直接丢弃，不触碰当前视图绑定
    ctx.push({
      type: 'error',
      threadId: 'thread-other',
      message: 'Bad Request (400)',
      streamNonce: 0,
    });

    expect(ctx.setMessagesThreadId).not.toHaveBeenCalled();
  });

  it('done 携带 terminalStatus 时终答写入中止状态（回读被时序守卫吞掉也能显示标记）', () => {
    const ctx = buildRuntime({ threadId: 'thread-1', nonce: 0 });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'done',
      threadId: 'thread-1',
      text: '本回合已中止（未产生正文）',
      terminalStatus: 'aborted',
      streamNonce: 0,
    });

    // info 按序应用 setMessages 更新器，还原最终消息列表
    let messages: Array<{ role: string; content: string; status?: string }> = [];
    for (const call of ctx.setMessages.mock.calls) {
      const updater = call[0] as (prev: typeof messages) => typeof messages;
      messages = updater(messages);
    }
    expect(messages.at(-1)).toMatchObject({
      role: 'assistant',
      content: '本回合已中止（未产生正文）',
      status: 'aborted',
    });
  });
});
