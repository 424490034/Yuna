/**
 * 中止流式回合回归测试（abortActiveStream）
 *
 * 覆盖：
 *  - 点击停止即本地收敛（等待态/流式线程/工具预览/实时块/后台等待标记/自动重试状态），
 *    不等待 chat:abort RPC 回包；
 *  - chat:abort RPC 超时/失败时提示错误、重发并回读消息补偿；
 *  - 兜底超时仍未收到终态时摘除 in-flight 路由并清空可见流式缓冲，防止线程永久卡死；
 *  - ACP 绑定线程走 CODECLI_ACP_STOP 分流，仍收敛等待态。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import { clearAutoRetryStatus, readAutoRetryStatus, setAutoRetryStatus } from '../../../../../../agent-chat/src/hooks/autoRetryStore';

const postMock = jest.fn();
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { post: (...args: unknown[]) => postMock(...args) },
}));

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小 controls runtime */
function buildRuntime(options: {
  bindings?: Record<string, { cliId: string }>;
  invoke?: jest.Mock;
}) {
  const invoke =
    options.invoke ??
    jest.fn(() => Promise.resolve({ ok: true }) as unknown);
  const clearStreamingToolPreviewNow = jest.fn();
  const resetLiveAgentBlocks = jest.fn();
  const clearRootUserInputRequest = jest.fn();
  const markAwaitingAsyncWork = jest.fn();
  const setAwaitingReply = jest.fn();
  const setStreamingThreadId = jest.fn();
  const resetStreamingSession = jest.fn();
  const clearInFlightIpcRouting = jest.fn();
  const flashComposerAttachErr = jest.fn();
  const loadMessages = jest.fn(() => Promise.resolve());
  const refreshThreads = jest.fn(() => Promise.resolve());
  const runtime = {
    shell: { invoke },
    currentId: 'thread-1',
    setCurrentId: jest.fn(),
    loadMessages,
    refreshThreads,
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
    setComposerSegments: jest.fn(),
    setMessages: jest.fn(),
    setMessagesThreadId: jest.fn(),
    setStreamingThinking: jest.fn(),
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    beginStream: jest.fn(() => 1),
    resetStreamingSession,
    clearInFlightIpcRouting,
    ipcInFlightChatThreadIdRef: { current: new Set<string>() },
    ipcStreamNonceRef: { current: new Map<string, number>() },
    offThreadStreamDraftsRef: { current: {} },
    flashComposerAttachErr,
    t: (key: string) => key,
    clearAgentReviewForThread: jest.fn(),
    clearRootUserInputRequest,
    startTeamSession: jest.fn(),
    clearPlanQuestion: jest.fn(),
    clearMistakeLimitRequest: jest.fn(),
    planBuildPendingMarkerRef: { current: null },
    setAwaitingReply,
    setStreamingThreadId,
    streamingThreadId: 'thread-1',
    markAwaitingAsyncWork,
    streamStartedAtRef: { current: null },
    codeCliAcpBindingsRef: { current: options.bindings ?? {} },
  } as unknown as ControlsRuntime;
  return {
    runtime,
    invoke,
    clearStreamingToolPreviewNow,
    resetLiveAgentBlocks,
    clearRootUserInputRequest,
    markAwaitingAsyncWork,
    setAwaitingReply,
    setStreamingThreadId,
    resetStreamingSession,
    clearInFlightIpcRouting,
    flashComposerAttachErr,
    loadMessages,
    refreshThreads,
  };
}

