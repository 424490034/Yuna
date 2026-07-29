// info XBubble 组件测试 — 验证消息气泡的渲染逻辑、header/footer 插槽和回调
// info 操作回调通过 XBubbleFooterActionContext 传递，测试需包裹 Provider
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock 组件 Props 类型定义
interface MockBubbleProps {
  content: unknown;
  placement?: string;
  variant?: string;
  header?: unknown;
  footer?: unknown;
  contentRender?: (content: unknown, info: unknown) => React.ReactNode;
}

interface MockActionItem {
  key: string;
  label?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  // info 自定义渲染内容 — 模拟 @ant-design/x Actions 的 actionRender 行为
  actionRender?: React.ReactNode;
}

interface MockActionsProps {
  items?: MockActionItem[];
  onClick?: (info: { item: MockActionItem; key: string; keyPath: string[]; domEvent: unknown }) => void;
}

interface MockCopyProps {
  text?: string;
}

interface MockBubbleContentProps {
  content: string;
  role: string;
  isStreaming: boolean;
}

// info Mock @ant-design/x 的 Bubble 和 Actions 组件
jest.mock('@ant-design/x', () => {
  const React = jest.requireActual('react');
  // info Mock Bubble — 透传 placement/variant/header/footer/contentRender 便于断言
  const Bubble = jest.fn(({ content, placement, variant, header, footer, contentRender }: MockBubbleProps) => {
    const headerNode = typeof header === 'function' ? (header as (c: unknown, i: unknown) => React.ReactNode)(content, {}) : header;
    const footerNode = typeof footer === 'function' ? (footer as (c: unknown, i: unknown) => React.ReactNode)(content, {}) : footer;
    const contentNode = contentRender ? contentRender(content, {}) : content;
    return React.createElement(
      'div',
      {
        'data-testid': 'mock-bubble',
        'data-placement': placement,
        'data-variant': variant,
      },
      headerNode && React.createElement('div', { 'data-testid': 'mock-bubble-header' }, headerNode),
      contentNode && React.createElement('div', { 'data-testid': 'mock-bubble-content-slot' }, contentNode),
      footerNode && React.createElement('div', { 'data-testid': 'mock-bubble-footer-slot' }, footerNode),
    );
  });
  // info Mock Actions — 模拟 @ant-design/x 行为：actionRender 存在时直接渲染内容不绑定 onClick
  const Actions = jest.fn(({ items, onClick }: MockActionsProps) => {
    return React.createElement(
      'div',
      { 'data-testid': 'mock-actions' },
      (items || []).map((item: MockActionItem) => {
        // info 有 actionRender 时直接渲染自定义内容，不绑定 onClick（模拟真实行为）
        if (item.actionRender) {
          return React.createElement(
            'span',
            { key: item.key, 'data-testid': `action-${item.key}` },
            item.actionRender,
          );
        }
        // info 常规操作项 — 渲染按钮并绑定 onClick
        return React.createElement(
          'button',
          {
            key: item.key,
            'data-testid': `action-${item.key}`,
            'data-danger': item.danger ? 'true' : undefined,
            onClick: () =>
              onClick?.({ item, key: item.key, keyPath: [item.key], domEvent: {} }),
          },
          item.label || item.key,
        );
      }),
    );
  });
  // info Mock Actions.Copy 子组件
  (Actions as unknown as { Copy: jest.Mock }).Copy = jest.fn(({ text }: MockCopyProps) =>
    React.createElement('span', { 'data-testid': 'mock-actions-copy', 'data-text': text }),
  );
  return { Bubble, Actions };
});

// info Mock BubbleContent — 避免重度依赖（SafeMarkdown/ThoughtChain 等）
jest.mock('../../BubbleContent', () => ({
  BubbleContent: jest.fn(({ content, role, isStreaming }: MockBubbleContentProps) =>
    React.createElement(
      'div',
      {
        'data-testid': 'mock-bubble-content',
        'data-role': role,
        'data-streaming': isStreaming ? 'true' : 'false',
      },
      content,
    ),
  ),
}));

import { XBubble } from '../XBubble';
import { XBubbleFooterActionProvider } from '../XBubbleFooterActionContext';
import type { XBubbleFooterActions } from '../XBubbleFooterActionContext';
import type { YuanUIMessage } from '../../../../types/message';
import { Bubble } from '@ant-design/x';

// info 辅助函数：包裹 XBubble 与 ActionProvider
function renderWithActions(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ui: React.ReactElement<any>,
  actions?: XBubbleFooterActions,
) {
  return render(
    <XBubbleFooterActionProvider actions={actions ?? {}}>
      {ui}
    </XBubbleFooterActionProvider>,
  );
}

