// info XMessageList 组件测试 - 验证消息虚拟列表的渲染逻辑、system 消息过滤、流式和多选模式
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info 引入 Mock 定义（必须在组件导入之前）
import '../__mocks__/XMessageList.mocks';

import { XMessageList } from '../XMessageList';
import { MessageVirtualList } from '../../../../virtualList/MessageVirtualList';
import { XWelcome } from '../../XWelcome/XWelcome';
import { useChatContext } from '../../../../context';
import {
  mockChatContextValue,
  mockUserMessage,
  mockAssistantMessage,
  mockSystemMessage,
  mockPlaceholder,
} from '../__mocks__/XMessageList.mocks';

// info 每个测试前清除 mock 调用记录并重置 useChatContext 返回值
beforeEach(() => {
  jest.clearAllMocks();
  // info 重置 useChatContext 为默认非多选模式
  (useChatContext as jest.Mock).mockReturnValue(mockChatContextValue);
});

describe('XMessageList', () => {
  // info 测试 1: 渲染空消息列表时显示 XWelcome
  it('渲染空消息列表时显示 XWelcome', () => {
    render(
      <XMessageList
        messages={[]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
        placeholder={mockPlaceholder}
      />,
    );

    // info 验证 XWelcome 被渲染
    expect(screen.getByTestId('mock-xwelcome')).toBeInTheDocument();
    // info 验证 MessageVirtualList 未被渲染
    expect(screen.queryByTestId('mock-message-virtual-list')).not.toBeInTheDocument();
  });

  // info 测试 2: 渲染非空消息列表时显示 MessageVirtualList
  it('渲染非空消息列表时显示 MessageVirtualList', () => {
    render(
      <XMessageList
        messages={[mockUserMessage, mockAssistantMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 MessageVirtualList 被渲染
    expect(screen.getByTestId('mock-message-virtual-list')).toBeInTheDocument();
    // info 验证 XWelcome 未被渲染
    expect(screen.queryByTestId('mock-xwelcome')).not.toBeInTheDocument();
  });

  // info 测试 3: system 消息被过滤并单独渲染为 Prompt
  it('system 消息被过滤并单独渲染为 Prompt', () => {
    render(
      <XMessageList
        messages={[mockSystemMessage, mockUserMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 system 消息渲染为 Prompt
    expect(screen.getByTestId('mock-prompt-msg-sys-1')).toBeInTheDocument();
    // info 验证 MessageVirtualList 仅收到非 system 消息（1 条）
    const vlistCall = (MessageVirtualList as jest.Mock).mock.calls[0][0];
    expect(vlistCall.items).toHaveLength(1);
    expect(vlistCall.items[0].message.id).toBe('msg-user-1');
  });

  // info 测试 4: 传入 messages 后 items 正确映射
  it('传入 messages 后 items 正确映射', () => {
    render(
      <XMessageList
        messages={[mockUserMessage, mockAssistantMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 MessageVirtualList 收到正确的 items
    const vlistCall = (MessageVirtualList as jest.Mock).mock.calls[0][0];
    expect(vlistCall.items).toHaveLength(2);
    expect(vlistCall.items[0].message.id).toBe('msg-user-1');
    expect(vlistCall.items[1].message.id).toBe('msg-ai-1');
  });

  // info 测试 5: isStreaming 为 true 时 preserveScrollAnchor 为 true
  it('isStreaming 为 true 时 preserveScrollAnchor 为 true', () => {
    render(
      <XMessageList
        messages={[mockUserMessage, mockAssistantMessage]}
        isStreaming={true}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 preserveScrollAnchor 透传为 true
    const vlistCall = (MessageVirtualList as jest.Mock).mock.calls[0][0];
    expect(vlistCall.preserveScrollAnchor).toBe(true);
  });

  // info 测试 6: isStreaming 为 false 时 preserveScrollAnchor 为 false
  it('isStreaming 为 false 时 preserveScrollAnchor 为 false', () => {
    render(
      <XMessageList
        messages={[mockUserMessage, mockAssistantMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 preserveScrollAnchor 透传为 false
    const vlistCall = (MessageVirtualList as jest.Mock).mock.calls[0][0];
    expect(vlistCall.preserveScrollAnchor).toBe(false);
  });

  // info 测试 7: 空状态时传入 placeholder 配置正确渲染 XWelcome
  it('空状态时传入 placeholder 配置正确渲染 XWelcome', () => {
    render(
      <XMessageList
        messages={[]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
        placeholder={mockPlaceholder}
      />,
    );

    // info 验证 XWelcome 收到正确的 title 和 description
    expect(XWelcome).toHaveBeenCalledWith(
      expect.objectContaining({
        title: '欢迎使用',
        description: '开始对话吧',
      }),
      expect.anything(),
    );
  });

  // info 测试 8: 多选模式下渲染 Checkbox
  it('多选模式下渲染 Checkbox', () => {
    // info 切换 useChatContext 返回多选模式
    (useChatContext as jest.Mock).mockReturnValue({
      ...mockChatContextValue,
      isMultiSelectMode: true,
      selectedMessageIds: new Set(['msg-user-1']),
      selectedCount: 1,
    });

    render(
      <XMessageList
        messages={[mockUserMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证多选操作栏被渲染
    expect(screen.getByTestId('mock-multi-select-action-bar')).toBeInTheDocument();
    // info 验证 Checkbox 被渲染（antd Checkbox 渲染为 input[type=checkbox]）
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  // info 测试 9: 非多选模式不渲染 MultiSelectActionBar
  it('非多选模式不渲染 MultiSelectActionBar', () => {
    render(
      <XMessageList
        messages={[mockUserMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证多选操作栏未被渲染
    expect(screen.queryByTestId('mock-multi-select-action-bar')).not.toBeInTheDocument();
  });

  // info 测试 10: renderItem 渲染 XBubble
  it('renderItem 渲染 XBubble', () => {
    render(
      <XMessageList
        messages={[mockUserMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 XBubble 被渲染
    expect(screen.getByTestId('mock-xbubble-msg-user-1')).toBeInTheDocument();
  });

  // info 测试 11: 消息按 createdAt 排序
  it('消息按 createdAt 排序', () => {
    // info 传入逆序消息
    render(
      <XMessageList
        messages={[mockAssistantMessage, mockUserMessage]}
        isStreaming={false}
        topicId="topic-1"
        loadOlder={jest.fn()}
        hasOlder={false}
      />,
    );

    // info 验证 items 按 createdAt 升序排列
    const vlistCall = (MessageVirtualList as jest.Mock).mock.calls[0][0];
    expect(vlistCall.items[0].message.id).toBe('msg-user-1');
    expect(vlistCall.items[1].message.id).toBe('msg-ai-1');
  });
});
