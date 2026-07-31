/**
 * AgentChatContent TDD 测试
 * 覆盖: 聊天界面渲染、消息发送、会话切换、空状态、加载状态、会话API集成
 * 基准参照: cherry-studio AgentChat.tsx
 */
import React from 'react';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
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

// info mock Inputbar
jest.mock('../../../../../../components/ai/shared/Messages/Inputbar/Inputbar', () => ({
  Inputbar: ({ onSubmit, isGenerating, disabled }: {
    onSubmit: (payload: { text: string }) => void;
    isGenerating: boolean;
    disabled: boolean;
  }) => (
    <div data-testid="inputbar">
      <button
        data-testid="send-btn"
        disabled={disabled || isGenerating}
        onClick={() => onSubmit({ text: 'test message' })}
      >
        Send
      </button>
    </div>
  ),
}));

// info mock useRequest
jest.mock('../../../../../../hooks/useRequest', () => ({
  useRequest: jest.fn().mockReturnValue([
    { data: null, loading: false, error: null },
    jest.fn(),
  ]),
}));

// info mock session API hooks — 在 mock factory 内部创建，避免 hoisting 问题
let mockFetchSessions: jest.Mock;
let mockCreateSession: jest.Mock;
let mockGetSession: jest.Mock;
let mockClearSession: jest.Mock;

jest.mock('../../../../../../apis/ai/sessions', () => {
  mockFetchSessions = jest.fn();
  mockCreateSession = jest.fn();
  mockGetSession = jest.fn();
  mockClearSession = jest.fn();

  return {
    useAISessions: () => [{ data: null, loading: false, error: null }, mockFetchSessions],
    useAICreateSession: () => ({ createSession: mockCreateSession }),
    useAISession: () => ({ getSession: mockGetSession }),
    useAIClearSession: () => ({ clearSession: mockClearSession }),
  };
});

// info mock styled-components — 支持 styled.div / styled(Component) 两种语法
jest.mock('styled-components', () => {
  // info 过滤 transient props（以 $ 开头的 props 不传递到 DOM）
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

  // info styled 函数（支持 styled(Component) 和 styled.div 两种调用方式）
  const styled = (tag: string) => {
    return createStyledComponent(tag);
  };

  // info 为常用 HTML 标签添加属性访问器（styled.div / styled.span / ...）
  const htmlTags = ['div', 'span', 'h2', 'button', 'p', 'a', 'section', 'header', 'footer', 'nav', 'main', 'article', 'aside', 'ul', 'ol', 'li', 'table', 'tr', 'td', 'th', 'thead', 'tbody', 'form', 'input', 'textarea', 'select', 'option', 'label', 'img', 'svg', 'path', 'strong', 'em', 'pre', 'code', 'hr', 'br'];
  htmlTags.forEach((tag) => {
    (styled as unknown as Record<string, unknown>)[tag] = createStyledComponent(tag);
  });

  return { default: styled, __esModule: true };
});

// info 动态导入待测试组件
let AgentChatContent: React.FC<{
  agentId: string;
  agentName: string;
  onBack?: () => void;
}>;

beforeAll(async () => {
  const mod = await import('../AgentChatContent');
  AgentChatContent = mod.AgentChatContent;
});

// info 重置 mock 状态
beforeEach(() => {
  jest.clearAllMocks();
  mockFetchSessions.mockResolvedValue({
    data: { data: { sessions: [] } },
  });
  mockCreateSession.mockResolvedValue({
    data: { data: { session: { id: 'session-api-1', title: '新对话' } } },
  });
  mockGetSession.mockResolvedValue({
    data: { data: { messages: [] } },
  });
  mockClearSession.mockResolvedValue({
    data: { data: { success: true } },
  });
});

// ============================================================================
// info 测试用例: 基础渲染
// ============================================================================
describe('AgentChatContent — 基础渲染', () => {
  // info 测试用例 1: 应渲染 ChatShell 布局
  it('应渲染 ChatShell 三栏布局', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('chat-shell')).toBeInTheDocument();
    });
  });

  // info 测试用例 2: 应显示 Agent 名称
  it('应显示 Agent 名称在导航栏', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByText('Test Agent')).toBeInTheDocument();
    });
  });

  // info 测试用例 3: 应渲染输入栏
  it('应渲染输入栏', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('inputbar')).toBeInTheDocument();
    });
  });

  // info 测试用例 4: 无会话时显示空状态
  it('无会话时应显示空状态提示', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByText(/开始对话/i)).toBeInTheDocument();
    });
  });
});

