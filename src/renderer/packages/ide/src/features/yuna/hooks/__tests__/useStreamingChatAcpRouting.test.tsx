/**
 * 编码 CLI ACP 发送分流回归测试（T20）
 * - 绑定线程发送直连 CODECLI_ACP_PROMPT（axios POST），不调用 chat:send；
 * - 未绑定线程保持既有 chat:send 链路；
 * - 1:1 参考语义（sendMessage 即返 turnId/msgId）：用户消息由主进程先行落库，
 *   渲染层不乐观追加，prompt 即返后 loadMessages 拉取上屏（单一来源不重复）；
 * - 主进程返回 error 信封时展示错误，不 loadMessages。
 */
import { act, renderHook } from '@testing-library/react';
import { useStreamingChatControls } from '../../../../../../agent-chat/src/hooks/useStreamingChat';

// info mock axios 实例（nodeServer POST 通道）
const postMock = jest.fn();
jest.mock('../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  axiosInstance: { post: (...args: unknown[]) => postMock(...args) },
}));

type ControlsRuntime = Parameters<typeof useStreamingChatControls>[0];

/** 构造最小 controls runtime；invoke 按 channel 返回可控回包 */
function buildRuntime(options: {
  /** 预置的 ACP 绑定表（threadId → binding） */
  bindings?: Record<string, { cliId: string }>;
  /** 按 channel 派生回包 */
  respond?: (channel: string) => unknown;
}) {
  const invoke = jest.fn((channel: string) => Promise.resolve(options.respond?.(channel)));
  const setComposerSegments = jest.fn();
  const setMessages = jest.fn();
  const flashComposerAttachErr = jest.fn();
  const setAwaitingReply = jest.fn();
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
    flashComposerAttachErr,
    t: (key: string) => key,
    clearAgentReviewForThread: jest.fn(),
    clearRootUserInputRequest: jest.fn(),
    startTeamSession: jest.fn(),
    clearPlanQuestion: jest.fn(),
    clearMistakeLimitRequest: jest.fn(),
    planBuildPendingMarkerRef: { current: null },
    setAwaitingReply,
    setStreamingThreadId: jest.fn(),
    streamStartedAtRef: { current: null },
    codeCliAcpBindingsRef: { current: options.bindings ?? {} },
  } as unknown as ControlsRuntime;
  return { runtime, invoke, setComposerSegments, setMessages, flashComposerAttachErr, setAwaitingReply, loadMessages };
}

describe('useStreamingChatControls ACP 发送分流（T20）', () => {
  beforeEach(() => {
    postMock.mockReset();
  });

  it('绑定线程发送直连 CODECLI_ACP_PROMPT，不调用 chat:send', async () => {
    postMock.mockResolvedValue({ data: { queued: false } });
    const ctx = buildRuntime({
      bindings: { 'thread-1': { cliId: 'claude-code' } },
      respond: () => ({ ok: true }),
    });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('你好 ACP');
    });

    expect(postMock).toHaveBeenCalledWith(
      expect.stringContaining('/acp/prompt'),
      expect.objectContaining({ threadId: 'thread-1', blocks: [{ type: 'text', text: '你好 ACP' }] }),
      expect.objectContaining({ timeout: 30_000 }),
    );
    const channels = ctx.invoke.mock.calls.map((call) => call[0]);
    expect(channels).not.toContain('chat:send');
    // info 1:1 参考语义：不乐观追加（用户消息由主进程落库 + loadMessages 上屏）
    expect(ctx.setMessages).not.toHaveBeenCalled();
    // info prompt 即返后拉取落库消息（用户消息上屏）
    expect(ctx.loadMessages).toHaveBeenCalledWith('thread-1');
    expect(ctx.setComposerSegments).toHaveBeenCalledWith([]);
    expect(ctx.setAwaitingReply).toHaveBeenCalledWith(true);
  });

  it('未绑定线程保持 chat:send 既有链路', async () => {
    postMock.mockResolvedValue({ data: { queued: false } });
    const ctx = buildRuntime({
      respond: (channel) => (channel === 'chat:send' ? { ok: true } : { ok: true, queue: [] }),
    });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('普通消息');
    });

    expect(postMock).not.toHaveBeenCalled();
    expect(ctx.invoke).toHaveBeenCalledWith('chat:send', expect.objectContaining({ threadId: 'thread-1', text: '普通消息' }));
  });

  it('主进程返回 error 信封时提示错误且不拉取消息', async () => {
    postMock.mockResolvedValue({ data: { error: { errorKind: 'timeout', message: '启动超时' } } });
    const ctx = buildRuntime({ bindings: { 'thread-1': { cliId: 'claude-code' } } });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('会失败的消息');
    });

    expect(ctx.flashComposerAttachErr).toHaveBeenCalledWith('启动超时');
    expect(ctx.loadMessages).not.toHaveBeenCalled();
    expect(ctx.setAwaitingReply).toHaveBeenCalledWith(true);
  });

  it('图片 parts 转为 image block 发送', async () => {
    postMock.mockResolvedValue({ data: { queued: false } });
    const ctx = buildRuntime({ bindings: { 'thread-1': { cliId: 'claude-code' } } });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('带图消息', {
        segments: [{ id: 's1', kind: 'file', path: 'a.png' } as never],
      });
    });

    expect(postMock).toHaveBeenCalledWith(
      '/ai/code-cli/acp/prompt',
      expect.objectContaining({
        threadId: 'thread-1',
        blocks: expect.arrayContaining([
          { type: 'text', text: '带图消息' },
          { type: 'image', path: 'a.png', mimeType: 'image/png' },
        ]),
      }),
      expect.anything(),
    );
  });

  it('非图片文件 parts 仍显式拒绝', async () => {
    postMock.mockResolvedValue({ data: { queued: false } });
    const ctx = buildRuntime({ bindings: { 'thread-1': { cliId: 'claude-code' } } });
    const { result } = renderHook(() => useStreamingChatControls(ctx.runtime));

    await act(async () => {
      await result.current.sendMessage('带文件消息', {
        segments: [{ id: 's1', kind: 'file', path: 'a.txt' } as never],
      });
    });

    expect(postMock).not.toHaveBeenCalled();
    expect(ctx.flashComposerAttachErr).toHaveBeenCalledWith('app.codeCliAcpTextOnly');
  });
});
