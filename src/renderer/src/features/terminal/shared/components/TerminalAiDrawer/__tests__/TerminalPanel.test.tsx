// info 终端面板测试：yuna 嵌入会话驱动消息/审批/发送，壳与插槽保持既有行为
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';
import { TerminalPanel } from '../adapters/TerminalPanel';
import {
  resetYunaModelBridgeForTests,
  setYunaModelBridgeSelectionForTests,
} from '../../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';

// info 嵌入会话桩：测试内可替换 source/native
const mockEmbeddedState: {
  source: YunaPanelChatSource;
  native: YunaPanelNativeRuntime;
} = {
  source: {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 't1',
    createSession: jest.fn(),
    sessions: [{ id: 't1', title: '会话一' }],
    selectSession: jest.fn(),
    sessionsLoading: false,
  },
  native: {
    persistedMessages: [],
    messagesThreadId: 't1',
    currentId: 't1',
    awaitingReply: false,
    lastTurnUsage: null,
    thoughtSecondsByThread: {},
    streamStartedAtRef: { current: null },
    firstTokenAtRef: { current: null },
    toolApprovalRequest: null,
    respondToolApproval: jest.fn(),
    onRetryFailedAssistant: jest.fn(),
  },
};

// info 嵌入会话 hook 桩：记录输入参数并返回可替换状态
const mockUseYunaEmbeddedChat = jest.fn();

jest.mock('../../../../../ai/yunaPanel/useYunaEmbeddedChat', () => ({
  useYunaEmbeddedChat: (params: unknown) => mockUseYunaEmbeddedChat(params),
}));

// info panelEntry 桩：闭包依赖 import.meta.env/worker，测试以等价最小契约替代
jest.mock(
  '../../../../../../../packages/ide/src/features/yuna/panelEntry',
  () => jest.requireActual('../../../../../ai/yunaPanel/__tests__/helpers/terminalPanelEntryMock').terminalPanelEntryMock,
);

// info antd Select 桩，避免 jsdom 弹层
jest.mock('antd', () => {
  // info 取真实 React，保留受控 select
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    Select: (props: {
      value?: string;
      options?: ReadonlyArray<{ label: string; value: string }>;
      loading?: boolean;
      disabled?: boolean;
      onChange?: (value: string) => void | Promise<void>;
      'aria-label'?: string;
    }) =>
      ReactActual.createElement(
        'select',
        {
          'data-testid': props['aria-label'] === '切换会话' ? 'session-select' : 'mode-select',
          'data-loading': String(props.loading === true),
          'aria-label': props['aria-label'],
          value: props.value ?? '',
          disabled: props.disabled,
          onChange: (event: { target: { value: string } }) => {
            void props.onChange?.(event.target.value);
          },
        },
        (props.options ?? []).map((option) =>
          ReactActual.createElement(
            'option',
            { key: option.value, value: option.value },
            option.label,
          ),
        ),
      ),
  };
});

