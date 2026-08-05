// info MCP 工具渲染器测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import { McpToolRenderer } from '../McpToolRenderer';
import type {
  ToolCallPart,
  ToolResultPart,
  ToolCallPartData,
  ToolResultPartData,
} from '../../../../types/parts';

// info 构造工具调用 part
function makeToolCall(overrides: Partial<ToolCallPartData> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'data-tool-call',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'mcp_custom_tool',
      args: { key1: 'value1', key2: 42 },
      ...overrides,
    },
  };
}

// info 构造工具结果 part
function makeToolResult(overrides: Partial<ToolResultPartData> = {}): ToolResultPart {
  return {
    id: 'tr-id',
    type: 'data-tool-result',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'mcp_custom_tool',
      result: '{"status":"ok"}',
      ...overrides,
    },
  };
}

describe('McpToolRenderer', () => {
  it('渲染工具名称（去掉 mcp_ 前缀）', () => {
    render(
      <McpToolRenderer toolCall={makeToolCall()} isStreaming={false} />,
    );
    expect(screen.getByText(/MCP 工具: custom_tool/)).toBeInTheDocument();
  });

  it('渲染参数键值对', () => {
    render(
      <McpToolRenderer toolCall={makeToolCall()} isStreaming={false} />,
    );
    expect(screen.getByText('key1')).toBeInTheDocument();
    expect(screen.getByText('value1')).toBeInTheDocument();
    expect(screen.getByText('key2')).toBeInTheDocument();
  });

  it('流式输出时显示执行中提示', () => {
    render(
      <McpToolRenderer toolCall={makeToolCall()} isStreaming={true} />,
    );
    expect(screen.getByText('（执行中…）')).toBeInTheDocument();
  });

  it('渲染成功结果', () => {
    render(
      <McpToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText(/"status": "ok"/)).toBeInTheDocument();
  });

  it('渲染错误结果', () => {
    render(
      <McpToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult({ isError: true, result: 'Something failed' })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('Something failed')).toBeInTheDocument();
  });

  it('无参数时不渲染参数表格', () => {
    render(
      <McpToolRenderer
        toolCall={makeToolCall({ args: {} })}
        isStreaming={false}
      />,
    );
    expect(screen.queryByText('key1')).not.toBeInTheDocument();
  });
});