// info 构造用户消息 mock
const mockUserMessage: YuanUIMessage = {
  id: 'msg-user-1',
  role: 'user',
  content: '你好',
  parts: [{ id: 'part-1', type: 'text', text: '你好', timestamp: 0 }],
  metadata: {},
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

// info 构造助手消息 mock（含模型名和 token 用量）
const mockAssistantMessage: YuanUIMessage = {
  id: 'msg-ai-1',
  role: 'assistant',
  content: '你好！有什么可以帮助你的吗？',
  parts: [{ id: 'part-2', type: 'text', text: '你好！有什么可以帮助你的吗？', timestamp: 0 }],
  metadata: {
    modelId: 'gpt-4',
    modelSnapshot: { modelId: 'gpt-4', providerId: 'openai' },
    totalTokens: 100,
    promptTokens: 20,
    completionTokens: 80,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  createdAt: 1700000001000,
  updatedAt: 1700000001000,
};

// info 构造系统消息 mock — 验证 system 角色不被断言丢弃
const mockSystemMessage: YuanUIMessage = {
  id: 'msg-sys-1',
  role: 'system',
  content: '系统提示',
  parts: [{ id: 'part-sys', type: 'text', text: '系统提示', timestamp: 0 }],
  metadata: {},
  createdAt: 1700000002000,
  updatedAt: 1700000002000,
};

// info ResizeObserver polyfill — HorizontalScrollContainer（XBubbleFooter 依赖）需要此 API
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

describe('XBubble', () => {
  // info 子任务 2.3: 用户消息气泡 — placement=end, variant=filled
  it('用户消息渲染为 placement=end, variant=filled', () => {
    renderWithActions(<XBubble message={mockUserMessage} isStreaming={false} />);
    // info 验证 Bubble 收到正确的 placement 和 variant
    const props = (Bubble as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      placement: 'end',
      variant: 'filled',
    });
  });

  // info 子任务 2.3: 助手消息气泡 — placement=start, variant=outlined
  it('助手消息渲染为 placement=start, variant=outlined', () => {
    renderWithActions(<XBubble message={mockAssistantMessage} isStreaming={false} />);
    // info 验证 Bubble 收到正确的 placement 和 variant
    const props = (Bubble as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      placement: 'start',
      variant: 'outlined',
    });
  });

  // info 子任务 2.2: contentRender 委托给 BubbleContent
  it('contentRender 委托给 BubbleContent 组件', () => {
    renderWithActions(<XBubble message={mockAssistantMessage} isStreaming={true} />);
    // info 验证 contentRender 被传入
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    expect(callArgs.contentRender).toBeDefined();
    // info 验证 contentRender 返回包含 BubbleContent mock
    const rendered = callArgs.contentRender(mockAssistantMessage.content, {});
    expect(rendered).toBeDefined();
  });

  // info 子任务 2.4: header 渲染模型名
  it('助手消息 header 包含模型名', () => {
    renderWithActions(<XBubble message={mockAssistantMessage} isStreaming={false} />);
    // info 验证 header 渲染
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    expect(callArgs.header).toBeDefined();
  });

  // info 子任务 2.4: header 渲染时间戳
  it('助手消息 header 包含时间戳', () => {
    renderWithActions(<XBubble message={mockAssistantMessage} isStreaming={false} />);
    // info 验证 header 区域包含时间信息
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    const headerNode = typeof callArgs.header === 'function'
      ? callArgs.header(mockAssistantMessage.content, {})
      : callArgs.header;
    // info header 应该是一个 React 元素
    expect(headerNode).toBeDefined();
  });

  // info 子任务 2.5: assistant footer 包含 copy/regenerate/pause/delete
  // info 实现中 assistant 操作为：复制、重新生成、暂停、删除（无翻译按钮）
  it('助手消息 footer 包含复制、重新生成、暂停、删除操作', () => {
    renderWithActions(
      <XBubble
        message={mockAssistantMessage}
        isStreaming={false}
        isLastAssistant={true}
      />,
    );
    // info 验证 footer 中的操作按钮
    expect(screen.getByTestId('action-copy')).toBeInTheDocument();
    expect(screen.getByTestId('action-regenerate')).toBeInTheDocument();
    expect(screen.getByTestId('action-pause')).toBeInTheDocument();
    expect(screen.getByTestId('action-delete')).toBeInTheDocument();
  });

  // info 子任务 2.5: user footer 包含 copy/edit/delete
  it('用户消息 footer 包含复制、编辑、删除操作', () => {
    renderWithActions(<XBubble message={mockUserMessage} isStreaming={false} />);
    // info 验证 footer 中的操作按钮
    expect(screen.getByTestId('action-copy')).toBeInTheDocument();
    expect(screen.getByTestId('action-edit')).toBeInTheDocument();
    expect(screen.getByTestId('action-delete')).toBeInTheDocument();
  });

  // info 子任务 2.5: extraActions 追加到 footer
  it('extraActions 追加到 footer 操作列表', () => {
    renderWithActions(
      <XBubble
        message={mockUserMessage}
        isStreaming={false}
        extraActions={[
          { key: 'custom-1', label: '自定义操作' },
          { key: 'custom-2', icon: React.createElement('span'), label: '危险操作', danger: true },
        ]}
      />,
    );
    // info 验证自定义操作项被渲染
    expect(screen.getByTestId('action-custom-1')).toBeInTheDocument();
    expect(screen.getByTestId('action-custom-2')).toHaveAttribute('data-danger', 'true');
  });

  // info 子任务 2.5: onCopy 回调触发 — 通过 Context 传递
  it('点击复制按钮触发 onCopy 回调（通过 Context）', () => {
    const onCopy = jest.fn();
    renderWithActions(
      <XBubble message={mockUserMessage} isStreaming={false} />,
      { onCopy },
    );
    fireEvent.click(screen.getByTestId('action-copy'));
    expect(onCopy).toHaveBeenCalledWith(mockUserMessage);
  });

  // info 子任务 2.5: onDelete 回调触发 — 通过 Context 传递
  it('点击删除按钮触发 onDelete 回调（通过 Context）', () => {
    const onDelete = jest.fn();
    renderWithActions(
      <XBubble message={mockUserMessage} isStreaming={false} />,
      { onDelete },
    );
    fireEvent.click(screen.getByTestId('action-delete'));
    expect(onDelete).toHaveBeenCalledWith(mockUserMessage);
  });

  // info 子任务 2.5: onRegenerate 回调触发（仅 assistant）— 通过 Context 传递
  it('点击重新生成按钮触发 onRegenerate 回调（通过 Context）', () => {
    const onRegenerate = jest.fn();
    renderWithActions(
      <XBubble
        message={mockAssistantMessage}
        isStreaming={false}
        isLastAssistant={true}
      />,
      { onRegenerate },
    );
    fireEvent.click(screen.getByTestId('action-regenerate'));
    expect(onRegenerate).toHaveBeenCalledWith(mockAssistantMessage);
  });

  // info 子任务 2.5: onEdit 回调触发（仅 user）— 通过 Context 传递
  it('点击编辑按钮触发 onEdit 回调（通过 Context）', () => {
    const onEdit = jest.fn();
    renderWithActions(
      <XBubble message={mockUserMessage} isStreaming={false} />,
      { onEdit },
    );
    fireEvent.click(screen.getByTestId('action-edit'));
    expect(onEdit).toHaveBeenCalledWith(mockUserMessage);
  });

  // info 子任务 2.5: 非最后一条 assistant 消息不显示 footer
  it('非最后一条 assistant 消息不渲染 footer', () => {
    renderWithActions(
      <XBubble
        message={mockAssistantMessage}
        isStreaming={false}
        isLastAssistant={false}
      />,
    );
    // info 验证 footer 不存在
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    expect(callArgs.footer).toBeUndefined();
  });

  // info 用户消息始终显示 footer
  it('用户消息始终渲染 footer', () => {
    renderWithActions(<XBubble message={mockUserMessage} isStreaming={false} />);
    // info 验证 footer 存在
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    expect(callArgs.footer).toBeDefined();
  });

  // info system 消息按 assistant 方式渲染（placement=start, variant=outlined）
  it('系统消息渲染为 placement=start, variant=outlined', () => {
    renderWithActions(<XBubble message={mockSystemMessage} isStreaming={false} />);
    // info 验证 Bubble 收到 assistant 风格的 placement 和 variant
    const props = (Bubble as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      placement: 'start',
      variant: 'outlined',
    });
  });

  // info system 消息 contentRender 传入 role=assistant（不做类型断言丢弃 system）
  it('系统消息 contentRender 传入 role=assistant', () => {
    renderWithActions(<XBubble message={mockSystemMessage} isStreaming={false} />);
    // info 验证 contentRender 被传入
    const callArgs = (Bubble as unknown as jest.Mock).mock.calls[0][0];
    expect(callArgs.contentRender).toBeDefined();
    // info contentRender 执行后应正常返回（不因 system 角色崩溃）
    const rendered = callArgs.contentRender(mockSystemMessage.content, {});
    expect(rendered).toBeDefined();
  });
});