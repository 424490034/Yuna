// info 定制功能适配测试 (Task 12) — 验证各定制功能组件与新消息系统兼容
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock 操作项类型
interface MockActionItem {
  key: string;
  label?: string;
  icon?: React.ReactNode;
  danger?: boolean;
}

// info Mock @ant-design/x 的 Bubble 和 Actions 组件
jest.mock('@ant-design/x', () => {
  const React = jest.requireActual('react');
  // info Mock Bubble — 透传 footer 便于断言
  const Bubble = jest.fn(({ content, placement, variant, header, footer }: Record<string, unknown>) => {
    return React.createElement(
      'div',
      { 'data-testid': 'mock-bubble', 'data-placement': placement, 'data-variant': variant },
      header && React.createElement('div', { 'data-testid': 'mock-header' }, header as React.ReactNode),
      React.createElement('div', { 'data-testid': 'mock-content' }, String(content)),
      footer && React.createElement('div', { 'data-testid': 'mock-footer' }, footer as React.ReactNode),
    );
  });
  // info Mock Actions — 渲染可点击按钮
  const Actions = jest.fn(({ items, onClick }: { items: MockActionItem[]; onClick: (info: { key: string }) => void }) => {
    return React.createElement(
      'div',
      { 'data-testid': 'mock-actions' },
      (items || []).map((item: MockActionItem) =>
        React.createElement(
          'button',
          {
            key: item.key,
            'data-testid': `action-${item.key}`,
            onClick: () => onClick({ key: item.key }),
          },
          item.label || item.key,
        ),
      ),
    );
  });
  return { Bubble, Actions };
});

// info Mock BubbleContent — 避免重度依赖
jest.mock('../BubbleContent', () => ({
  BubbleContent: () => React.createElement('div', { 'data-testid': 'mock-bubble-content' }),
}));

// info 导入被测组件
import { XBubbleFooter } from '../XBubble/XBubbleFooter';
import { XBubble } from '../XBubble/XBubble';
import { XBubbleFooterActionProvider } from '../XBubble/XBubbleFooterActionContext';
import { ConversationToolbar } from '../../../ConversationToolbar';
import { AiDisplayToggle } from '../../../AiDisplayToggle';
import { AiFloatingButton } from '../../../AiFloatingButton';
import { AskUserQuestionCard } from '../../../UnifiedAiChatPanel/AskUserQuestionCard';
import type { YuanUIMessage } from '../../../types/message';

// info 构造 mock 消息
const mockUserMessage: YuanUIMessage = {
  id: 'msg-1',
  role: 'user',
  content: '测试内容',
  parts: [{ id: 'part-1', type: 'text' as const, text: '测试内容', timestamp: 0 }],
  metadata: {},
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

// info ResizeObserver polyfill — HorizontalScrollContainer（XBubble / XBubbleFooter 依赖）需要此 API
// info jsdom 环境不提供 ResizeObserver，必须注入空实现避免 ReferenceError
beforeAll(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
  // info HorizontalScrollContainer 还用到 requestAnimationFrame，jsdom 默认无 rAF
  if (typeof window !== 'undefined' && !window.requestAnimationFrame) {
    window.requestAnimationFrame = ((cb: FrameRequestCallback) =>
      setTimeout(() => cb(Date.now()), 0)) as typeof window.requestAnimationFrame;
    window.cancelAnimationFrame = ((handle: number) =>
      clearTimeout(handle)) as typeof window.cancelAnimationFrame;
  }
});

// info 每个测试前清除 mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

// info 12.1 ConversationToolbar 兼容性
describe('12.1 ConversationToolbar 兼容性', () => {
  // info 测试: ConversationToolbar 渲染标题和历史会话按钮
  it('渲染标题和历史会话按钮，不依赖 X* 组件', () => {
    render(
      <ConversationToolbar
        title="测试助手"
        sessions={[]}
        activeSessionId={null}
        onNew={jest.fn()}
        onSelect={jest.fn()}
      />,
    );
    // info 验证标题和历史会话按钮存在
    expect(screen.getByText('测试助手')).toBeInTheDocument();
    expect(screen.getByLabelText('历史会话')).toBeInTheDocument();
  });
});

