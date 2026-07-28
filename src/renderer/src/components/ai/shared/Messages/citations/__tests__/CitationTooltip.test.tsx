// info CitationTooltip 组件测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { CitationTooltip } from '../CitationTooltip';
import type { NormalizedCitation } from '../types';

// info Mock antd Tooltip — 将 title 内容渲染到 DOM 中以便测试
jest.mock('antd', () => {
  const ActualAntd = jest.requireActual('antd');
  const React = jest.requireActual('react');
  return {
    ...ActualAntd,
    Tooltip: ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) =>
      React.createElement('div', { 'data-testid': 'mock-tooltip' }, children, title),
  };
});

// info 构造测试用引用数据
function makeCitation(overrides: Partial<NormalizedCitation> = {}): NormalizedCitation {
  return {
    index: 1,
    title: 'Test Source',
    url: 'https://test.com',
    content: 'This is a test content snippet',
    sourceType: 'conversation',
    ...overrides,
  };
}

describe('CitationTooltip', () => {
  it('渲染引用编号标记', () => {
    const citation = makeCitation({ index: 3 });
    render(
      <CitationTooltip index={3} citation={citation}>
        <span>Some text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText('[3]')).toBeInTheDocument();
  });

  it('渲染子元素', () => {
    const citation = makeCitation();
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>Child content</span>
      </CitationTooltip>,
    );
    expect(screen.getByText('Child content')).toBeInTheDocument();
  });

  it('渲染引用标题在 Tooltip 中', () => {
    const citation = makeCitation({ title: 'My Reference Title' });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText('My Reference Title')).toBeInTheDocument();
  });

  it('有 URL 时标题渲染为链接', () => {
    const citation = makeCitation({ title: 'Linked Title', url: 'https://example.com' });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    const link = screen.getByText('Linked Title').closest('a');
    expect(link).toHaveAttribute('href', 'https://example.com');
  });

  it('渲染引用内容摘要', () => {
    const citation = makeCitation({ content: 'Detailed content here' });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText('Detailed content here')).toBeInTheDocument();
  });

  it('无内容摘要时不渲染摘要', () => {
    const citation = makeCitation({ content: undefined });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText('Test Source')).toBeInTheDocument();
  });

  it('sourceType=knowledge 时显示知识库标签', () => {
    const citation = makeCitation({ sourceType: 'knowledge' });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText(/知识库/)).toBeInTheDocument();
  });

  it('sourceType=conversation 时显示对话标签', () => {
    const citation = makeCitation({ sourceType: 'conversation' });
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByText(/对话/)).toBeInTheDocument();
  });

  it('渲染 mock-tooltip 容器', () => {
    const citation = makeCitation();
    render(
      <CitationTooltip index={1} citation={citation}>
        <span>text</span>
      </CitationTooltip>,
    );
    expect(screen.getByTestId('mock-tooltip')).toBeInTheDocument();
  });
});