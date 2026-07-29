// info XWelcome 组件测试 — 验证空状态欢迎页的渲染和交互逻辑
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock Welcome 组件的 Props 类型
interface MockWelcomeProps {
  title?: string;
  description?: string;
  icon?: React.ReactNode;
  variant?: string;
  children?: React.ReactNode;
}

// info Mock Prompts 子项类型
interface MockPromptChild {
  key: string;
  label?: string;
  description?: string;
}

// info Mock Prompts 组类型
interface MockPromptsGroup {
  key: string;
  label?: string;
  children?: MockPromptChild[];
}

// info Mock Prompts 组件的 Props 类型
interface MockPromptsProps {
  items?: MockPromptsGroup[];
  onItemClick?: (info: { data?: unknown }) => void;
  className?: string;
}

// info Mock @ant-design/x 的 Welcome 和 Prompts 组件
jest.mock('@ant-design/x', () => {
  const React = jest.requireActual('react');
  // info Mock Welcome — 透传 title/description/icon 便于断言
  const Welcome = jest.fn(
    ({ title, description, icon, children }: MockWelcomeProps) =>
      React.createElement(
        'div',
        { 'data-testid': 'mock-welcome' },
        icon &&
          React.createElement(
            'div',
            { 'data-testid': 'mock-welcome-icon' },
            icon,
          ),
        title &&
          React.createElement(
            'div',
            { 'data-testid': 'mock-welcome-title' },
            title,
          ),
        description &&
          React.createElement(
            'div',
            { 'data-testid': 'mock-welcome-desc' },
            description,
          ),
        children,
      ),
  );
  // info Mock Prompts — 渲染可点击的 prompt 项，绑定 onItemClick
  const Prompts = jest.fn(
    ({ items, onItemClick, className }: MockPromptsProps) =>
      React.createElement(
        'div',
        { 'data-testid': 'mock-prompts', 'data-classname': className },
        (items || []).map((group: MockPromptsGroup) =>
          React.createElement(
            'div',
            {
              key: group.key,
              'data-testid': `mock-prompts-group-${group.key}`,
            },
            (group.children || []).map((item: MockPromptChild, idx: number) =>
              React.createElement(
                'button',
                {
                  key: item.key,
                  'data-testid': `mock-prompt-item-${item.key}`,
                  'data-description': item.description,
                  onClick: () =>
                    onItemClick?.({
                      data: { description: item.description, key: item.key },
                    }),
                  'data-idx': idx,
                },
                item.label || item.description || item.key,
              ),
            ),
          ),
        ),
      ),
  );
  return { Welcome, Prompts };
});

import { XWelcome } from '../XWelcome';
import type { XWelcomeProps } from '../XWelcome.types';
import { Welcome, Prompts } from '@ant-design/x';
import type { PromptGroupConfig } from '../../../../AiChatPanel/types';

// info 构造测试用 prompt 组数据
const mockPromptGroups: PromptGroupConfig[] = [
  {
    items: [
      {
        key: 'prompt-1',
        label: '写一首诗',
        description: '请帮我写一首关于春天的诗',
      },
      {
        key: 'prompt-2',
        label: '解释概念',
        description: '请解释什么是量子计算',
      },
    ],
  },
  {
    items: [
      { key: 'prompt-3', label: '代码助手', description: '帮我写一个排序算法' },
    ],
  },
];

// info 构造基础 Props
const defaultProps: XWelcomeProps = {
  title: '欢迎使用 AI 助手',
  description: '开始你的智能对话',
  promptGroups: mockPromptGroups,
  onPromptClick: jest.fn(),
};

// info 每个测试前清除 mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

describe('XWelcome', () => {
  // info 子任务 10.1: Welcome 组件渲染正确的标题和描述
  it('渲染 Welcome 组件时显示正确的标题', () => {
    render(<XWelcome {...defaultProps} />);
    // info 验证 Welcome 组件收到正确的 title
    const props = (Welcome as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      title: '欢迎使用 AI 助手',
    });
  });

  // info 子任务 10.1: Welcome 组件渲染正确的描述
  it('渲染 Welcome 组件时显示正确的描述', () => {
    render(<XWelcome {...defaultProps} />);
    // info 验证 Welcome 组件收到正确的 description
    const props = (Welcome as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      description: '开始你的智能对话',
    });
  });

  // info 子任务 10.1: Prompts 组件渲染 prompt 组
  it('渲染 Prompts 时包含所有 prompt 组', () => {
    render(<XWelcome {...defaultProps} />);
    // info 验证 Prompts 被调用（每个 promptGroup 一次）
    expect(Prompts).toHaveBeenCalledTimes(2);
  });

  // info 子任务 10.1: 点击 prompt 项触发 onPromptClick 回调
  it('点击 prompt 项时调用 onPromptClick 回调', () => {
    const onPromptClick = jest.fn();
    render(<XWelcome {...defaultProps} onPromptClick={onPromptClick} />);
    // info 模拟点击第一个 prompt 项
    fireEvent.click(screen.getByTestId('mock-prompt-item-prompt-1'));
    // info 验证回调被调用，且传入正确的文本
    expect(onPromptClick).toHaveBeenCalledWith('请帮我写一首关于春天的诗');
  });

  // info 子任务 10.1: 未传入 icon 时使用默认渲染（不崩溃）
  it('未传入 icon 时正常渲染', () => {
    render(<XWelcome {...defaultProps} />);
    // info 验证 Welcome 被调用，title 正确
    const props = (Welcome as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      title: '欢迎使用 AI 助手',
    });
    // info 验证组件正常渲染
    expect(screen.getByTestId('mock-welcome')).toBeInTheDocument();
  });

  // info 子任务 10.1: 传入自定义 icon 时渲染到 Welcome
  it('传入自定义 icon 时渲染到 Welcome 组件', () => {
    const customIcon = React.createElement(
      'span',
      { 'data-testid': 'custom-icon' },
      'ICON',
    );
    render(<XWelcome {...defaultProps} icon={customIcon} />);
    // info 验证 Welcome 收到 icon
    const props = (Welcome as unknown as jest.Mock).mock.calls[0][0] as Record<string, unknown>;
    expect(props).toMatchObject({
      icon: expect.objectContaining({
        type: 'span',
        props: expect.objectContaining({
          children: 'ICON',
          'data-testid': 'custom-icon',
        }),
      }),
    });
  });

  // info 子任务 10.2: 点击不同 prompt 组中的项也能正确触发回调
  it('点击第二个 prompt 组中的项时调用 onPromptClick', () => {
    const onPromptClick = jest.fn();
    render(<XWelcome {...defaultProps} onPromptClick={onPromptClick} />);
    // info 模拟点击第三个 prompt 项（在第二个组中）
    fireEvent.click(screen.getByTestId('mock-prompt-item-prompt-3'));
    // info 验证回调被调用
    expect(onPromptClick).toHaveBeenCalledWith('帮我写一个排序算法');
  });
});