// info 12.2 extraActions 路由 — 核心修复验证
describe('12.2 extraActions 路由', () => {
  // info 测试: XBubbleFooter 点击自定义 action 时调用 onCustomAction 回调
  it('XBubbleFooter 点击自定义 action 调用 onCustomAction', () => {
    const onCustomAction = jest.fn();
    render(
      <XBubbleFooterActionProvider actions={{ onCustomAction }}>
        <XBubbleFooter
          message={mockUserMessage}
          extraActions={[{ key: 'share', label: '分享' }]}
        />
      </XBubbleFooterActionProvider>,
    );
    // info 点击自定义操作按钮
    fireEvent.click(screen.getByTestId('action-share'));
    // info 验证回调被调用，传入 actionKey 和 message
    expect(onCustomAction).toHaveBeenCalledWith('share', mockUserMessage);
  });

  // info 测试: XBubble 透传 onCustomAction 到 XBubbleFooter
  it('XBubble 透传 onCustomAction 到 footer', () => {
    const onCustomAction = jest.fn();
    render(
      <XBubbleFooterActionProvider actions={{ onCustomAction }}>
        <XBubble
          message={mockUserMessage}
          isStreaming={false}
          extraActions={[{ key: 'bookmark', label: '收藏' }]}
        />
      </XBubbleFooterActionProvider>,
    );
    // info 点击自定义操作按钮
    fireEvent.click(screen.getByTestId('action-bookmark'));
    // info 验证 onCustomAction 通过 XBubble 透传后被调用
    expect(onCustomAction).toHaveBeenCalledWith('bookmark', mockUserMessage);
  });

  // info 测试: 内置操作不触发 onCustomAction
  it('内置操作不触发 onCustomAction', () => {
    const onCustomAction = jest.fn();
    const onCopy = jest.fn();
    render(
      <XBubbleFooterActionProvider actions={{ onCopy, onCustomAction }}>
        <XBubbleFooter
          message={mockUserMessage}
        />
      </XBubbleFooterActionProvider>,
    );
    // info 点击内置复制按钮
    fireEvent.click(screen.getByTestId('action-copy'));
    // info 验证 onCopy 被调用，onCustomAction 不被调用
    expect(onCopy).toHaveBeenCalledWith(mockUserMessage);
    expect(onCustomAction).not.toHaveBeenCalled();
  });
});

// info 12.5 AskUserQuestionCard 兼容性
describe('12.5 AskUserQuestionCard 兼容性', () => {
  // info 测试: AskUserQuestionCard 渲染问题列表和选项
  it('渲染问题列表和选项，不依赖 X* 组件', () => {
    render(
      <AskUserQuestionCard
        toolName="ask_user_question"
        toolArgs={{
          questions: [
            {
              question: '选择语言',
              header: '语言偏好',
              options: [{ label: '中文' }, { label: '英文' }],
            },
          ],
        }}
        approvalId="approval-1"
        onSubmit={jest.fn()}
        onReject={jest.fn()}
      />,
    );
    // info 验证问题文本和选项被渲染
    expect(screen.getByText('选择语言')).toBeInTheDocument();
    expect(screen.getByText('中文')).toBeInTheDocument();
    expect(screen.getByText('英文')).toBeInTheDocument();
  });
});

// info 12.6 AiFloatingButton / AiDisplayToggle 不受影响
describe('12.6 AiFloatingButton / AiDisplayToggle 独立性', () => {
  // info 测试: AiFloatingButton 正常渲染
  it('AiFloatingButton 渲染不崩溃', () => {
    render(<AiFloatingButton active={false} onClick={jest.fn()} />);
    // info 验证按钮存在
    expect(screen.getByRole('button', { name: 'AI 助手' })).toBeInTheDocument();
  });

  // info 测试: AiDisplayToggle 正常渲染
  it('AiDisplayToggle 渲染不崩溃', () => {
    render(
      <AiDisplayToggle
        showThinking={false}
        showTools={false}
        onToggleThinking={jest.fn()}
        onToggleTools={jest.fn()}
      />,
    );
    // info 验证两个 toggle 按钮存在
    expect(screen.getByLabelText('显示思考过程')).toBeInTheDocument();
    expect(screen.getByLabelText('显示工具调用')).toBeInTheDocument();
  });
});
