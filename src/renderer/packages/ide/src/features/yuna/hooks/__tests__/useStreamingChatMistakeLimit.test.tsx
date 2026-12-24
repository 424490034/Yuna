/**
 * useStreamingChat 错误上限门（agent_mistake_limit）与运行态恢复回归测试
 *
 * 覆盖三处修复：
 *  - agent_mistake_limit 旁路 in-flight 门控（路由被清 / 线程切换后仍可弹门，不再被丢弃）；
 *  - 加载会话快照存在 running 轮次时恢复 awaitingReply（Stop 按钮 / chat:abort 可达）；
 *  - editResend 失败透传真实错误码（chat-in-flight → errors.chatInFlight 而非通用文案）。
 */
import { act, renderHook } from '@testing-library/react';
import {
  adoptRunningAgentTurn,
  useStreamingChatControls,
  useStreamingChatSubscription,
} from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import type {
  AgentSessionSnapshot,
  AgentSessionSnapshotAgent,
} from '../../../../../../agent-chat/src/types/agentSessionTypes';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];
type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小 agent 快照（status 可配） */
function makeAgent(
  status: AgentSessionSnapshotAgent['status'],
  id = 'a1'
): AgentSessionSnapshotAgent {
  return {
    id,
    parentAgentId: null,
    parentToolCallId: '',
    title: `agent-${id}`,
    runProfile: 'explore',
    background: false,
    status,
    lastOutputSummary: '',
    lastInputSummary: '',
    lastResultSummary: '',
    transcriptPath: null,
    startedAt: 0,
    updatedAt: 0,
    closedAt: null,
    contextMode: 'none',
    contextTurns: null,
    childAgentIds: [],
    lastError: null,
    messages: [],
  };
}

/** 捕获订阅回调并记录 setMistakeLimitRequest 的最小 runtime 构造器 */
function buildSubscriptionRuntime(options: { inFlight: string | null; current: string }) {
  let chatHandler: ((raw: unknown) => void) | null = null;
  const setMistakeLimitRequest = jest.fn();
  const setAwaitingReply = jest.fn();
  const markAwaitingAsyncWork = jest.fn();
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
    setAwaitingReply,
    setStreamingThreadId: jest.fn(),
    markAwaitingAsyncWork,
    setToolApprovalRequest: jest.fn(),
    setCfgApprovalRequest: jest.fn(),
    setRootUserInputRequest: jest.fn(),
    clearRootUserInputRequest: jest.fn(),
    setPlanQuestion: jest.fn(),
    setPlanQuestionRequestId: jest.fn(),
    setMistakeLimitRequest,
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
    currentIdRef: { current: options.current },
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
    workspaceRoot: null,
    applyExternalFocus: jest.fn(),
    recoverPendingInteractions: jest.fn(),
  } as unknown as SubscriptionRuntime;
  return {
    runtime,
    setMistakeLimitRequest,
    setAwaitingReply,
    markAwaitingAsyncWork,
    /** 向已挂载的订阅推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

/** 捕获 sendMessage 并记录 flashComposerAttachErr 的最小 runtime 构造器 */
function buildControlsRuntime(options: { invokeResult: { ok?: boolean; error?: string } }) {
  const flashComposerAttachErr = jest.fn();
  const invoke = jest.fn().mockResolvedValue(options.invokeResult);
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
    modelEntries: [],
    resendFromUserIndex: 2,
    setResendFromUserIndex: jest.fn(),
    resendMessageId: 'msg-2-user',
    setResendMessageId: jest.fn(),
    setInlineResendSegments: jest.fn(),
    setComposerSegments: jest.fn(),
    setMessages: jest.fn(),
    setMessagesThreadId: jest.fn(),
    setStreamingThinking: jest.fn(),
    clearStreamingToolPreviewNow: jest.fn(),
    resetLiveAgentBlocks: jest.fn(),
    beginStream: jest.fn(() => 7),
    resetStreamingSession: jest.fn(),
    clearInFlightIpcRouting: jest.fn(),
    ipcInFlightChatThreadIdRef: { current: new Set<string>() },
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
  return { runtime, flashComposerAttachErr, invoke };
}

describe('useStreamingChatSubscription agent_mistake_limit 旁路门控', () => {
  it('in-flight 路由为空时仍弹错误上限门（旁路 in-flight 门控）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: null, current: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'agent_mistake_limit',
      threadId: 'thread-1',
      recoveryId: 'recovery-1',
      consecutiveFailures: 5,
      threshold: 3,
    });

    expect(ctx.setMistakeLimitRequest).toHaveBeenCalledWith({
      recoveryId: 'recovery-1',
      consecutiveFailures: 5,
      threshold: 3,
    });
  });

  it('in-flight 期间只处理一次（无重复弹门）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: 'thread-1', current: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'agent_mistake_limit',
      threadId: 'thread-1',
      recoveryId: 'recovery-1',
      consecutiveFailures: 5,
      threshold: 3,
    });

    expect(ctx.setMistakeLimitRequest).toHaveBeenCalledTimes(1);
  });

  it('threadId 不匹配的 agent_mistake_limit 事件不弹门（防串线程）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: null, current: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'agent_mistake_limit',
      threadId: 'thread-elsewhere',
      recoveryId: 'recovery-x',
      consecutiveFailures: 5,
      threshold: 3,
    });

    expect(ctx.setMistakeLimitRequest).not.toHaveBeenCalled();
  });
});

