/**
 * AgentChatContent TDD 测试
 * 覆盖: 聊天界面渲染、会话初始化、V2ChatContentChat 独立模式接入
 * 单会话模式：resolve 获取 sessionId + V2ChatContentChat 渲染消息区与输入栏
 */
import React from 'react';
import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

// info mock 会话解析 fetch（resolve 成功返回确定性 sessionId）
const mockResolveFetch = jest
  .fn()
  .mockResolvedValue({ data: { data: { sessionId: 'session-1' } } });

// info mock ChatShell
jest.mock('../../../../../../components/ai/shared/ChatShell/ChatShell', () => ({
  ChatShell: ({ sidebar, center }: { sidebar: React.ReactNode; center: React.ReactNode }) => (
    <div data-testid="chat-shell">
      <div data-testid="sidebar">{sidebar}</div>
      <div data-testid="center">{center}</div>
    </div>
  ),
}));

// info mock V2ChatContentChat（捕获 chatId / sendExtraBody props）
jest.mock(
  '../../../../../../components/ai/shared/V2ChatContent/V2ChatContentChat',
  () => {
    const MockV2ChatContentChat = (props: {
      chatId?: string;
      sendExtraBody?: Record<string, unknown>;
    }) => (
      <div data-testid="v2-chat-content-chat">
        <span data-testid="chat-chat-id">{props.chatId}</span>
        <span data-testid="chat-agent-id">
          {String(
            (
              props.sendExtraBody?.agentSessionParams as
                | { agentId?: string }
                | undefined
            )?.agentId ?? '',
          )}
        </span>
        <span data-testid="chat-agent-type">
          {String(
            (
              props.sendExtraBody?.agentSessionParams as
                | { agentType?: string }
                | undefined
            )?.agentType ?? '',
          )}
        </span>
      </div>
    );
    MockV2ChatContentChat.displayName = 'V2ChatContentChat';
    return { V2ChatContentChat: MockV2ChatContentChat };
  },
);

// info mock AiSharedThemeProvider（透传 children）
jest.mock(
  '../../../../../../components/ai/shared/providers/AiSharedThemeProvider',
  () => ({
    AiSharedThemeProvider: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
  }),
);

// info mock XProviderWrapper（透传 children）
jest.mock(
  '../../../../../../components/ai/shared/providers/XProviderWrapper',
  () => ({
    XProviderWrapper: ({ children }: { children: React.ReactNode }) => (
      <div>{children}</div>
    ),
  }),
);

// info mock useRequest（AgentSession API hooks 使用，resolve/prewarm 均返回 sessionId）
jest.mock('../../../../../../hooks/useRequest', () => ({
  useRequest: () => [
    { data: null, loading: false, error: null },
    mockResolveFetch,
  ],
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
  beforeEach(() => {
    mockResolveFetch.mockClear();
    mockResolveFetch.mockResolvedValue({
      data: { data: { sessionId: 'session-1' } },
    });
  });

  it('应渲染 ChatShell 与导航栏', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    expect(screen.getByTestId('chat-shell')).toBeInTheDocument();
    expect(screen.getByText('测试Agent')).toBeInTheDocument();
  });

  it('会话就绪后渲染 V2ChatContentChat 并传入 chatId=sessionId', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('v2-chat-content-chat')).toBeInTheDocument();
    });
    expect(screen.getByTestId('chat-chat-id')).toHaveTextContent('session-1');
  });

  it('sendExtraBody 透传 agentSessionParams（agentId/agentType 默认 claudeCode）', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('v2-chat-content-chat')).toBeInTheDocument();
    });
    expect(screen.getByTestId('chat-agent-id')).toHaveTextContent('agent-1');
    expect(screen.getByTestId('chat-agent-type')).toHaveTextContent('claudeCode');
  });

  it('会话初始化失败时展示错误态与重试入口', async () => {
    mockResolveFetch.mockRejectedValueOnce(new Error('resolve failed'));
    render(<AgentChatContent agentId="agent-1" agentName="测试Agent" />);
    await waitFor(() => {
      expect(screen.getByText('会话初始化失败，请重试')).toBeInTheDocument();
    });

    // info 点击重试后会话恢复
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '重 试' }));
    });
    await waitFor(() => {
      expect(screen.getByTestId('v2-chat-content-chat')).toBeInTheDocument();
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
    fireEvent.click(screen.getByTestId('back-btn'));
    expect(onBack).toHaveBeenCalled();
  });
});
