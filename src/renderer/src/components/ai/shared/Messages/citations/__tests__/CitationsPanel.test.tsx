// info CitationsPanel 组件测试
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CitationsPanel } from '../CitationsPanel';
import type { CitationGroup } from '../types';

// info Mock Drawer 组件 — 避免依赖 windowWrapperConfig 上下文
jest.mock('../../../../../../components/Drawer', () => {
  const MockDrawer = ({
    children,
    title,
    open,
    onClose,
  }: {
    children: React.ReactNode;
    title?: React.ReactNode;
    open?: boolean;
    onClose?: () => void;
  }) => {
    if (!open) return null;
    return (
      <div data-testid="mock-drawer" data-open={String(open)}>
        <div data-testid="drawer-title">{title}</div>
        <button data-testid="drawer-close-btn" onClick={onClose}>
          关闭
        </button>
        {children}
      </div>
    );
  };
  return { Drawer: MockDrawer };
});

// info Mock antd Input.Search — 简化测试
jest.mock('antd', () => {
  const React = jest.requireActual('react');
  const ActualAntd = jest.requireActual('antd');
  return {
    ...ActualAntd,
    Input: {
      ...ActualAntd.Input,
      Search: ({
        placeholder,
        value,
        onChange,
        _onSearch,
      }: {
        placeholder?: string;
        value?: string;
        onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
        _onSearch?: (value: string) => void;
      }) => {
        const inputProps: Record<string, unknown> = {
          'data-testid': 'citation-search',
          placeholder,
          value,
          onChange,
        };
        return React.createElement('input', inputProps);
      },
    },
    Empty: ActualAntd.Empty,
  };
});

// info 构造测试用引用组
function makeGroup(overrides: Partial<CitationGroup> = {}): CitationGroup {
  return {
    messageId: 'msg-1',
    messageRole: 'assistant',
    citations: [
      { index: 1, title: 'Source A', url: 'https://a.com', content: 'Content A', sourceType: 'conversation' },
      { index: 2, title: 'Source B', url: 'https://b.com', content: 'Content B', sourceType: 'conversation' },
    ],
    ...overrides,
  };
}

describe('CitationsPanel', () => {
  const defaultProps = {
    visible: true,
    onClose: jest.fn(),
    groups: [makeGroup()],
    totalCount: 2,
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('visible=true 时渲染 Drawer', () => {
    render(<CitationsPanel {...defaultProps} />);
    expect(screen.getByTestId('mock-drawer')).toBeInTheDocument();
    expect(screen.getByTestId('mock-drawer')).toHaveAttribute('data-open', 'true');
  });

  it('visible=false 时不渲染', () => {
    const { container } = render(<CitationsPanel {...defaultProps} visible={false} />);
    expect(container.querySelector('[data-testid="mock-drawer"]')).not.toBeInTheDocument();
  });

  it('标题显示引用总数', () => {
    render(<CitationsPanel {...defaultProps} totalCount={5} />);
    expect(screen.getByTestId('drawer-title')).toHaveTextContent('5');
  });

  it('点击关闭按钮触发 onClose', () => {
    const onClose = jest.fn();
    render(<CitationsPanel {...defaultProps} onClose={onClose} />);
    fireEvent.click(screen.getByTestId('drawer-close-btn'));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('渲染引用搜索框', () => {
    render(<CitationsPanel {...defaultProps} />);
    expect(screen.getByTestId('citation-search')).toBeInTheDocument();
  });

  it('渲染引用组标题（消息角色）', () => {
    const groups = [
      makeGroup({ messageId: 'msg-1', messageRole: 'assistant' }),
      makeGroup({ messageId: 'msg-2', messageRole: 'user' }),
    ];
    render(<CitationsPanel {...defaultProps} groups={groups} totalCount={4} />);
    expect(screen.getByText(/AI 回复/)).toBeInTheDocument();
    expect(screen.getByText(/用户消息/)).toBeInTheDocument();
  });

  it('渲染每个引用项的序号和标题', () => {
    render(<CitationsPanel {...defaultProps} />);
    expect(screen.getByText('[1]')).toBeInTheDocument();
    expect(screen.getByText('Source A')).toBeInTheDocument();
    expect(screen.getByText('[2]')).toBeInTheDocument();
    expect(screen.getByText('Source B')).toBeInTheDocument();
  });

  it('有 URL 的引用渲染为链接', () => {
    render(<CitationsPanel {...defaultProps} />);
    const link = screen.getByText('Source A').closest('a');
    expect(link).toHaveAttribute('href', 'https://a.com');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('无 URL 的引用渲染为纯文本', () => {
    const groups = [
      makeGroup({
        citations: [
          { index: 1, title: 'No URL Source', url: undefined, content: 'Some content', sourceType: 'conversation' },
        ],
      }),
    ];
    render(<CitationsPanel {...defaultProps} groups={groups} totalCount={1} />);
    expect(screen.getByText('No URL Source')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('渲染引用内容摘要', () => {
    render(<CitationsPanel {...defaultProps} />);
    expect(screen.getByText('Content A')).toBeInTheDocument();
    expect(screen.getByText('Content B')).toBeInTheDocument();
  });

  it('空组列表时显示空状态', () => {
    render(<CitationsPanel {...defaultProps} groups={[]} totalCount={0} />);
    expect(screen.getByText(/暂无引用来源/)).toBeInTheDocument();
  });

  it('搜索过滤引用', () => {
    render(<CitationsPanel {...defaultProps} />);
    const searchInput = screen.getByTestId('citation-search');
    fireEvent.change(searchInput, { target: { value: 'Source A' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    // info 过滤后只显示 Source A
    expect(screen.getByText('Source A')).toBeInTheDocument();
    expect(screen.queryByText('Source B')).not.toBeInTheDocument();
  });

  it('搜索无匹配时显示空搜索结果提示', () => {
    render(<CitationsPanel {...defaultProps} />);
    const searchInput = screen.getByTestId('citation-search');
    fireEvent.change(searchInput, { target: { value: 'NonExistent' } });
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(screen.getByText(/未找到匹配的引用/)).toBeInTheDocument();
  });

  it('sourceType=knowledge 时显示知识库来源标签', () => {
    const groups = [
      makeGroup({
        citations: [
          { index: 1, title: 'Knowledge Source', url: 'https://k.com', content: 'K Content', sourceType: 'knowledge' },
        ],
      }),
    ];
    render(<CitationsPanel {...defaultProps} groups={groups} totalCount={1} />);
    expect(screen.getByText(/知识库/)).toBeInTheDocument();
  });
});