// ============================================================================
// info 测试用例: 消息发送
// ============================================================================
describe('AgentChatContent — 消息发送', () => {
  // info 测试用例 5: 点击发送按钮应触发消息发送
  it('点击发送按钮应触发消息发送', async () => {
    jest.useFakeTimers();
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('send-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('send-btn'));
    // info 消息发送后应显示用户消息
    await waitFor(() => {
      const matches = screen.getAllByText('test message');
      expect(matches.length).toBeGreaterThanOrEqual(1);
    });
    jest.useRealTimers();
  });

  // info 测试用例 6: 生成中应禁用发送按钮
  it('生成中应禁用发送按钮', async () => {
    jest.useFakeTimers();
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('send-btn')).toBeInTheDocument();
    });

    // info 初始状态按钮可用
    expect(screen.getByTestId('send-btn')).not.toBeDisabled();

    // info 点击发送后进入生成状态
    fireEvent.click(screen.getByTestId('send-btn'));
    await waitFor(() => {
      expect(screen.getByTestId('send-btn')).toBeDisabled();
    });

    // info 生成完毕后按钮恢复可用
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    await waitFor(() => {
      expect(screen.getByTestId('send-btn')).not.toBeDisabled();
    });
    jest.useRealTimers();
  });
});

// ============================================================================
// info 测试用例: 会话管理
// ============================================================================
describe('AgentChatContent — 会话管理', () => {
  // info 测试用例 7: 应显示新建会话按钮
  it('应显示新建会话按钮', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('new-session-btn')).toBeInTheDocument();
    });
  });

  // info 测试用例 8: 点击新建会话应创建新会话
  it('点击新建会话按钮应创建新会话', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('new-session-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('new-session-btn'));
    await waitFor(() => {
      expect(screen.getByText(/开始对话/i)).toBeInTheDocument();
    });
  });

  // info 测试用例 9: 挂载后应调用 fetchSessions 加载会话列表
  it('挂载后应调用 fetchSessions 加载会话列表', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(mockFetchSessions).toHaveBeenCalled();
    });
  });
});

// ============================================================================
// info 测试用例: 返回按钮
// ============================================================================
describe('AgentChatContent — 返回按钮', () => {
  // info 测试用例 10: 传入 onBack 时应显示返回按钮
  it('传入 onBack 时应显示返回按钮', async () => {
    const onBack = jest.fn();
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" onBack={onBack} />);
    await waitFor(() => {
      expect(screen.getByTestId('back-btn')).toBeInTheDocument();
    });
  });

  // info 测试用例 11: 点击返回按钮应调用 onBack
  it('点击返回按钮应调用 onBack', async () => {
    const onBack = jest.fn();
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" onBack={onBack} />);
    await waitFor(() => {
      expect(screen.getByTestId('back-btn')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByTestId('back-btn'));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  // info 测试用例 12: 不传 onBack 时不显示返回按钮
  it('不传 onBack 时不显示返回按钮', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.queryByTestId('back-btn')).not.toBeInTheDocument();
    });
  });
});

// ============================================================================
// info 测试用例: 会话 API 集成
// ============================================================================
describe('AgentChatContent — 会话 API 集成', () => {
  // info 测试用例 13: 组件应正确集成会话 API hooks
  // info 验证: 挂载后 fetchSessions 被调用，说明 API hooks 正确集成
  it('组件应正确集成会话 API hooks', async () => {
    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByTestId('new-session-btn')).toBeInTheDocument();
    });

    // info 验证 API hooks 已正确集成: fetchSessions 在挂载时被调用
    expect(mockFetchSessions).toHaveBeenCalled();
  });

  // info 测试用例 14: 加载已有会话列表
  it('应显示从 API 加载的会话列表', async () => {
    mockFetchSessions.mockResolvedValueOnce({
      data: {
        data: {
          sessions: [
            { id: 's1', title: '测试会话1', lastActiveAt: 1000, messageCount: 5 },
            { id: 's2', title: '测试会话2', lastActiveAt: 2000, messageCount: 3 },
          ],
        },
      },
    });

    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      expect(screen.getByText('测试会话1')).toBeInTheDocument();
    });
    expect(screen.getByText('测试会话2')).toBeInTheDocument();
  });

  // info 测试用例 15: API 失败时降级为本地模式
  it('API 失败时降级为本地模式（不崩溃）', async () => {
    mockFetchSessions.mockRejectedValueOnce(new Error('API Error'));

    render(<AgentChatContent agentId="agent-1" agentName="Test Agent" />);
    await waitFor(() => {
      // info 错误时仍应显示空状态
      expect(screen.getByText(/开始对话/i)).toBeInTheDocument();
    });
  });
});