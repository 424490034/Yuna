// info SiblingNavigator 组件测试 - 验证分支导航器的渲染和交互逻辑
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock SiblingsContext - 提供 useSiblings hook 的可控返回值
jest.mock('../../../../context/SiblingsContext', () => ({
  useSiblings: jest.fn(),
}));

// info 导入被测组件（在 mock 之后导入）
import { SiblingNavigator } from '../SiblingNavigator';
import type { YuanUIMessage } from '../../../../types/message';
import type { SiblingsValue } from '../../../../context/SiblingsContext';
import { useSiblings } from '../../../../context/SiblingsContext';

// info 构造 mock 消息工厂
function createMockMessage(id: string, siblingsGroupId?: number): YuanUIMessage {
  return {
    id,
    role: 'assistant',
    content: `content-${id}`,
    parts: [{ id: `part-${id}`, type: 'text', text: `content-${id}`, timestamp: 0 }],
    metadata: { siblingsGroupId },
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
  };
}

// info 设置 useSiblings mock 返回值
function mockUseSiblings(value: Partial<SiblingsValue>): void {
  (useSiblings as jest.Mock).mockReturnValue({
    siblingsMap: {},
    activeMessageId: null,
    setActiveMessageId: jest.fn(),
    usefulMessageId: null,
    setUsefulMessageId: jest.fn(),
    clearUsefulMessageId: jest.fn(),
    ...value,
  });
}

// info 每个测试前清除 mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

describe('SiblingNavigator', () => {
  // info 测试 1: 无兄弟消息时（siblingsGroupId 未定义），不渲染导航器
  it('无兄弟消息时不渲染导航器', () => {
    const message = createMockMessage('msg-1');
    mockUseSiblings({ siblingsMap: {} });

    const { container } = render(<SiblingNavigator message={message} />);
    expect(container.firstChild).toBeNull();
  });

  // info 测试 2: 有 2 条兄弟消息时，渲染 < 1/2 > 格式
  it('有 2 条兄弟消息时渲染 1/2 格式', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2], 'msg-2': [msg1, msg2] },
    });

    render(<SiblingNavigator message={msg1} />);
    // info 验证位置标签显示 1/2
    expect(screen.getByText('1/2')).toBeInTheDocument();
  });

  // info 测试 3: 当前消息是第一条时，左箭头禁用
  it('当前消息是第一条时左箭头禁用', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const msg3 = createMockMessage('msg-3', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2, msg3], 'msg-2': [msg1, msg2, msg3], 'msg-3': [msg1, msg2, msg3] },
    });

    render(<SiblingNavigator message={msg1} />);
    // info 验证左箭头被禁用
    const prevButton = screen.getByLabelText('上一个兄弟消息');
    expect(prevButton).toBeDisabled();
  });

  // info 测试 4: 当前消息是最后一条时，右箭头禁用
  it('当前消息是最后一条时右箭头禁用', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const msg3 = createMockMessage('msg-3', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2, msg3], 'msg-2': [msg1, msg2, msg3], 'msg-3': [msg1, msg2, msg3] },
    });

    render(<SiblingNavigator message={msg3} />);
    // info 验证右箭头被禁用
    const nextButton = screen.getByLabelText('下一个兄弟消息');
    expect(nextButton).toBeDisabled();
  });

  // info 测试 5: 点击右箭头时，调用 setActiveMessageId 切换到下一条
  it('点击右箭头调用 setActiveMessageId 切换到下一条', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const setActiveMessageId = jest.fn();
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2], 'msg-2': [msg1, msg2] },
      setActiveMessageId,
    });

    render(<SiblingNavigator message={msg1} />);
    // info 点击右箭头
    fireEvent.click(screen.getByLabelText('下一个兄弟消息'));
    // info 验证切换到 msg-2
    expect(setActiveMessageId).toHaveBeenCalledWith('msg-2');
  });

  // info 测试 6: 点击左箭头时，调用 setActiveMessageId 切换到上一条
  it('点击左箭头调用 setActiveMessageId 切换到上一条', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const setActiveMessageId = jest.fn();
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2], 'msg-2': [msg1, msg2] },
      setActiveMessageId,
    });

    render(<SiblingNavigator message={msg2} />);
    // info 点击左箭头
    fireEvent.click(screen.getByLabelText('上一个兄弟消息'));
    // info 验证切换到 msg-1
    expect(setActiveMessageId).toHaveBeenCalledWith('msg-1');
  });

  // info 测试 7: 点击新建分支按钮时，调用 onNewBranch 回调（传递 messageId）
  it('点击新建分支按钮调用 onNewBranch 回调', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const onNewBranch = jest.fn();
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2], 'msg-2': [msg1, msg2] },
    });

    render(<SiblingNavigator message={msg1} onNewBranch={onNewBranch} />);
    // info 点击新建分支按钮
    fireEvent.click(screen.getByLabelText('新建分支'));
    // info 验证 onNewBranch 被调用（传递 messageId）
    expect(onNewBranch).toHaveBeenCalledWith('msg-1');
  });

  // info 测试 8: ARIA 属性正确 - role="navigation"
  it('导航器有正确的 ARIA 属性', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2], 'msg-2': [msg1, msg2] },
    });

    render(<SiblingNavigator message={msg1} />);
    // info 验证 nav 元素存在且有 aria-label
    const nav = screen.getByRole('navigation');
    expect(nav).toHaveAttribute('aria-label', '兄弟消息导航');
  });

  // info 测试 9: 只有 1 条消息时（siblingsGroupId 存在但只有自己），不渲染导航器
  it('只有 1 条兄弟消息时不渲染导航器', () => {
    const msg1 = createMockMessage('msg-1', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1] },
    });

    const { container } = render(<SiblingNavigator message={msg1} />);
    expect(container.firstChild).toBeNull();
  });

  // info 测试 10: 3 条消息中间位置，左右箭头都可用
  it('3 条消息中间位置左右箭头都可用', () => {
    const msg1 = createMockMessage('msg-1', 1);
    const msg2 = createMockMessage('msg-2', 1);
    const msg3 = createMockMessage('msg-3', 1);
    mockUseSiblings({
      siblingsMap: { 'msg-1': [msg1, msg2, msg3], 'msg-2': [msg1, msg2, msg3], 'msg-3': [msg1, msg2, msg3] },
    });

    render(<SiblingNavigator message={msg2} />);
    // info 验证位置标签显示 2/3
    expect(screen.getByText('2/3')).toBeInTheDocument();
    // info 验证左右箭头都可用
    expect(screen.getByLabelText('上一个兄弟消息')).not.toBeDisabled();
    expect(screen.getByLabelText('下一个兄弟消息')).not.toBeDisabled();
  });
});
