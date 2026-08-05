// info Sources 组件测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import { Sources } from '../Sources';
import type { CitationPart, CitationPartData } from '../../../../types/parts';

// info 构造引用 part
function makeCitation(
  overrides: Partial<CitationPartData> & { id?: string; timestamp?: number } = {},
): CitationPart {
  const { id, timestamp, ...dataOverrides } = overrides;
  return {
    id: id ?? 'citation-1',
    type: 'data-citation',
    timestamp: timestamp ?? Date.now(),
    data: {
      title: 'Example Source',
      url: 'https://example.com',
      content: 'This is a snippet',
      ...dataOverrides,
    },
  };
}

describe('Sources', () => {
  it('渲染引用来源标题和数量', () => {
    const citations = [makeCitation()];
    render(<Sources citations={citations} />);
    expect(screen.getByText(/引用来源/)).toBeInTheDocument();
    expect(screen.getByText(/引用来源（1）/)).toBeInTheDocument();
  });

  it('渲染引用编号', () => {
    const citations = [makeCitation(), makeCitation({ id: 'citation-2', title: 'Second Source' })];
    render(<Sources citations={citations} />);
    expect(screen.getByText('[1]')).toBeInTheDocument();
    expect(screen.getByText('[2]')).toBeInTheDocument();
  });

  it('有 URL 时渲染为链接', () => {
    const citations = [makeCitation()];
    render(<Sources citations={citations} />);
    const link = screen.getByText('Example Source').closest('a');
    expect(link).toHaveAttribute('href', 'https://example.com');
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('无 URL 时渲染为纯文本', () => {
    const citations = [makeCitation({ url: undefined })];
    render(<Sources citations={citations} />);
    expect(screen.getByText('Example Source')).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('渲染内容摘要', () => {
    const citations = [makeCitation()];
    render(<Sources citations={citations} />);
    expect(screen.getByText('This is a snippet')).toBeInTheDocument();
  });

  it('空列表不渲染', () => {
    const { container } = render(<Sources citations={[]} />);
    expect(container.firstChild).toBeNull();
  });

  it('过滤空引用（无标题/URL/内容）', () => {
    const citations = [
      makeCitation(),
      makeCitation({ id: 'empty', title: '', url: undefined, content: undefined }),
    ];
    render(<Sources citations={citations} />);
    expect(screen.getByText('[1]')).toBeInTheDocument();
    expect(screen.queryByText('[2]')).not.toBeInTheDocument();
  });

  it('设置 role=list 和 aria-label', () => {
    const citations = [makeCitation()];
    render(<Sources citations={citations} />);
    const list = screen.getByRole('list');
    expect(list).toHaveAttribute('aria-label', '引用来源');
  });
});
