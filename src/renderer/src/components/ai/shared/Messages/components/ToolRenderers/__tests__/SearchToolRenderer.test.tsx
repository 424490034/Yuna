// info 搜索结果渲染器测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import { SearchToolRenderer } from '../SearchToolRenderer';
import type {
  ToolCallPart,
  ToolResultPart,
  ToolCallPartData,
  ToolResultPartData,
} from '../../../../types/parts';

// info 构造搜索工具调用
function makeSearchCall(overrides: Partial<ToolCallPartData> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'data-tool-call',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'web_search',
      args: { query: 'react hooks' },
      ...overrides,
    },
  };
}

// info 构造搜索结果
function makeToolResult(overrides: Partial<ToolResultPartData> = {}): ToolResultPart {
  return {
    id: 'tr-id',
    type: 'data-tool-result',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'web_search',
      result: JSON.stringify([
        { title: 'React Docs', url: 'https://react.dev', snippet: 'React documentation' },
        { title: 'Hooks Guide', url: 'https://example.com', snippet: 'Complete guide' },
      ]),
      ...overrides,
    },
  };
}

describe('SearchToolRenderer', () => {
  it('渲染搜索查询', () => {
    render(<SearchToolRenderer toolCall={makeSearchCall()} isStreaming={false} />);
    expect(screen.getByText(/搜索: react hooks/)).toBeInTheDocument();
  });

  it('从结果解析并渲染搜索结果列表', () => {
    render(
      <SearchToolRenderer
        toolCall={makeSearchCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('[1]')).toBeInTheDocument();
    expect(screen.getByText('[2]')).toBeInTheDocument();
    expect(screen.getByText('React Docs')).toBeInTheDocument();
    expect(screen.getByText('Hooks Guide')).toBeInTheDocument();
  });

  it('显示结果数量', () => {
    render(
      <SearchToolRenderer
        toolCall={makeSearchCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText(/2 个结果/)).toBeInTheDocument();
  });

  it('流式输出时显示搜索中提示', () => {
    render(<SearchToolRenderer toolCall={makeSearchCall()} isStreaming={true} />);
    expect(screen.getByText('搜索中…')).toBeInTheDocument();
  });

  it('链接使用 target=_blank', () => {
    render(
      <SearchToolRenderer
        toolCall={makeSearchCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    const link = screen.getByText('React Docs').closest('a');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('href', 'https://react.dev');
  });
});
