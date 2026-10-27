/**
 * AgentChatContent TDD 测试
 * 覆盖: yuna 面板装配、每 Agent 会话切换、加载/错误态、生成中状态
 * 会话模型：resolve(agentId) 生成确定性 sessionId，每个 Agent 固定一个会话
 */
import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { useChatWithHistory } from '../../../../../../components/ai/shared/hooks/useChatWithHistory';
import { useTopicMessages } from '../../../../../../components/ai/shared/hooks/useTopicMessages';
import {
  createChatState,
  createHistoryMessage,
  createTopicResult,
} from './helpers/agentChatFixtures';

// info 可控的会话解析 / 预热 mock
const mockResolveFetch = jest.fn(
  ({ data }: { data: { agentId: string } }) =>
    Promise.resolve({ data: { data: { sessionId: `session-${data.agentId}` } } }),
);
const mockPrewarmFetch = jest.fn(() =>
  Promise.resolve({ data: { data: { sessionId: 'warm' } } }),
);

jest.mock('../../../../../../apis/aiRuntime/agentSession', () => ({
  useAgentSessionResolve: () => [{ data: null, loading: false, error: null }, mockResolveFetch],
  useAgentSessionPrewarm: () => [{ data: null, loading: false, error: null }, mockPrewarmFetch],
}));

// info mock 独立 Chat 实例与历史消息加载（由各用例注入数据）
jest.mock(
  '../../../../../../components/ai/shared/hooks/useChatWithHistory',
  () => ({ useChatWithHistory: jest.fn() }),
);
jest.mock(
  '../../../../../../components/ai/shared/hooks/useTopicMessages',
  () => ({ useTopicMessages: jest.fn() }),
);

// info mock yuna 面板入口（完整闭包含 import.meta.env，ts-jest 无法加载）
jest.mock('../../../../../../../packages/ide/src/features/yuna/panelEntry', () =>
  jest
    .requireActual<{ createPanelEntryMock: () => Record<string, unknown> }>(
      './helpers/agentChatPanelMock',
    )
    .createPanelEntryMock(),
);

// info 导入被测组件与 mock 函数引用
import { AgentChatContent } from '../AgentChatContent';

const mockedChatHistory = jest.mocked(useChatWithHistory);
const mockedTopicMessages = jest.mocked(useTopicMessages);
describe('AgentChatContent — yuna 面板装配', () => {
  beforeEach(() => {
    mockResolveFetch.mockClear();
    mockResolveFetch.mockImplementation(
      ({ data }: { data: { agentId: string } }) =>
        Promise.resolve({
          data: { data: { sessionId: `session-${data.agentId}` } },
        }),
    );
    mockPrewarmFetch.mockClear();
    mockPrewarmFetch.mockResolvedValue({ data: { data: { sessionId: 'warm' } } });
    mockedChatHistory.mockReset();
    mockedChatHistory.mockReturnValue(createChatState());
    mockedTopicMessages.mockReset();
    mockedTopicMessages.mockReturnValue(createTopicResult());
  });

  it('渲染 yuna 面板而非旧聊天组件，并展示 Agent 信息', async () => {
    const { container } = render(
      <AgentChatContent agentId="agent-1" agentName="测试Agent" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    });
    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByText('测试Agent')).toBeInTheDocument();
    expect(screen.queryByTestId('v2-chat-content-chat')).toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute(
      'data-thread',
      'session-agent-1',
    );
  });

  it('会话解析完成前展示加载态，完成后回填历史消息', async () => {
    let resolveSession:
      | ((value: { data: { data: { sessionId: string } } }) => void)
      | undefined;
    mockResolveFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSession = resolve;
        }),
    );
    mockedTopicMessages.mockReturnValue(
      createTopicResult({
        uiMessages: [createHistoryMessage('h1', 'user', '历史问题')],
      }),
    );

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('agent-session-loading')).toBeInTheDocument();

    await act(async () => {
      resolveSession?.({ data: { data: { sessionId: 'session-1' } } });
    });

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute(
        'data-thread',
        'session-1',
      );
    });
    expect(screen.getByTestId('slot-messages')).toHaveTextContent('历史问题');
  });

  it('切换 Agent 时会话与上下文随之切换', async () => {
    mockedTopicMessages.mockImplementation((topicId: string) =>
      createTopicResult({
        uiMessages:
          topicId === 'agent-session:session-agent-1'
            ? [createHistoryMessage('a1', 'user', 'Agent1 历史')]
            : [createHistoryMessage('b1', 'user', 'Agent2 历史')],
      }),
    );
    mockedChatHistory.mockImplementation((chatId: string) =>
      createChatState({
        messages: [
          {
            id: `live-${chatId}`,
            role: 'user',
            content: `${chatId} 实时`,
            timestamp: 0,
          },
        ],
      }),
    );

    const { rerender } = render(
      <AgentChatContent agentId="agent-1" agentName="Agent1" />,
    );
    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute(
        'data-thread',
        'session-agent-1',
      );
    });
    expect(screen.getByTestId('slot-messages')).toHaveTextContent('Agent1 历史');

    rerender(<AgentChatContent agentId="agent-2" agentName="Agent2" />);

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute(
        'data-thread',
        'session-agent-2',
      );
    });
    expect(screen.getByTestId('slot-messages')).toHaveTextContent('Agent2 历史');
    expect(screen.queryByText('Agent1 历史')).toBeNull();
    expect(mockPrewarmFetch).toHaveBeenLastCalledWith({
      data: { sessionId: 'session-agent-2' },
    });
    expect(screen.getByText('Agent2')).toBeInTheDocument();
  });

  it('生成过程中展示进行中状态', async () => {
    mockedChatHistory.mockReturnValue(
      createChatState({
        status: 'streaming',
        messages: [{ id: 'u1', role: 'user', content: '你好', timestamp: 0 }],
      }),
    );

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    });
    expect(screen.getByTestId('agent-streaming')).toHaveTextContent('生成中');
  });

  it('历史消息加载中展示提示条', async () => {
    mockedTopicMessages.mockReturnValue(createTopicResult({ isLoading: true }));

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);

    await waitFor(() => {
      expect(screen.getByTestId('agent-history-loading')).toBeInTheDocument();
    });
  });

  it('流式对话出错时展示错误提示条并可重试', async () => {
    const regenerateFrom = jest.fn();
    mockedChatHistory.mockReturnValue(
      createChatState({
        error: new Error('stream failed'),
        messages: [{ id: 'u1', role: 'user', content: '你好', timestamp: 0 }],
        regenerateFrom,
      }),
    );

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-error')).toHaveTextContent(
        'stream failed',
      );
    });
    fireEvent.click(screen.getByTestId('agent-chat-retry'));
    expect(regenerateFrom).toHaveBeenCalledWith('u1');
  });

  it('会话初始化失败时展示错误态与重试入口', async () => {
    mockResolveFetch.mockRejectedValueOnce(new Error('resolve failed'));

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    await waitFor(() => {
      expect(screen.getByText('会话初始化失败，请重试')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('session-retry'));

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    });
  });

  it('点击返回按钮触发 onBack 回调', async () => {
    const onBack = jest.fn();

    render(
      <AgentChatContent
        agentId="agent-1"
        agentName="测试Agent"
        onBack={onBack}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('back-btn')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByTestId('back-btn'));
    expect(onBack).toHaveBeenCalled();
  });
});
