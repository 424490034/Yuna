/**
 * useStreamingChatSubscription 焦点同步与待决交互恢复回归测试
 *
 * 验证：外部直连 threads:select（自动化/调试路径）只登记主进程焦点，渲染层
 * currentId 不会同步；审批等门事件到达时被 currentIdRef 门控静默丢弃，审批卡
 * 永不渲染。修复链路：主进程推送 threads_focus_changed → 订阅层同步焦点 →
 * 后续审批事件命中门控建卡；挂载时兜底拉取一次待决交互补渲染。
 */
import { renderHook } from '@testing-library/react';
import { useStreamingChatSubscription } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];

/** 捕获订阅回调并记录焦点同步/审批卡状态更新的最小 runtime 构造器 */
function buildRuntime(options: { threadId: string | null }) {
  let chatHandler: ((raw: unknown) => void) | null = null;
  const setToolApprovalRequest = jest.fn();
  const applyExternalFocus = jest.fn();
  const recoverPendingInteractions = jest.fn();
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
    ipcInFlightChatThreadIdRef: {
      current: options.threadId ? new Set([options.threadId]) : new Set<string>(),
    },
    ipcStreamNonceRef: { current: new Map<string, number>() },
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
    setToolApprovalRequest,
    setCfgApprovalRequest: jest.fn(),
    setRootUserInputRequest: jest.fn(),
    clearRootUserInputRequest: jest.fn(),
    setPlanQuestion: jest.fn(),
    setPlanQuestionRequestId: jest.fn(),
    setMistakeLimitRequest: jest.fn(),
    setFirstChunkGateRequest: jest.fn(),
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
    currentIdRef: { current: options.threadId },
    setExecutedPlanKeys: jest.fn(),
    setAgentReviewPendingByThread: jest.fn(),
    setMessages: jest.fn(),
    setMessagesThreadId: jest.fn(),
    setParsedPlan: jest.fn(),
    setPlanFilePath: jest.fn(),
    setPlanFileRelPath: jest.fn(),
    loadMessages: jest.fn(() => Promise.resolve()),
    refreshThreads: jest.fn(() => Promise.resolve()),
    applyTeamPayload: jest.fn(),
    syncTeamSessionIfDrifted: jest.fn(),
    markThreadUnread: jest.fn(),
    applyExternalFocus,
    recoverPendingInteractions,
    workspaceRoot: null,
  } as unknown as SubscriptionRuntime;
  return {
    runtime,
    setToolApprovalRequest,
    applyExternalFocus,
    recoverPendingInteractions,
    /** 向已挂载的订阅推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

describe('useStreamingChatSubscription 焦点同步与待决交互恢复', () => {
  it('threads_focus_changed 事件触发焦点同步回调', () => {
    const ctx = buildRuntime({ threadId: 'thread-old' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'threads_focus_changed', threadId: 'thread-new' });

    expect(ctx.applyExternalFocus).toHaveBeenCalledWith('thread-new');
  });

  it('竞态场景：审批事件先于焦点同步到达被丢弃，焦点同步后重放审批事件补渲染', () => {
    // info 复现实测缺陷序列：焦点未同步（currentIdRef 指向旧线程）→ 审批事件按旧焦点丢弃
    const ctx = buildRuntime({ threadId: 'thread-old' });
    ctx.runtime.currentIdRef.current = 'thread-old';
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    const approval = {
      type: 'tool_approval_request',
      threadId: 'thread-new',
      approvalId: 'ta:thread-new:1',
      toolName: 'run_command',
      command: 'echo hi',
    };
    ctx.push(approval);
    // info 事件先于焦点同步到达：currentId 门控丢弃，不建卡（防串线程语义保留）
    expect(ctx.setToolApprovalRequest).not.toHaveBeenCalled();

    // info 焦点同步到达：测试侧模拟宿主同步写 currentIdRef（与实现一致的两步：改 ref + setState）
    ctx.push({ type: 'threads_focus_changed', threadId: 'thread-new' });
    expect(ctx.applyExternalFocus).toHaveBeenCalledWith('thread-new');
    const focusId = ctx.applyExternalFocus.mock.calls.at(-1)?.[0];
    if (typeof focusId === 'string') {
      ctx.runtime.currentIdRef.current = focusId;
    }

    // info 同步后事件已丢的场景由重发/待决拉取兜底：审批事件再次到达即建卡
    ctx.push(approval);
    expect(ctx.setToolApprovalRequest).toHaveBeenCalledWith(
      expect.objectContaining({ approvalId: 'ta:thread-new:1', toolName: 'run_command' })
    );
  });

  it('焦点已同步的审批事件直接建卡', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ta:thread-1:9',
      toolName: 'write_file',
      path: '.yuna/probe.txt',
    });

    expect(ctx.setToolApprovalRequest).toHaveBeenCalledWith(
      expect.objectContaining({ approvalId: 'ta:thread-1:9', toolName: 'write_file' })
    );
  });

  it('挂载时以当前线程兜底拉取一次待决交互', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    expect(ctx.recoverPendingInteractions).toHaveBeenCalledWith('thread-1');
  });

  it('挂载时焦点未就绪（null）也执行待决拉取兜底调用（由宿主守卫空值）', () => {
    const ctx = buildRuntime({ threadId: null });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    expect(ctx.recoverPendingInteractions).toHaveBeenCalledWith(null);
  });
});
