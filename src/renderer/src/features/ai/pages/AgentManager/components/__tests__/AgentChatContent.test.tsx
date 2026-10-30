// info AgentChatContent 测试：yuna 面板装配、线程绑定态、加载/错误态、Agent 切换
import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

// info mock yuna 面板入口（完整闭包含 import.meta.env，ts-jest 无法加载）
jest.mock('../../../../../../../packages/ide/src/features/yuna/panelEntry', () =>
  jest
    .requireActual<{ createPanelEntryMock: () => Record<string, unknown> }>(
      './helpers/agentChatPanelMock',
    )
    .createPanelEntryMock(),
);

// info mock 页内 yuna 会话 hook，聚焦面板装配与状态渲染
jest.mock('../../hooks/useAgentYunaChat', () => ({ useAgentYunaChat: jest.fn() }));

import { useAgentYunaChat } from '../../hooks/useAgentYunaChat';
import type { YunaPanelChatSource, YunaPanelNativeRuntime } from '../../../../yunaPanel/types';
import { AgentChatContent } from '../AgentChatContent';

// info 会话 hook 返回类型
type AgentYunaChatResult = ReturnType<typeof useAgentYunaChat>;
// info 被测 hook mock
const mockedChat = jest.mocked(useAgentYunaChat);

// info 构造空数据源
function createSource(): YunaPanelChatSource {
  return {
    messages: [],
    isStreaming: false,
    sendMessage: jest.fn(),
    stopGeneration: jest.fn(),
    activeSessionId: 't1',
  };
}

// info 构造原生运行态
function createNative(messages: YunaPanelNativeRuntime['persistedMessages']): YunaPanelNativeRuntime {
  return {
    persistedMessages: messages,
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
    composerMode: 'agent',
  };
}

// info 构造 hook 返回值
function createChatResult(overrides: Partial<AgentYunaChatResult> = {}): AgentYunaChatResult {
  return {
    source: createSource(),
    native: createNative([]),
    phase: 'ready',
    retry: jest.fn(),
    ...overrides,
  };
}

describe('AgentChatContent — yuna 面板装配', () => {
  beforeEach(() => {
    mockedChat.mockReset();
    mockedChat.mockReturnValue(createChatResult());
  });

  it('渲染 yuna 面板而非旧聊天组件，并展示 Agent 信息与绑定线程', async () => {
    mockedChat.mockReturnValue(
      createChatResult({
        native: createNative([{ role: 'user', content: '历史问题' }]),
      }),
    );

    const { container } = render(
      <AgentChatContent agentId="agent-1" agentName="测试Agent" />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument();
    });
    expect(container.querySelector('.yuna-scope')).not.toBeNull();
    expect(screen.getByText('测试Agent')).toBeInTheDocument();
    expect(screen.queryByTestId('v2-chat-content-chat')).toBeNull();
    expect(screen.getByTestId('agent-chat-panel')).toHaveAttribute('data-thread', 't1');
    expect(screen.getByTestId('slot-messages')).toHaveTextContent('历史问题');
    expect(mockedChat).toHaveBeenCalledWith(
      expect.objectContaining({ agentId: 'agent-1', agentType: 'claudeCode' }),
    );
  });

  it('线程绑定过程中展示加载态', () => {
    mockedChat.mockReturnValue(createChatResult({ phase: 'loading' }));

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);

    expect(screen.getByTestId('agent-session-loading')).toBeInTheDocument();
  });

  it('线程绑定失败时展示错误态并可重试', () => {
    const retry = jest.fn();
    mockedChat.mockReturnValue(createChatResult({ phase: 'error', retry }));

    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByText('会话初始化失败，请重试')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('session-retry'));
    expect(retry).toHaveBeenCalled();
  });

  it('切换 Agent 时以新 agentId 重新装配会话', async () => {
    const { rerender } = render(
      <AgentChatContent agentId="agent-1" agentName="Agent1" />,
    );
    await waitFor(() => expect(screen.getByTestId('agent-chat-panel')).toBeInTheDocument());

    rerender(<AgentChatContent agentId="agent-2" agentName="Agent2" />);

    await waitFor(() => {
      const lastCall = mockedChat.mock.calls.at(-1)?.[0];
      expect(lastCall?.agentId).toBe('agent-2');
    });
    expect(screen.getByText('Agent2')).toBeInTheDocument();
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
