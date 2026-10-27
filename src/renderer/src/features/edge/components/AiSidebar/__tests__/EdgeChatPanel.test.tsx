import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { EdgeChatPanel } from '../EdgeChatPanel';
import { createTestSessions } from './helpers/edgeChatPanelMocks';

// info 内核与历史源契约桩（测试内通过可变状态推进流式）
const mockKernelState: {
  messages: Array<{ id: string; role: 'user' | 'assistant'; content: string }>;
  status: 'ready' | 'submitted' | 'streaming' | 'error';
  sendMessage: jest.Mock;
  stop: jest.Mock;
  pendingApprovals: Array<{ approvalId: string; toolCallId: string; toolName: string }>;
  error: { message: string } | undefined;
  approveApproval: jest.Mock;
  denyApproval: jest.Mock;
  regenerateFrom: jest.Mock;
  setMessages: jest.Mock;
} = {
  messages: [],
  status: 'ready',
  sendMessage: jest.fn(),
  stop: jest.fn(),
  pendingApprovals: [],
  error: undefined,
  approveApproval: jest.fn(),
  denyApproval: jest.fn(),
  regenerateFrom: jest.fn(),
  setMessages: jest.fn(),
};

// info 历史消息桩
const mockTopicState: { uiMessages: Array<{ id: string; role: string; content: string }> } = {
  uiMessages: [],
};

// info Redux 标签页状态桩
const mockReduxState: {
  apps: { edge: { tabs: Array<Record<string, unknown>>; activeTabId: string | null } };
} = { apps: { edge: { tabs: [], activeTabId: null } } };

// info 统一流发送槽捕获（验证 capabilities 合并）
const mockTransportState: {
  sender: ((text: string, modelId?: string, capabilities?: Record<string, unknown>) => void) | null;
} = { sender: null };

jest.mock('react-redux', () => ({
  useSelector: (selector: (state: unknown) => unknown) => selector(mockReduxState),
}));

jest.mock('../../../../../components/ai/shared/hooks/useChatWithHistory', () => ({
  useChatWithHistory: () => mockKernelState,
}));

jest.mock('../../../../../components/ai/shared/hooks/useTopicMessages', () => ({
  useTopicMessages: () => ({ uiMessages: mockTopicState.uiMessages }),
}));

jest.mock('../../../../../components/ai/shared/transport/unifiedStreamSender', () => ({
  registerUnifiedStreamSender: (sender: typeof mockTransportState.sender) => {
    mockTransportState.sender = sender;
  },
  unregisterUnifiedStreamSender: () => {
    mockTransportState.sender = null;
  },
}));

jest.mock('../../../../../../setupAxios', () => ({ getServePort: () => 13114 }));

jest.mock('../adapters/EdgePanel', () => {
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  const { createEdgePanelMock } = jest.requireActual<
    typeof import('./helpers/edgeChatPanelMocks')
  >('./helpers/edgeChatPanelMocks');
  return createEdgePanelMock(ReactActual);
});

// info 构造侧栏 Props
function createProps(
  conversationSessions: React.ComponentProps<typeof EdgeChatPanel>['conversationSessions'],
  sendExtraBody: Record<string, unknown> = {
    edgeParams: {
      conversationId: 'session-1',
      tabId: 'tab-1',
      tabUrl: 'https://example.com/a',
    },
  },
): React.ComponentProps<typeof EdgeChatPanel> {
  return {
    conversationSessions,
    sendExtraBody,
    selectedElement: null,
    isElementSelectionSupported: false,
    onClearElement: jest.fn(),
    selectionMode: 'idle',
    onStartElementSelection: jest.fn(),
    onCancelElementSelection: jest.fn(),
    title: 'Edge AI 助手',
  };
}

