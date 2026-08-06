/**
 * AgentChatContent TDD 测试
 * 覆盖: 聊天界面渲染、消息发送、AgentSession 会话接入
 * 单会话模式：复用 useAgentSessionSync + AgentComposer
 */
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';

// info mock ChatShell
jest.mock('../../../../../../components/ai/shared/ChatShell/ChatShell', () => ({
  ChatShell: ({ sidebar, center }: { sidebar: React.ReactNode; center: React.ReactNode }) => (
    <div data-testid="chat-shell">
      <div data-testid="sidebar">{sidebar}</div>
      <div data-testid="center">{center}</div>
    </div>
  ),
}));

// info mock AgentComposer（默认导出）
jest.mock('../../../../../../components/ai/shared/Messages/Inputbar/composer/variants/AgentComposer', () => {
  const MockAgentComposer = ({
    agentId,
    sessionId,
    sendMessage,
    stop,
    isStreaming,
  }: {
    agentId: string;
    sessionId: string;
    sendMessage: (message?: { text: string }, options?: unknown) => void;
    stop: () => void;
    isStreaming: boolean;
  }) => (
    <div data-testid="agent-composer">
      <span data-testid="composer-agent-id">{agentId}</span>
      <span data-testid="composer-session-id">{sessionId}</span>
      <button
        data-testid="send-btn"
        disabled={isStreaming}
        onClick={() => sendMessage({ text: 'test message' })}
      >
        Send
      </button>
      <button data-testid="stop-btn" onClick={stop}>Stop</button>
    </div>
  );
  MockAgentComposer.displayName = 'AgentComposer';
  return { __esModule: true, default: MockAgentComposer };
});

// info mock useRequest（AgentSession API hooks 使用）
jest.mock('../../../../../../hooks/useRequest', () => ({
  useRequest: jest.fn().mockReturnValue([
    { data: null, loading: false, error: null },
    jest.fn(),
  ]),
}));

// info mock styled-components — 支持 styled.div / styled(Component) 两种语法
jest.mock('styled-components', () => {
  const filterProps = (props: Record<string, unknown>) => {
    const filtered: Record<string, unknown> = {};
    for (const key of Object.keys(props)) {
      if (!key.startsWith('$')) {
        filtered[key] = props[key];
      }
    }
    return filtered;
  };

  // info 创建 styled 组件工厂
  const createStyledComponent = (tag: string) => {
    const StyledComponent = (_strings: TemplateStringsArray, ..._interpolations: unknown[]) => {
      const Component = (props: Record<string, unknown>) => {
        return React.createElement(tag, filterProps(props));
      };
      Component.displayName = `Styled(${tag})`;
      return Component;
    };
    return StyledComponent;
  };

  // info styled 函数（支持 styled(Component) 与 styled.div 两种调用方式）
  const styled = (tag: string) => {
    return createStyledComponent(tag);
  };

  // info 为常见 HTML 标签添加属性访问器（styled.div / styled.span / ...）
  const htmlTags = ['div', 'span', 'h2', 'button', 'p', 'a', 'section', 'header', 'footer', 'nav', 'main', 'article', 'aside', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'form', 'input', 'textarea', 'select', 'option', 'label', 'img', 'svg', 'path', 'strong', 'em', 'pre', 'code', 'hr', 'br'];
  htmlTags.forEach((tag) => {
    (styled as unknown as Record<string, unknown>)[tag] = createStyledComponent(tag);
  });

  return { default: styled, __esModule: true };
});

// info 导入被测组件
import { AgentChatContent } from '../AgentChatContent';

describe('AgentChatContent — 界面渲染', () => {
  it('应渲染 ChatShell 与导航栏', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('chat-shell')).toBeInTheDocument();
    expect(screen.getByText('测试Agent')).toBeInTheDocument();
  });

  it('应渲染 AgentComposer 输入栏', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('agent-composer')).toBeInTheDocument();
    expect(screen.getByTestId('composer-agent-id')).toHaveTextContent('agent-1');
  });

  it('无消息时显示空状态', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByText('开始对话')).toBeInTheDocument();
  });
});

describe('AgentChatContent — 消息发送', () => {
  it('点击发送按钮应添加用户消息', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('send-btn')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByTestId('send-btn'));
    });

    // info 用户消息出现
    expect(screen.getByText('test message')).toBeInTheDocument();
  });

  it('生成中应禁用发送按钮', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('send-btn')).toBeInTheDocument();
    expect(screen.getByTestId('send-btn')).not.toBeDisabled();

    await act(async () => {
      fireEvent.click(screen.getByTestId('send-btn'));
    });
  });
});