describe('useStreamingChatControls abortActiveStream', () => {
  beforeEach(() => {
    postMock.mockReset();
    jest.useFakeTimers();
    clearAutoRetryStatus('thread-1');
  });

  afterEach(() => {
    jest.clearAllTimers();
    jest.useRealTimers();
  });

  it('点击停止即本地收敛，不等待 chat:abort 回包', async () => {
    let resolveAbort: ((value: unknown) => void) | null = null;
    const invoke = jest.fn(
      () =>
        new Promise<unknown>((resolve) => {
          resolveAbort = resolve;
        })
    );
    const ctx = buildRuntime({ invoke });
    ctx.runtime.ipcInFlightChatThreadIdRef.current.add('thread-1');
    setAutoRetryStatus('thread-1', { attempt: 1, maxAttempts: 3, reason: 'transient' });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    let pending: Promise<void> | null = null;
    act(() => {
      pending = result.current.abortActiveStream();
    });

    expect(invoke).toHaveBeenCalledWith('chat:abort', 'thread-1');
    expect(ctx.setAwaitingReply).toHaveBeenCalledWith(false);
    expect(ctx.setStreamingThreadId).toHaveBeenCalledWith(null);
    expect(ctx.clearStreamingToolPreviewNow).toHaveBeenCalled();
    expect(ctx.resetLiveAgentBlocks).toHaveBeenCalled();
    expect(ctx.clearRootUserInputRequest).toHaveBeenCalledWith('thread-1');
    expect(ctx.markAwaitingAsyncWork).toHaveBeenCalledWith('thread-1', false);
    expect(readAutoRetryStatus('thread-1')).toBeNull();
    expect(ctx.flashComposerAttachErr).not.toHaveBeenCalled();
    // info 未收到终态前不清 in-flight 路由（由终态事件或兜底定时器收口）
    expect(ctx.clearInFlightIpcRouting).not.toHaveBeenCalled();

    await act(async () => {
      resolveAbort?.({ ok: true });
      await pending;
    });
  });

  it('chat:abort 超时提示失败、重发并回读消息', async () => {
    const invoke = jest.fn(() => new Promise<unknown>(() => undefined));
    const ctx = buildRuntime({ invoke });
    ctx.runtime.ipcInFlightChatThreadIdRef.current.add('thread-1');
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    let pending: Promise<void> | null = null;
    act(() => {
      pending = result.current.abortActiveStream();
    });

    await act(async () => {
      jest.advanceTimersByTime(5_000);
      await pending;
    });

    expect(ctx.flashComposerAttachErr).toHaveBeenCalledWith('app.stopAbortFailed');
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
  });

  it('兜底超时仍未收到终态时摘除 in-flight 路由并清空可见流式缓冲', async () => {
    const ctx = buildRuntime({ invoke: jest.fn(() => Promise.resolve({ ok: true })) });
    ctx.runtime.ipcInFlightChatThreadIdRef.current.add('thread-1');
    ctx.runtime.ipcStreamNonceRef.current.set('thread-1', 5);
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.abortActiveStream();
    });
    expect(ctx.clearInFlightIpcRouting).not.toHaveBeenCalled();

    await act(async () => {
      jest.advanceTimersByTime(8_000);
    });

    expect(ctx.clearInFlightIpcRouting).toHaveBeenCalledWith('thread-1');
    expect(ctx.resetStreamingSession).toHaveBeenCalledWith({ clearThread: false });
    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
    expect(ctx.refreshThreads).toHaveBeenCalled();
  });

  it('中止后已开启新轮时兜底定时器不误伤新轮', async () => {
    const ctx = buildRuntime({ invoke: jest.fn(() => Promise.resolve({ ok: true })) });
    ctx.runtime.ipcInFlightChatThreadIdRef.current.add('thread-1');
    ctx.runtime.ipcStreamNonceRef.current.set('thread-1', 5);
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.abortActiveStream();
    });
    // info 模拟中止后立即开启新轮（nonce 递增）
    ctx.runtime.ipcStreamNonceRef.current.set('thread-1', 6);

    await act(async () => {
      jest.advanceTimersByTime(8_000);
    });

    expect(ctx.clearInFlightIpcRouting).not.toHaveBeenCalled();
    expect(ctx.resetStreamingSession).not.toHaveBeenCalled();
  });

  it('ACP 绑定线程走 CODECLI_ACP_STOP 分流并收敛等待态', async () => {
    postMock.mockResolvedValue({ data: { ok: true } });
    const invoke = jest.fn(() => Promise.resolve({ ok: true }));
    const ctx = buildRuntime({
      bindings: { 'thread-1': { cliId: 'claude-code' } },
      invoke,
    });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.abortActiveStream();
    });

    expect(invoke).not.toHaveBeenCalledWith('chat:abort', expect.anything());
    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/acp/stop'),
      { threadId: 'thread-1' }
    );
    expect(ctx.setAwaitingReply).toHaveBeenCalledWith(false);
    expect(ctx.setStreamingThreadId).toHaveBeenCalledWith(null);
  });
});