describe('EdgeChatPanel', () => {
  beforeEach(() => {
    mockKernelState.messages = [];
    mockKernelState.status = 'ready';
    mockKernelState.sendMessage = jest.fn();
    mockKernelState.stop = jest.fn();
    mockKernelState.pendingApprovals = [];
    mockKernelState.error = undefined;
    mockKernelState.approveApproval = jest.fn();
    mockKernelState.denyApproval = jest.fn();
    mockKernelState.regenerateFrom = jest.fn();
    mockKernelState.setMessages = jest.fn();
    mockTopicState.uiMessages = [];
    mockTransportState.sender = null;
    mockReduxState.apps.edge = {
      tabs: [
        {
          id: 'tab-1',
          title: '页面一',
          url: 'https://example.com/a',
          isLoading: false,
          canGoBack: false,
          canGoForward: false,
          createdAt: 0,
          isActive: true,
        },
      ],
      activeTabId: 'tab-1',
    };
  });

  it('从 Redux 当前标签页生成 tabInfo 并传给面板', () => {

    render(<EdgeChatPanel {...createProps(createTestSessions())} />);

    const panel = screen.getByTestId('edge-panel');
    expect(panel).toHaveAttribute('data-tab-url', 'https://example.com/a');
    expect(panel).toHaveAttribute('data-tab-title', '页面一');
    expect(panel).toHaveAttribute('data-sessions', '1');
  });

  it('sendExtraBody 原样进入 edgeParams，且源发送返回 Promise', async () => {

    const props = createProps(createTestSessions());
    const { rerender } = render(<EdgeChatPanel {...props} />);

    fireEvent.click(screen.getByText('发送'));

    expect(mockKernelState.sendMessage).toHaveBeenCalledTimes(1);
    expect(mockKernelState.sendMessage).toHaveBeenCalledWith(
      '你好',
      expect.objectContaining({
        modelId: undefined,
        extraBody: expect.objectContaining({
          edgeParams: expect.objectContaining({
            conversationId: 'session-1',
            tabId: 'tab-1',
            tabUrl: 'https://example.com/a',
          }),
        }),
      }),
    );
    expect(screen.getByTestId('edge-panel')).toHaveAttribute('data-send-result', 'promise');

    // info 推进流式状态，释放等待中的 Promise
    mockKernelState.status = 'streaming';
    rerender(<EdgeChatPanel {...props} />);
    mockKernelState.status = 'ready';
    rerender(<EdgeChatPanel {...props} />);
    await act(async () => undefined);
  });

  it('面板发送透传所选模型 id 到旧内核请求体', async () => {
    const props = createProps(createTestSessions());
    const { rerender } = render(<EdgeChatPanel {...props} />);

    fireEvent.click(screen.getByText('带模型发送'));

    expect(mockKernelState.sendMessage).toHaveBeenCalledWith(
      '模型消息',
      expect.objectContaining({ modelId: 'model-y' }),
    );

    // info 推进流式状态，释放等待中的 Promise
    mockKernelState.status = 'streaming';
    rerender(<EdgeChatPanel {...props} />);
    mockKernelState.status = 'ready';
    rerender(<EdgeChatPanel {...props} />);
    await act(async () => undefined);
  });

  it('锚点重试按当前模型透传 modelId 与重生成标记', async () => {
    mockKernelState.messages = [
      { id: 'u1', role: 'user', content: '重试问题' },
      { id: 'a1', role: 'assistant', content: '' },
    ];
    const props = createProps(createTestSessions());
    const { rerender } = render(<EdgeChatPanel {...props} />);

    fireEvent.click(screen.getByText('带模型重试'));

    expect(mockKernelState.setMessages).toHaveBeenCalled();
    expect(mockKernelState.sendMessage).toHaveBeenCalledWith(
      '重试问题',
      expect.objectContaining({
        modelId: 'model-r',
        extraBody: expect.objectContaining({
          parentAnchorId: 'u1',
          trigger: 'regenerate-message',
        }),
      }),
    );

    // info 推进流式状态，释放等待中的 Promise
    mockKernelState.status = 'streaming';
    rerender(<EdgeChatPanel {...props} />);
    mockKernelState.status = 'ready';
    rerender(<EdgeChatPanel {...props} />);
    await act(async () => undefined);
  });

  it('统一流发送槽把 capabilities 合并进 edgeParams', () => {

    render(<EdgeChatPanel {...createProps(createTestSessions())} />);

    expect(mockTransportState.sender).not.toBeNull();
    mockTransportState.sender?.('引导消息', 'model-x', {
      webSearch: true,
      reasoningEffort: 'high',
    });

    expect(mockKernelState.sendMessage).toHaveBeenCalledWith(
      '引导消息',
      expect.objectContaining({
        modelId: 'model-x',
        extraBody: expect.objectContaining({
          reasoningEffort: 'high',
          edgeParams: expect.objectContaining({
            conversationId: 'session-1',
            webSearch: true,
          }),
        }),
      }),
    );
  });

  it('中止生成、新建会话与会话切换接到真实会话管理器', () => {

    const sessions = createTestSessions();
    render(<EdgeChatPanel {...createProps(sessions)} />);

    fireEvent.click(screen.getByText('停止'));
    expect(mockKernelState.stop).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('新建'));
    expect(sessions.createNew).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByText('切换'));
    expect(sessions.select).toHaveBeenCalledWith('session-2');
  });

  it('会话未就绪时拒绝发送（空 chatId 守护）', () => {

    const sessions = createTestSessions({ activeSessionId: null, activeTitle: '' });
    render(<EdgeChatPanel {...createProps(sessions)} />);

    fireEvent.click(screen.getByText('发送'));

    expect(mockKernelState.sendMessage).not.toHaveBeenCalled();
    expect(screen.getByTestId('edge-panel')).toHaveAttribute('data-send-result', 'promise');
  });

  it('历史消息与内存消息按 id 去重合并', () => {

    mockTopicState.uiMessages = [{ id: 'h1', role: 'user', content: '历史' }];
    mockKernelState.messages = [
      { id: 'h1', role: 'user', content: '历史（新）' },
      { id: 'l1', role: 'assistant', content: '实时' },
    ];

    render(<EdgeChatPanel {...createProps(createTestSessions())} />);

    const panel = screen.getByTestId('edge-panel');
    expect(panel).toHaveAttribute('data-messages', '2');
    expect(panel).toHaveAttribute('data-contents', 'h1:历史（新）|l1:实时');
  });

  it('待审批工具透传到面板数据源', () => {
    mockKernelState.pendingApprovals = [
      { approvalId: 'a1', toolCallId: 't1', toolName: 'Bash' },
    ];

    render(<EdgeChatPanel {...createProps(createTestSessions())} />);

    expect(screen.getByTestId('edge-panel')).toHaveAttribute('data-approvals', '1');
  });
});

