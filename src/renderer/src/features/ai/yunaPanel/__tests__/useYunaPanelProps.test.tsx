// info useYunaPanelProps 集成单测：审批绑定、消息投影、错误重试与 Token 用量
import type { JSX } from 'react';
import { act, fireEvent, render, renderHook, screen } from '@testing-library/react';
import type { YunaPanelChatSource } from '../types';
import { useYunaPanelProps } from '../useYunaPanelProps';

// info panelEntry 闭包依赖 import.meta.env，测试以最小契约替代
jest.mock('../../../../../packages/ide/src/features/yuna/panelEntry', () => {
  // info I18n 上下文桩
  const I18nContext = jest.requireActual<typeof import('react')>('react').createContext(null);
  return {
    useI18n: () => ({
      t: (key: string) => key,
      locale: 'zh-CN',
      setLocale: () => undefined,
    }),
    I18nProvider: ({ children }: { children?: import('react').ReactNode }) =>
      jest.requireActual<typeof import('react')>('react').createElement(
        I18nContext.Provider,
        { value: null },
        children,
      ),
    useMessagesScroll: () => ({
      messagesViewportRef: { current: null },
      messagesTrackRef: { current: null },
      showScrollToBottomButton: false,
      onMessagesScroll: () => undefined,
      scrollMessagesToBottom: () => undefined,
      scheduleMessagesScrollToBottom: () => undefined,
    }),
    segmentsToWireText: (segments: ReadonlyArray<{ kind: string; text?: string }>) =>
      segments.map((segment) => (segment.kind === 'text' ? segment.text ?? '' : '')).join(''),
  };
});

// info 审批卡集成桩：点击真实面板回调，验证直达旧内核
function ApprovalHarness({ chat }: { chat: YunaPanelChatSource }): JSX.Element {
  const props = useYunaPanelProps({ chat });
  return (
    <div>
      <span data-testid="approval-id">{props.toolApprovalRequest?.approvalId ?? ''}</span>
      <button type="button" onClick={() => props.respondToolApproval(true)}>
        allow
      </button>
      <button type="button" onClick={() => props.respondToolApproval(false)}>
        deny
      </button>
      <button type="button" onClick={() => props.onAllowAlwaysToolApproval?.()}>
        always
      </button>
    </div>
  );
}

// info 构造真实形态的对话源
function createSource(overrides: Partial<YunaPanelChatSource> = {}): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 'session-1',
    ...overrides,
  };
}

describe('useYunaPanelProps', () => {
  it('pendingApprovals 映射为审批卡 props，批准/拒绝/始终允许回写旧内核', () => {
    // info 旧内核审批回调
    const approveApproval = jest.fn();
    const denyApproval = jest.fn();
    const alwaysAllowApproval = jest.fn();
    const chat = createSource({
      pendingApprovals: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'git status' } },
      ],
      approveApproval,
      denyApproval,
      alwaysAllowApproval,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.toolApprovalRequest).toMatchObject({
      approvalId: 'a1',
      toolName: 'Bash',
      command: 'git status',
    });

    act(() => result.current.respondToolApproval(true));
    expect(approveApproval).toHaveBeenCalledWith('a1');

    act(() => result.current.respondToolApproval(false));
    expect(denyApproval).toHaveBeenCalledWith('a1');

    act(() => result.current.onAllowAlwaysToolApproval?.());
    expect(alwaysAllowApproval).toHaveBeenCalledWith('a1');
  });

  it('过滤尾部空 assistant，并映射思考/工具过程与用量', () => {
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '你好' },
        {
          id: 'a1',
          role: 'assistant',
          content: '答案',
          thinking: '先想一下',
          tokenUsage: { inputTokens: 3, outputTokens: 4 },
        },
        { id: 'a2', role: 'assistant', content: '' },
      ],
      isStreaming: true,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.persistedMessages).toHaveLength(2);
    expect(result.current.persistedMessages[1]?.thinking).toBe('先想一下');
    expect(result.current.persistedMessages[1]?.content).not.toContain('> **思考**');
    expect(result.current.persistedMessages[1]?.content).toBe('答案');
    expect(result.current.lastTurnUsage).toEqual({ inputTokens: 3, outputTokens: 4 });
    expect(result.current.awaitingReply).toBe(false);
  });

  it('流式失败展示错误态并通过重试入口原样重发用户消息', () => {
    // info 真实发送回调
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '服务不可用',
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));

    expect(result.current.persistedMessages[1]).toMatchObject({
      role: 'assistant',
      content: '服务不可用',
      status: 'failed',
    });

    act(() => result.current.onRetryFailedAssistant?.(1));
    expect(sendMessage).toHaveBeenCalledWith('问题');
  });

  it('失败重试优先走内核锚点重生成，避免重复追加用户消息', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '问题' },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '服务不可用',
      regenerateFrom,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).toHaveBeenCalledWith('u1');
    expect(sendMessage).not.toHaveBeenCalled();
  });

  it('锚点不在当前内核时降级为真实重发用户内容', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'h1', role: 'user', content: '历史问题' },
        { id: 'h2', role: 'assistant', content: '历史回答' },
      ],
      errorMessage: '超时',
      regenerateFrom,
      canRegenerateFrom: () => false,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledWith('历史问题');
  });

  it('纯附件用户消息重试用附件占位文案而非静默 no-op', () => {
    // info 内核锚点重生成与兜底发送
    const regenerateFrom = jest.fn();
    const sendMessage = jest.fn();
    const chat = createSource({
      messages: [
        { id: 'u1', role: 'user', content: '', files: [{ name: 'a.png' }] },
        { id: 'a1', role: 'assistant', content: '' },
      ],
      errorMessage: '超时',
      regenerateFrom,
      canRegenerateFrom: () => true,
      sendMessage,
    });

    const { result } = renderHook(() => useYunaPanelProps({ chat }));
    act(() => result.current.onRetryFailedAssistant?.(1));

    expect(regenerateFrom).not.toHaveBeenCalled();
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(String(sendMessage.mock.calls[0]?.[0])).toContain('a.png');
  });

  it('审批卡按钮回调直达旧内核 approve/deny/alwaysAllow', () => {
    // info 旧内核审批回调
    const approveApproval = jest.fn();
    const denyApproval = jest.fn();
    const alwaysAllowApproval = jest.fn();
    const chat = createSource({
      pendingApprovals: [
        { approvalId: 'a1', toolName: 'Bash', toolArgs: { command: 'git status' } },
      ],
      approveApproval,
      denyApproval,
      alwaysAllowApproval,
    });

    render(<ApprovalHarness chat={chat} />);

    expect(screen.getByTestId('approval-id')).toHaveTextContent('a1');
    fireEvent.click(screen.getByText('allow'));
    expect(approveApproval).toHaveBeenCalledWith('a1');
    fireEvent.click(screen.getByText('deny'));
    expect(denyApproval).toHaveBeenCalledWith('a1');
    fireEvent.click(screen.getByText('always'));
    expect(alwaysAllowApproval).toHaveBeenCalledWith('a1');
  });
});
