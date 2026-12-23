/**
 * useStreamingChatSubscription 子任务审批卡跨轮保留回归测试
 *
 * 验证：主轮 done/error 只清主轮审批卡（无 agentId）；子任务审批卡（带 agentId）
 * 在主轮 done 后保留等待用户操作 —— 修复前主轮 done 在派发 TaskCreate 后 65ms 到达，
 * 无条件清卡导致子任务审批卡闪没、审批等待器挂起到 30 分钟硬超时全灭。
 */
import { renderHook } from '@testing-library/react';
import { useStreamingChatSubscription } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

type SubscriptionRuntime = Parameters<typeof useStreamingChatSubscription>[0];

/** 捕获订阅回调并记录审批卡状态更新的最小 runtime 构造器 */
function buildRuntime(options: { threadId: string | null }) {
  let chatHandler: ((raw: unknown) => void) | null = null;
  const setToolApprovalRequest = jest.fn();
  const dismissRootUserInputRequest = jest.fn();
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
    dismissRootUserInputRequest,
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
    workspaceRoot: null,
    applyExternalFocus: jest.fn(),
    recoverPendingInteractions: jest.fn(),
  } as unknown as SubscriptionRuntime;
  return {
    runtime,
    setToolApprovalRequest,
    dismissRootUserInputRequest,
    /** 向已挂载的订阅推送一条 chat 流事件 */
    push: (payload: unknown) => chatHandler?.(payload),
  };
}

describe('useStreamingChatSubscription 子任务审批卡跨轮保留', () => {
  it('子任务审批卡（带 agentId）在主轮 done 后保留', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ta:thread-1:1',
      toolName: 'write_file',
      path: '.yuna/probe.txt',
      agentId: 'ta-30',
    });
    ctx.push({ type: 'done', threadId: 'thread-1' });

    // done 分支以函数式更新清卡：子任务卡（agentId 存在）应原样保留
    const doneCall = ctx.setToolApprovalRequest.mock.calls.at(-1)?.[0] as (prev: unknown) => unknown;
    const subCard = { approvalId: 'ta:thread-1:1', toolName: 'write_file', agentId: 'ta-30' };
    expect(doneCall(subCard)).toBe(subCard);
  });

  it('主轮审批卡（无 agentId）在主轮 done 后照常清除', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ta:thread-1:2',
      toolName: 'run_command',
      command: 'echo hi',
    });
    ctx.push({ type: 'done', threadId: 'thread-1' });

    const doneCall = ctx.setToolApprovalRequest.mock.calls.at(-1)?.[0] as (prev: unknown) => unknown;
    const mainCard = { approvalId: 'ta:thread-1:2', toolName: 'run_command' };
    expect(doneCall(mainCard)).toBeNull();
  });

  it('主轮 error 同样保留子任务审批卡', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'tool_approval_request',
      threadId: 'thread-1',
      approvalId: 'ta:thread-1:3',
      toolName: 'write_file',
      path: '.yuna/probe.txt',
      agentId: 'ta-31',
    });
    ctx.push({ type: 'error', threadId: 'thread-1', message: 'boom' });

    const errorCall = ctx.setToolApprovalRequest.mock.calls.at(-1)?.[0] as (prev: unknown) => unknown;
    const subCard = { approvalId: 'ta:thread-1:3', toolName: 'write_file', agentId: 'ta-31' };
    expect(errorCall(subCard)).toBe(subCard);
  });

  it('threadId 不匹配的审批事件不建卡（防串线程）', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({
      type: 'tool_approval_request',
      threadId: 'thread-elsewhere',
      approvalId: 'ta:thread-elsewhere:1',
      toolName: 'write_file',
    });

    expect(ctx.setToolApprovalRequest).not.toHaveBeenCalled();
  });

  it('tool_approval_dismissed 按审批 id 精确撤卡（不误清其他审批卡）', () => {
    const ctx = buildRuntime({ threadId: 'thread-1' });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'tool_approval_dismissed', threadId: 'thread-1', approvalId: 'ta:thread-1:9' });

    const dismissCall = ctx.setToolApprovalRequest.mock.calls.at(-1)?.[0] as (prev: unknown) => unknown;
    const matched = { approvalId: 'ta:thread-1:9', toolName: 'run_command' };
    const other = { approvalId: 'ta:thread-1:10', toolName: 'run_command' };
    expect(dismissCall(matched)).toBeNull();
    expect(dismissCall(other)).toBe(other);
  });

  it('user_input_dismissed 按请求 id 精确撤卡且旁路 in-flight 门控', () => {
    // info 线程不在渲染层 in-flight 路由表内也必须能撤卡（主进程门已落定）
    const ctx = buildRuntime({ threadId: null });
    renderHook(() => useStreamingChatSubscription(ctx.runtime));

    ctx.push({ type: 'user_input_dismissed', threadId: 'thread-1', requestId: 'req-9' });

    expect(ctx.dismissRootUserInputRequest).toHaveBeenCalledWith('thread-1', 'req-9');
  });
});
