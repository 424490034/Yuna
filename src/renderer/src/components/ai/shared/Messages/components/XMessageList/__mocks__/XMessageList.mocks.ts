// info XMessageList 测试 Mock 定义 - 提取自测试文件以控制行数
// info 此文件在测试文件顶部通过 import '../__mocks__/XMessageList.mocks' 引入
import React from 'react';
import type { YuanUIMessage } from '../../../../types/message';
import type { MessagesPlaceholderConfig } from '../../../types';

// info Mock MessageVirtualList - 渲染为简单 div，透传 items 和关键 props
// info items 类型为 VirtualListItem[]（{ type: 'single'; message } | { type: 'group'; messages; groupId }）
jest.mock('../../../../virtualList/MessageVirtualList', () => ({
  MessageVirtualList: jest.fn(
    ({
      items,
      preserveScrollAnchor,
      getItemKey,
      renderItem,
    }: {
      items: Array<{ type: string; message?: { id: string }; groupId?: string }>;
      preserveScrollAnchor?: boolean;
      getItemKey?: (item: unknown, index: number) => string;
      renderItem?: (item: unknown, index: number) => React.ReactNode;
    }) =>
      React.createElement(
        'div',
        {
          'data-testid': 'mock-message-virtual-list',
          'data-preserve-scroll-anchor': preserveScrollAnchor ? 'true' : 'false',
          'data-items-count': items.length,
        },
        items.map((item, index) =>
          React.createElement(
            'div',
            {
              key: getItemKey?.(item, index) ?? String(index),
              'data-testid': `mock-vlist-item-${item.type === 'single' ? item.message?.id : item.groupId}`,
            },
            renderItem?.(item, index) ?? null,
          ),
        ),
      ),
  ),
}));

// info Mock XBubble - 渲染为简单 div，显示 message.id
jest.mock('../../XBubble/XBubble', () => ({
  XBubble: jest.fn(({ message }: { message: { id: string } }) =>
    React.createElement(
      'div',
      { 'data-testid': `mock-xbubble-${message.id}` },
      `XBubble:${message.id}`,
    ),
  ),
}));

// info Mock XWelcome - 渲染为简单 div
jest.mock('../../XWelcome/XWelcome', () => ({
  XWelcome: jest.fn(
    ({ title, description }: { title: string; description: string }) =>
      React.createElement(
        'div',
        { 'data-testid': 'mock-xwelcome' },
        `${title}:${description}`,
      ),
  ),
}));

// info Mock ChatNavigation - 默认导出，渲染为简单 div
jest.mock('../../../ChatNavigation', () => ({
  __esModule: true,
  default: jest.fn(() =>
    React.createElement('div', { 'data-testid': 'mock-chat-navigation' }),
  ),
}));

// info Mock Prompt - 渲染为简单 div，显示 message.id
jest.mock('../../../Prompt', () => ({
  Prompt: jest.fn(({ message }: { message: { id: string } }) =>
    React.createElement('div', { 'data-testid': `mock-prompt-${message.id}` }),
  ),
}));

// info Mock MessageEditor - 渲染为简单 div
jest.mock('../../../MessageEditor', () => ({
  MessageEditor: jest.fn(() =>
    React.createElement('div', { 'data-testid': 'mock-message-editor' }),
  ),
}));

// info Mock MultiSelectActionBar - 渲染为简单 div
jest.mock('../../../MultiSelectActionBar', () => ({
  MultiSelectActionBar: jest.fn(
    ({ selectedCount }: { selectedCount: number }) =>
      React.createElement('div', {
        'data-testid': 'mock-multi-select-action-bar',
        'data-count': selectedCount,
      }),
  ),
}));

// info Mock MessageMenuBar - 避免加载 @ant-design/x 的 ESM 依赖链
jest.mock('../../frame/MessageMenuBar', () => ({
  MessageMenuBar: jest.fn(() =>
    React.createElement('div', { 'data-testid': 'mock-message-menu-bar' }),
  ),
}));

// info Mock SafeMarkdown - 避免加载 @ant-design/x-markdown 的 ESM 依赖链
jest.mock('../../../../../base/SafeMarkdown', () => ({
  SafeMarkdown: jest.fn(({ content }: { content: string }) =>
    React.createElement('div', { 'data-testid': 'mock-safe-markdown' }, content),
  ),
}));

// info Mock BubbleContent - 避免加载 @ant-design/x-markdown/plugins/Latex 的 ESM 依赖链
jest.mock('../../BubbleContent', () => ({
  BubbleContent: jest.fn(({ message }: { message: { id: string } }) =>
    React.createElement('div', { 'data-testid': `mock-bubble-content-${message.id}` }),
  ),
}));

// info Mock useStreamingText - 直接返回原始文本
jest.mock('../useStreamingText', () => ({
  useStreamingText: jest.fn((rawText: string) => rawText),
}));

// info Mock useMessageExport - 避免加载 axios-hooks 的 ESM 依赖链
jest.mock('../../../hooks/useMessageExport', () => ({
  useMessageExport: jest.fn(() => ({
    exportMessage: jest.fn(),
    isExporting: false,
  })),
}));

// info Mock useChatContext - 默认返回非多选模式
export const mockChatContextValue = {
  isMultiSelectMode: false,
  selectedMessageIds: new Set<string>(),
  enterMultiSelectMode: jest.fn(),
  exitMultiSelectMode: jest.fn(),
  toggleMessageSelection: jest.fn(),
  selectedCount: 0,
  deleteSelectedMessages: jest.fn(),
};

jest.mock('../../../../context', () => ({
  useChatContext: jest.fn(() => mockChatContextValue),
  useV2Chat: jest.fn(() => null),
  useTranslationOverlaySetter: jest.fn(() => null),
}));

// info 构造用户消息 mock
export const mockUserMessage: YuanUIMessage = {
  id: 'msg-user-1',
  role: 'user',
  content: '你好',
  parts: [{ id: 'part-1', type: 'text', text: '你好', timestamp: 0 }],
  metadata: {},
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

// info 构造助手消息 mock
export const mockAssistantMessage: YuanUIMessage = {
  id: 'msg-ai-1',
  role: 'assistant',
  content: '你好！有什么可以帮助你的吗？',
  parts: [
    {
      id: 'part-2',
      type: 'text',
      text: '你好！有什么可以帮助你的吗？',
      timestamp: 0,
    },
  ],
  metadata: {
    modelId: 'gpt-4',
    totalTokens: 100,
    promptTokens: 20,
    completionTokens: 80,
    createdAt: '2024-01-01T00:00:00.000Z',
  },
  createdAt: 1700000001000,
  updatedAt: 1700000001000,
};

// info 构造系统消息 mock
export const mockSystemMessage: YuanUIMessage = {
  id: 'msg-sys-1',
  role: 'system',
  content: '系统提示',
  parts: [{ id: 'part-sys', type: 'text', text: '系统提示', timestamp: 0 }],
  metadata: {},
  createdAt: 1700000002000,
  updatedAt: 1700000002000,
};

// info 构造空状态 placeholder 配置
export const mockPlaceholder: MessagesPlaceholderConfig = {
  welcomeTitle: '欢迎使用',
  welcomeDescription: '开始对话吧',
  promptGroups: [],
  extractPromptText: () => undefined,
};
