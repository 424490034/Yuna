// info 终端面板测试：统一对话抽屉复用 yuna 线程栏，消息/审批/快捷指令保持既有行为
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type {
  YunaPanelChatSource,
  YunaPanelNativeRuntime,
} from '../../../../../ai/yunaPanel/types';
import { TerminalPanel } from '../adapters/TerminalPanel';
import {
  resetYunaModelBridgeForTests,
} from '../../../../../ai/yunaPanel/__tests__/helpers/modelBridgeTestUtils';

// info 线程行桩数据（含用户消息才会进入 Tab 栏）
interface MockThreadRow {
  // info 线程标识
  id: string;
  // info 线程标题
  title: string;
  // info 是否已有用户消息
  hasUserMessages: boolean;
  // info 更新时间
  updatedAt: number;
  // info 创建时间
  createdAt: number;
  // info 是否今日线程
  isToday: boolean;
}

// info 线程 API 桩（与 useYunaEmbeddedThreads 输出同形）
interface MockThreadsApi {
  // info 线程状态与方法
  threads: {
    // info 线程列表
    threads: MockThreadRow[];
    // info 当前线程
    currentId: string | null;
    // info 刷新线程列表
    refreshThreads: () => Promise<void>;
  };
  // info 切换线程
  selectThread: (threadId: string) => Promise<void>;
  // info 新建线程
  createThread: () => Promise<void>;
}

// info 嵌入会话桩：测试内可替换 source/native/threadsApi
const mockEmbeddedState: {
  source: YunaPanelChatSource;
  native: YunaPanelNativeRuntime;
  threadsApi: MockThreadsApi;
  shell: undefined;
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
  threadsApi: {
    threads: {
      threads: [
        {
          id: 't1',
          title: '会话一',
          hasUserMessages: true,
          updatedAt: 2,
          createdAt: 1,
          isToday: true,
        },
      ],
      currentId: 't1',
      refreshThreads: jest.fn(async () => undefined),
    },
    selectThread: jest.fn(async () => undefined),
    createThread: jest.fn(async () => undefined),
  },
  shell: undefined,
};

// info 嵌入会话 hook 桩：记录输入参数并返回可替换状态
const mockUseYunaEmbeddedChat = jest.fn();

jest.mock('../../../../../../../packages/agent-chat/src/runtime/useYunaEmbeddedChat', () => ({
  useYunaEmbeddedChat: (params: unknown) => mockUseYunaEmbeddedChat(params),
}));

// info panelEntry 桩：闭包依赖 import.meta.env/worker，测试以等价最小契约替代
jest.mock(
  '../../../../../../../packages/agent-chat/src/panelEntry',
  () => jest.requireActual('../../../../../ai/yunaPanel/__tests__/helpers/terminalPanelEntryMock').terminalPanelEntryMock,
);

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
    mockEmbeddedState.threadsApi = {
      threads: {
        threads: [
          {
            id: 't1',
            title: '会话一',
            hasUserMessages: true,
            updatedAt: 2,
            createdAt: 1,
            isToday: true,
          },
        ],
        currentId: 't1',
        refreshThreads: jest.fn(async () => undefined),
      },
      selectThread: jest.fn(async () => undefined),
      createThread: jest.fn(async () => undefined),
    };
    mockUseYunaEmbeddedChat.mockReset();
    mockUseYunaEmbeddedChat.mockReturnValue(mockEmbeddedState);
  });

  it('渲染统一对话抽屉，按 resident 传入终端上下文并移除模式选择', async () => {
    // info 关闭回调（由 rail 的 extraActions 触发）
    const onClose = jest.fn();
    const { container } = render(
      <TerminalPanel workspaceKind="terminal"
        visible
        onClose={onClose}
        workspacePath="D:/work/demo"
        terminalSessionKey="terminal-1"
        getTerminalSnapshot={() => 'snap'}
      />,
    );

    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    // info Tab 栏接管线程列表与新建入口
    expect(screen.getByTestId('editor-chat-rail')).toHaveAttribute('data-threads', '1');
    expect(screen.queryByLabelText('终端 AI 工作模式')).toBeNull();
    // info 嵌入会话收到 createEnvelopeShell，由它注入终端域信封（cwd / 会话标识 / 终端快照）
    expect(mockUseYunaEmbeddedChat).toHaveBeenCalledWith(
      expect.objectContaining({ createEnvelopeShell: expect.any(Function) }),
    );
    const lastCall = mockUseYunaEmbeddedChat.mock.calls[mockUseYunaEmbeddedChat.mock.calls.length - 1][0] as {
      createEnvelopeShell: (shell: {
        invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
      }) => { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> };
    };
    const baseInvoke = jest.fn(async () => ({}));
    const envelopeShell = lastCall.createEnvelopeShell({ invoke: baseInvoke });
    await envelopeShell.invoke('chat:send', { threadId: 't1', text: 'hi' });
    expect(baseInvoke).toHaveBeenCalledWith(
      'chat:send',
      expect.objectContaining({
        threadId: 't1',
        text: 'hi',
        featureType: 'terminal',
        featureContext: expect.objectContaining({
          mode: 'resident',
          cwd: 'D:/work/demo',
          sessionKey: 'terminal-1',
          terminalSnapshot: 'snap',
        }),
      }),
    );

    fireEvent.click(screen.getByTitle('common.close'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('rail 新建入口调用 yuna threads 建会', async () => {
    render(<TerminalPanel workspaceKind="terminal" visible />);

    await act(async () => {
      fireEvent.click(screen.getByTitle('app.newAgent'));
    });

    expect(mockEmbeddedState.threadsApi.createThread).toHaveBeenCalledTimes(1);
  });

  it('原生消息/等待态直连面板，旧内核错误不参与投影', () => {
    mockEmbeddedState.source.isStreaming = true;
    mockEmbeddedState.native.persistedMessages = [{ role: 'user', content: '你好' }];
    mockEmbeddedState.native.awaitingReply = true;

    render(<TerminalPanel workspaceKind="terminal" visible />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-awaiting', 'true');
    expect(panel).toHaveAttribute('data-thread', 't1');
    // info 有对话时不再展示空态 logo
    expect(screen.queryByTestId('embedded-empty-logo')).toBeNull();
  });

  it('tool_approval_request 审批卡直连面板并回写', () => {
    mockEmbeddedState.native.toolApprovalRequest = { approvalId: 'a1', toolName: 'Bash' };

    render(<TerminalPanel workspaceKind="terminal" visible />);

    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-approval', 'a1');

    fireEvent.click(screen.getByText('approve'));
    expect(mockEmbeddedState.native.respondToolApproval).toHaveBeenCalledWith(true);
  });

  it('空态仅渲染单 logo，不渲染快捷指令', () => {
    render(<TerminalPanel workspaceKind="terminal" visible />);

    expect(screen.getByTestId('embedded-empty-logo')).toBeInTheDocument();
    expect(screen.queryByTestId('quick-actions-guard')).toBeNull();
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

    render(<TerminalPanel workspaceKind="terminal" visible />);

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

    render(<TerminalPanel workspaceKind="terminal" visible />);

    // info 空白 assistant 被投影过滤，仅保留用户消息
    const panel = screen.getByTestId('agent-chat-panel');
    expect(panel).toHaveAttribute('data-messages', '1');
    expect(panel).toHaveAttribute('data-failed', '0');
  });
});
