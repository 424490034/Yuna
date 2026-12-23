/**
 * useStreamingChat 发送前置失败保留可重试失败轮回归测试
 *
 * 覆盖两处修复：
 *  - chat:send 失败/异常时保留乐观用户消息并追加 status=failed 气泡（不再投影刷新抹除未落库输入）；
 *  - 发送前守卫走 flashBanner 纯提示通道（缺省回落 flashComposerAttachErr），避免孤儿失败气泡。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';
import type { ChatMessage } from '../../../../../../agent-chat/src/types/threadTypes';

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小发送运行时（invoke 可配：拒绝结果 / 抛异常） */
function buildRuntime(options: {
  invokeResult?: { ok?: boolean; error?: string };
  invokeThrows?: boolean;
  withBanner?: boolean;
}) {
  const flashComposerAttachErr = jest.fn();
  const flashBanner = jest.fn();
  const setMessages = jest.fn();
  const setMessagesThreadId = jest.fn();
  const loadMessages = jest.fn(() => Promise.resolve());
  const invoke = jest.fn(() =>
    options.invokeThrows ? Promise.reject(new Error('network down')) : Promise.resolve(options.invokeResult ?? { ok: true }),
  );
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
    setComposerSegments: jest.fn(),
    setMessages,
    setMessagesThreadId,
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
    ...(options.withBanner ? { flashBanner } : {}),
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
  return { runtime, flashComposerAttachErr, flashBanner, setMessages, setMessagesThreadId, loadMessages, invoke };
}

/** 按序应用 setMessages 更新器，还原本地消息列表 */
function reduceMessages(calls: unknown[][]): ChatMessage[] {
  let list: ChatMessage[] = [];
  for (const call of calls) {
    const updater = call[0] as (prev: ChatMessage[]) => ChatMessage[];
    list = updater(list);
  }
  return list;
}

describe('useStreamingChat 发送前置失败保留失败轮', () => {
  it('chat:send 拒绝时保留乐观用户消息并追加可重试失败气泡（不整轮投影刷新）', async () => {
    const ctx = buildRuntime({ invokeResult: { ok: false, error: 'send-rejected' } });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('我的问题');
    });

    const messages = reduceMessages(ctx.setMessages.mock.calls);
    expect(messages).toHaveLength(2);
    expect(messages[0]).toMatchObject({ role: 'user', content: '我的问题' });
    expect(messages[1]).toMatchObject({ role: 'assistant', status: 'failed' });
    expect(messages[1]?.error?.retryable).toBe(true);
    expect(ctx.loadMessages).not.toHaveBeenCalled();
    expect(ctx.setMessagesThreadId).toHaveBeenCalledWith('thread-1');
  });

  it('chat:send 抛异常时与拒绝同口径落失败轮', async () => {
    const ctx = buildRuntime({ invokeThrows: true });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('异常问题');
    });

    const messages = reduceMessages(ctx.setMessages.mock.calls);
    expect(messages.at(-1)).toMatchObject({ role: 'assistant', status: 'failed', content: 'network down' });
    expect(ctx.loadMessages).not.toHaveBeenCalled();
  });

  it('无模型发送前守卫走 flashBanner（缺省回落 flashComposerAttachErr），不产生失败气泡', async () => {
    const withBanner = buildRuntime({ withBanner: true });
    withBanner.runtime = { ...withBanner.runtime, defaultModel: '', currentThreadModelId: '' } as ControlsRuntime;
    const hooked = renderHook(() => useStreamingChatControls(withBanner.runtime));
    await act(async () => {
      await hooked.result.current.sendMessage('无模型消息');
    });
    expect(withBanner.flashBanner).toHaveBeenCalledWith('app.noModelSelected');
    expect(withBanner.setMessages).not.toHaveBeenCalled();

    const withoutBanner = buildRuntime({ withBanner: false });
    withoutBanner.runtime = { ...withoutBanner.runtime, defaultModel: '', currentThreadModelId: '' } as ControlsRuntime;
    const hooked2 = renderHook(() => useStreamingChatControls(withoutBanner.runtime));
    await act(async () => {
      await hooked2.result.current.sendMessage('无模型消息');
    });
    expect(withoutBanner.flashComposerAttachErr).toHaveBeenCalledWith('app.noModelSelected');
    expect(withoutBanner.setMessages).not.toHaveBeenCalled();
  });

  it('skipModelCheck 时无模型仍发送（终端 ACP 通道自解析模型）', async () => {
    const ctx = buildRuntime({ withBanner: true });
    ctx.runtime = { ...ctx.runtime, defaultModel: '', currentThreadModelId: '' } as ControlsRuntime;
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('ACP 消息', { skipModelCheck: true });
    });

    expect(ctx.flashBanner).not.toHaveBeenCalledWith('app.noModelSelected');
    expect(ctx.invoke).toHaveBeenCalledWith('chat:send', expect.anything());
  });
});
