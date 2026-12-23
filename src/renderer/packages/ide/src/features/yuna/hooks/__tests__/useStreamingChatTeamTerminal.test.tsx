/**
 * useStreamingChatSubscription 团队终态刷新回归测试
 *
 * 验证：team_phase 终态（delivering/cancelled）触发 loadMessages + refreshThreads，
 * 让主进程 onFinish 落库的 assistant 终答进入 messages → 上下文计量条随会话完成刷新。
 * 团队轮次不推 chat 级 done/error（收尾走 team_phase + team_lead_final），
 * 终态不刷新会导致 messages 缺失终答、计量条停留在发送前估值。
 */
import { renderHook } from '@testing-library/react';
import { useStreamingChatSubscription } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];

/** 捕获订阅回调并记录刷新调用的最小 runtime 构造器 */
function buildRuntime(options: { inFlight?: string | null } = {}) {
  const loadMessages = jest.fn(() => Promise.resolve());
  const refreshThreads = jest.fn(() => Promise.resolve());
  let chatHandler: ((raw: unknown) => void) | null = null;
  const runtime = {
    shell: {
      subscribeChat: jest.fn((cb: (raw: unknown) => void) => {
        chatHandler = cb;
        return () => undefined;
      }),
      invoke: jest.fn(() => Promise.resolve({})),
    },
    composerMode: 'team',
    streamThreadRef: { current: null },
    ipcInFlightChatThreadIdRef: {
      current: options.inFlight ? new Set([options.inFlight]) : new Set<string>(),
    },
    ipcStreamNonceRef: { current: new Map<string, number>() },
    offThreadStreamDraftsRef: { current: {} as Record<string, unknown> },
    streamingToolPreviewClearTimerRef: { current: null },
    setStreamingToolPreview: jest.fn(),
    setLiveAssistantBlocks: jest.fn(),
    markFirstToken: jest.fn(),
    setStreaming: jest.fn(),
    setStreamingThinking: jest.fn(),
    setToolApprovalRequest: jest.fn(),
    setCfgApprovalRequest: jest.fn(),
    setRootUserInputRequest: jest.fn(),
    clearRootUserInputRequest: jest.fn(),
    setPlanQuestion: jest.fn(),
    setPlanQuestionRequestId: jest.fn(),
    setMistakeLimitRequest: jest.fn(),
    t: (key: string) => key,
    showTransientToast: jest.fn(),
    restoreAgentSession: jest.fn(),
    recordThoughtSeconds: jest.fn(() => 0),
    setLastTurnUsage: jest.fn(),
    resetStreamingSession: jest.fn(),
    clearStreamingToolPreviewNow: jest.fn(),
    resetLiveAgentBlocks: jest.fn(),
    setFileChangesDismissed: jest.fn(),
    setDismissedFiles: jest.fn(),
    planBuildPendingMarkerRef: { current: null },
    currentIdRef: { current: null },
    setExecutedPlanKeys: jest.fn(),
    setAgentReviewPendingByThread: jest.fn(),
    setMessages: jest.fn(),
    setMessagesThreadId: jest.fn(),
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
    loadMessages,
    refreshThreads,
    /** 向已挂载的订阅推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

describe('useStreamingChatSubscription 团队终态刷新', () => {
  it('team_phase delivering 终态触发 loadMessages 与 refreshThreads', () => {
    const ctx = buildRuntime({ inFlight: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'team_phase', phase: 'delivering', threadId: 'thread-1' });

    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
    expect(ctx.refreshThreads).toHaveBeenCalled();
  });

  it('team_phase cancelled 终态同样触发刷新', () => {
    const ctx = buildRuntime({ inFlight: 'thread-2' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'team_phase', phase: 'cancelled', threadId: 'thread-2' });

    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-2');
    expect(ctx.refreshThreads).toHaveBeenCalled();
  });

  it('非终态 team_phase（executing）不触发刷新', () => {
    const ctx = buildRuntime({ inFlight: 'thread-3' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'team_phase', phase: 'executing', threadId: 'thread-3' });

    expect(ctx.loadMessages).not.toHaveBeenCalled();
    expect(ctx.refreshThreads).not.toHaveBeenCalled();
  });

  it('非团队事件在 inFlight 门控不匹配时被丢弃（防串线程）', () => {
    const ctx = buildRuntime({ inFlight: 'thread-live' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'delta', text: 'x', threadId: 'thread-elsewhere' });

    expect(ctx.loadMessages).not.toHaveBeenCalled();
    expect(ctx.refreshThreads).not.toHaveBeenCalled();
    expect(ctx.runtime.setStreaming as jest.Mock).not.toHaveBeenCalled();
  });

  it('外部起轮的 team_plan_proposed 事件补登记路由后应用到团队会话', () => {
    const ctx = buildRuntime();
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'team_plan_proposed',
      threadId: 'thread-external',
      streamNonce: 9,
      proposalId: 'prop-1',
      summary: '计划摘要',
      tasks: [],
    });

    expect(ctx.runtime.ipcInFlightChatThreadIdRef.current.has('thread-external')).toBe(true);
    expect(ctx.runtime.ipcStreamNonceRef.current.get('thread-external')).toBe(9);
    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-external');
    expect(ctx.runtime.applyTeamPayload as jest.Mock).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'team_plan_proposed', threadId: 'thread-external' }),
    );
  });
});