describe('adoptRunningAgentTurn 运行态恢复', () => {
  it('会话快照存在 running 轮次时恢复 awaitingReply / 流式线程 / in-flight 路由', () => {
    const ipcInFlightChatThreadIdRef = { current: new Set<string>() };
    const setAwaitingReply = jest.fn();
    const setStreamingThreadId = jest.fn();
    const snapshot: AgentSessionSnapshot = {
      agents: { a1: makeAgent('running') },
      pendingUserInput: null,
    };

    const adopted = adoptRunningAgentTurn('thread-1', snapshot, {
      ipcInFlightChatThreadIdRef,
      setAwaitingReply,
      setStreamingThreadId,
    });

    expect(adopted).toBe(true);
    expect(ipcInFlightChatThreadIdRef.current.has('thread-1')).toBe(true);
    expect(setAwaitingReply).toHaveBeenCalledWith(true);
    expect(setStreamingThreadId).toHaveBeenCalledWith('thread-1');
  });

  it('无 running 轮次时不恢复等待态（幂等）', () => {
    const ipcInFlightChatThreadIdRef = { current: new Set(['thread-1']) };
    const setAwaitingReply = jest.fn();
    const setStreamingThreadId = jest.fn();
    const snapshot: AgentSessionSnapshot = {
      agents: { a1: makeAgent('completed') },
      pendingUserInput: null,
    };

    const adopted = adoptRunningAgentTurn('thread-1', snapshot, {
      ipcInFlightChatThreadIdRef,
      setAwaitingReply,
      setStreamingThreadId,
    });

    expect(adopted).toBe(false);
    expect(setAwaitingReply).not.toHaveBeenCalled();
  });
});

describe('useStreamingChatControls editResend 错误透传', () => {
  it('editResend 失败 chat-in-flight 时展示 errors.chatInFlight 而非通用文案', async () => {
    const ctx = buildControlsRuntime({ invokeResult: { ok: false, error: 'chat-in-flight' } });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('retry text');
    });

    expect(ctx.flashComposerAttachErr).toHaveBeenCalledWith('errors.chatInFlight');
  });
});

describe('「等后台任务」标记写入（与生成态分离）', () => {
  it('done 带 awaitingAsyncWork 时标记该线程等待后台（不误置查看线程的生成态）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: 't1', current: 't2' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    act(() => {
      ctx.push({ type: 'done', threadId: 't1', text: 'ok', awaitingAsyncWork: true });
    });

    expect(ctx.markAwaitingAsyncWork).toHaveBeenCalledWith('t1', true);
    // 非当前查看线程：本窗口生成态不应被置真
    expect(ctx.setAwaitingReply).not.toHaveBeenCalled();
  });

  it('普通 done 会清除该线程的等待后台标记', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: 't1', current: 't2' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    act(() => {
      ctx.push({ type: 'done', threadId: 't1', text: 'ok' });
    });

    expect(ctx.markAwaitingAsyncWork).toHaveBeenCalledWith('t1', false);
  });

  it('jobs_changed 状态迁移帧不把线程置回生成态（任务结算/中止后不停留在停止键）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: null, current: 't1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    act(() => {
      ctx.push({ type: 'async_job_update', kind: 'jobs_changed', threadId: 't1' });
    });

    expect(ctx.setAwaitingReply).not.toHaveBeenCalled();
    expect(ctx.markAwaitingAsyncWork).not.toHaveBeenCalled();
    // 不得把已收尾线程永久留在 in-flight 路由表（否则切回会话会误判为「仍在生成」）
    expect(ctx.runtime.ipcInFlightChatThreadIdRef.current.has('t1')).toBe(false);
  });

  it('async_result 投递仍重挂 in-flight 路由并置回生成态（续跑轮事件不被门控丢弃）', () => {
    const ctx = buildSubscriptionRuntime({ inFlight: null, current: 't1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    act(() => {
      ctx.push({ type: 'async_job_update', kind: 'async_result', threadId: 't1' });
    });

    expect(ctx.setAwaitingReply).toHaveBeenCalledWith(true);
    expect(ctx.markAwaitingAsyncWork).toHaveBeenCalledWith('t1', false);
    expect(ctx.runtime.ipcInFlightChatThreadIdRef.current.has('t1')).toBe(true);
  });

  it('queue_dispatched 与 error 都清除等待后台标记（回到生成 / 终态语义）', () => {
    const dispatched = buildSubscriptionRuntime({ inFlight: 't1', current: 't2' });
    renderHook(() => useStreamingChatSubscription(dispatched.runtime));
    act(() => {
      dispatched.push({ type: 'queue_dispatched', threadId: 't1' });
    });
    expect(dispatched.markAwaitingAsyncWork).toHaveBeenCalledWith('t1', false);

    const errored = buildSubscriptionRuntime({ inFlight: 't1', current: 't2' });
    renderHook(() => useStreamingChatSubscription(errored.runtime));
    act(() => {
      errored.push({ type: 'error', threadId: 't1', message: 'boom' });
    });
    expect(errored.markAwaitingAsyncWork).toHaveBeenCalledWith('t1', false);
  });
});
