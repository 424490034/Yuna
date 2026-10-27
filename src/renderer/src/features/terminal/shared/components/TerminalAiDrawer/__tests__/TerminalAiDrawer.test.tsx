import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TerminalAiDrawer } from '..';

// 面板桩：抽屉测试只验证壳参数与数据源透传
jest.mock('../adapters/TerminalPanel', () => {
  // 取真实 React 构造面板节点
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    TerminalPanel: (props: {
      visible: boolean;
      mode?: string;
      terminalTitle?: string;
      chat?: {
        pendingApprovals?: ReadonlyArray<unknown>;
        errorMessage?: string | null;
        sendMessage?: (text: string, modelId?: string) => void | Promise<void>;
      };
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'terminal-panel',
          'data-visible': String(props.visible),
          'data-mode': props.mode ?? '',
          'data-title': props.terminalTitle ?? '',
          'data-approvals': String(props.chat?.pendingApprovals?.length ?? 0),
          'data-error': props.chat?.errorMessage ?? '',
        },
        ReactActual.createElement(
          'button',
          {
            type: 'button',
            onClick: () => {
              void props.chat?.sendMessage?.('带模型发送', 'model-t');
            },
          },
          'send-model',
        ),
      ),
  };
});

// 抽屉壳桩：暴露透传 props，验证壳参数未被改写
jest.mock('../../../../../../components/ai/shared/ResizableAiDrawer', () => {
  // 取真实 React 构造壳节点
  const ReactActual = jest.requireActual<typeof import('react')>('react');
  return {
    ResizableAiDrawer: (props: {
      storageKey: string;
      visible: boolean;
      featureLabel: string;
      children?: import('react').ReactNode;
    }) =>
      ReactActual.createElement(
        'div',
        {
          'data-testid': 'drawer-shell',
          'data-storage-key': props.storageKey,
          'data-visible': String(props.visible),
          'data-feature-label': props.featureLabel,
        },
        props.children,
      ),
  };
});

// 抽屉测试用最小对话状态
const CHAT = {
  messages: [],
  isStreaming: false,
  sendMessage: () => undefined,
  stopGeneration: () => undefined,
};

// 抽屉测试用最小会话管理
const SESSIONS = {
  activeSessionId: 'session-1',
  createNew: async () => undefined,
  list: [],
  loading: false,
  select: async () => undefined,
};

describe('TerminalAiDrawer', () => {
  it('继续使用既有宽度 key，并向面板透传可见性与模式', () => {
    render(
      <TerminalAiDrawer
        visible
        chat={
          CHAT as unknown as import('../../../../../../components/ai/shared/hooks/useAiChat').UseAiChatResult
        }
        conversationSessions={
          SESSIONS as unknown as import('../hooks/useTerminalConversationSessions').TerminalConversationSessions
        }
        mode="resident"
        terminalTitle="命令提示符"
        onClose={() => undefined}
      />,
    );

    const shell = screen.getByTestId('drawer-shell');
    expect(shell).toHaveAttribute('data-storage-key', 'terminal-ai-drawer-width');
    expect(shell).toHaveAttribute('data-visible', 'true');
    expect(shell).toHaveAttribute('data-feature-label', 'TerminalAiDrawer');

    const panel = screen.getByTestId('terminal-panel');
    expect(panel).toHaveAttribute('data-visible', 'true');
    expect(panel).toHaveAttribute('data-mode', 'resident');
    expect(panel).toHaveAttribute('data-title', '命令提示符');
  });

  it('无自定义发送时回退分支仍透传模型 id', () => {
    const sendMessage = jest.fn();
    render(
      <TerminalAiDrawer
        visible
        chat={
          { ...CHAT, sendMessage } as unknown as import('../../../../../../components/ai/shared/hooks/useAiChat').UseAiChatResult
        }
        conversationSessions={
          SESSIONS as unknown as import('../hooks/useTerminalConversationSessions').TerminalConversationSessions
        }
      />,
    );

    fireEvent.click(screen.getByText('send-model'));

    expect(sendMessage).toHaveBeenCalledWith('带模型发送', 'model-t');
  });

  it('待审批工具与错误态透传到面板数据源', () => {
    const chat = {
      ...CHAT,
      pendingApprovals: [{ approvalId: 'a1', toolName: 'Bash' }],
      chatError: '服务不可用',
    };

    render(
      <TerminalAiDrawer
        visible
        chat={
          chat as unknown as import('../../../../../../components/ai/shared/hooks/useAiChat').UseAiChatResult
        }
        conversationSessions={
          SESSIONS as unknown as import('../hooks/useTerminalConversationSessions').TerminalConversationSessions
        }
      />,
    );

    const panel = screen.getByTestId('terminal-panel');
    expect(panel).toHaveAttribute('data-approvals', '1');
    expect(panel).toHaveAttribute('data-error', '服务不可用');
  });
});