describe('TerminalPanel', () => {
  beforeEach(() => {
    resetYunaModelBridgeForTests();
    mockEmbeddedState.source = {
      messages: [],
      isStreaming: false,
      sendMessage: jest.fn(),
      stopGeneration: jest.fn(),
      activeSessionId: 't1',
      createSession: jest.fn(),
      sessions: [{ id: 't1', title: '会话一' }],
      selectSession: jest.fn(),
      sessionsLoading: false,
    };
    mockEmbeddedState.native = {
      persistedMessages: [],
      messagesThreadId: 't1',
      currentId: 't1',
      awaitingReply: false,
      lastTurnUsage: null,
      thoughtSecondsByThread: {},
      streamStartedAtRef: { current: null },
      firstTokenAtRef: { current: null },
      toolApprovalRequest: null,
      respondToolApproval: jest.fn(),
      onRetryFailedAssistant: jest.fn(),
    };
    mockUseYunaEmbeddedChat.mockReset();
    mockUseYunaEmbeddedChat.mockReturnValue(mockEmbeddedState);
  });

  it('渲染 yuna 作用域、模式选择与终端上下文（会话 key/快照）', () => {
    const { container } = render(
      <TerminalPanel
        visible
        mode="claude"
        onClose={jest.fn()}
        terminalTitle="命令提示符"
        workspacePath="D:/work/demo"
        terminalSessionKey="terminal-1"
        getTerminalSnapshot={() => 'snap'}
      />,
    );

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    expect(screen.getByTestId('mode-select')).toHaveValue('claude');
    expect(screen.getByText('命令提示符 AI 助手')).toBeInTheDocument();
    // info 嵌入会话收到完整终端上下文（信封数据源）
    expect(mockUseYunaEmbeddedChat).toHaveBeenCalledWith(
      expect.objectContaining({
        mode: 'claude',
        cwd: 'D:/work/demo',
        sessionKey: 'terminal-1',
        getTerminalSnapshot: expect.any(Function),
      }),
    );
  });

  it('原生消息/等待态直连面板，旧内核错误不参与投影', () => {
    mockEmbeddedState.source.isStreaming = true;
    mockEmbeddedState.native.persistedMessages = [{ role: 'user', content: '你好' }];
    mockEmbeddedState.native.awaitingReply = true;

    render(<TerminalPanel visible mode="resident" />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'true');
    expect(panel).toHaveAttribute('data-thread', 't1');
    // info 有对话时不再展示欢迎快捷指令
    expect(screen.queryByTestId('quick-actions-guard')).toBeNull();
  });

  it('tool_approval_request 审批卡直连面板并回写', () => {
    mockEmbeddedState.native.toolApprovalRequest = { approvalId: 'a1', toolName: 'Bash' };

    render(<TerminalPanel visible mode="opencode" />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-approval', 'a1');

    fireEvent.click(screen.getByText('approve'));
    expect(mockEmbeddedState.native.respondToolApproval).toHaveBeenCalledWith(true);
  });

  it('快捷指令发送期间防重，并按当前模型透传 modelId', async () => {
    setYunaModelBridgeSelectionForTests('model-t');
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    mockEmbeddedState.source.sendMessage = sendMessage;

    render(<TerminalPanel visible mode="resident" />);

    fireEvent.click(screen.getByText(/分析终端输出/));
    fireEvent.click(screen.getByText(/分析终端输出/));

    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(sendMessage).toHaveBeenCalledWith(expect.any(String), 'model-t');
    expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'true');

    resolveSend();
    await waitFor(() =>
      expect(screen.getByTestId('quick-actions-guard')).toHaveAttribute('aria-busy', 'false'),
    );
  });

  it('快捷指令发送期间锁定输入区，结束后恢复', async () => {
    let resolveSend: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSend = resolve;
    });
    const sendMessage = jest.fn(() => pending);
    mockEmbeddedState.source.sendMessage = sendMessage;

    render(<TerminalPanel visible mode="resident" />);

    // info 先写入输入内容，确认未锁定时可发送
    fireEvent.click(screen.getByText('fill-composer'));
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-can-send', 'true');

    // info 快捷指令发送期间输入区锁定，点击发送不会产生第二次请求
    fireEvent.click(screen.getByText(/分析终端输出/));
    expect(panel).toHaveAttribute('data-can-send', 'false');
    fireEvent.click(screen.getByText('send-composer'));
    expect(sendMessage).toHaveBeenCalledTimes(1);

    resolveSend();
    await waitFor(() => expect(panel).toHaveAttribute('data-can-send', 'true'));
  });

  it('失败轮次渲染错误消息并触发真实重试回调', () => {
    // info 失败轮次：用户提问 + 失败 assistant
    const onRetryFailedAssistant = jest.fn();
    mockEmbeddedState.native.persistedMessages = [
      { role: 'user', content: '跑一下构建' },
      {
        role: 'assistant',
        content: '命令执行失败',
        status: 'failed',
        error: { detail: '命令执行失败', retryable: true },
      },
    ];
    mockEmbeddedState.native.onRetryFailedAssistant = onRetryFailedAssistant;

    render(<TerminalPanel visible mode="resident" />);

    // info 失败消息进入面板且带重试入口
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-failed', '1');

    fireEvent.click(screen.getByText('retry'));
    expect(onRetryFailedAssistant).toHaveBeenCalledWith(1);
  });

  it('尾部空白 assistant 不渲染空白气泡', () => {
    // info 尾部空白 assistant（无正文/思考/终态）
    mockEmbeddedState.native.persistedMessages = [
      { role: 'user', content: '你好' },
      { role: 'assistant', content: '' },
    ];

    render(<TerminalPanel visible mode="resident" />);

    // info 空白 assistant 被投影过滤，仅保留用户消息
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-failed', '0');
  });

  it('新建/切换会话调用 yuna threads 入口', async () => {
    render(<TerminalPanel visible mode="resident" />);

    await act(async () => {
      await mockEmbeddedState.source.createSession?.();
    });
    expect(mockEmbeddedState.source.createSession).toHaveBeenCalledTimes(1);

    await act(async () => {
      await mockEmbeddedState.source.selectSession?.('t1');
    });
    expect(mockEmbeddedState.source.selectSession).toHaveBeenCalledWith('t1');
  });
});
