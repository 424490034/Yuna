// info 文件操作渲染器测试
import React from 'react';
import { render, screen } from '@testing-library/react';
import { FileToolRenderer } from '../FileToolRenderer';
import type { ToolCallPart, ToolResultPart } from '../../../../types/parts';

// info 构造 read 工具调用
function makeReadCall(overrides: Partial<ToolCallPart> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'tool-call',
    toolCallId: 'tc-1',
    toolName: 'read',
    args: { path: '/tmp/test.ts' },
    timestamp: Date.now(),
    ...overrides,
  };
}

// info 构造 write 工具调用
function makeWriteCall(overrides: Partial<ToolCallPart> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'tool-call',
    toolCallId: 'tc-1',
    toolName: 'write',
    args: { path: '/tmp/out.ts', content: 'console.log("hello")' },
    timestamp: Date.now(),
    ...overrides,
  };
}

// info 构造 edit 工具调用
function makeEditCall(overrides: Partial<ToolCallPart> = {}): ToolCallPart {
  return {
    id: 'tc-id',
    type: 'tool-call',
    toolCallId: 'tc-1',
    toolName: 'edit',
    args: { path: '/tmp/edit.ts', newContent: '+new line' },
    timestamp: Date.now(),
    ...overrides,
  };
}

// info 构造工具结果
function makeToolResult(overrides: Partial<ToolResultPart> = {}): ToolResultPart {
  return {
    id: 'tr-id',
    type: 'tool-result',
    toolCallId: 'tc-1',
    toolName: 'read',
    result: 'file content here',
    timestamp: Date.now(),
    ...overrides,
  };
}

describe('FileToolRenderer', () => {
  it('渲染文件路径', () => {
    render(<FileToolRenderer toolCall={makeReadCall()} isStreaming={false} />);
    expect(screen.getByText('/tmp/test.ts')).toBeInTheDocument();
  });

  it('write 工具显示写入内容', () => {
    render(<FileToolRenderer toolCall={makeWriteCall()} isStreaming={false} />);
    expect(screen.getByText('console.log("hello")')).toBeInTheDocument();
  });

  it('read 工具显示结果内容', () => {
    render(
      <FileToolRenderer
        toolCall={makeReadCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('file content here')).toBeInTheDocument();
  });

  it('edit 工具渲染 Diff 视图', () => {
    render(
      <FileToolRenderer
        toolCall={makeEditCall()}
        toolResult={makeToolResult({
          toolName: 'edit',
          result: '+added line\n-removed line\ncontext line',
        })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('+added line')).toBeInTheDocument();
    expect(screen.getByText('-removed line')).toBeInTheDocument();
    expect(screen.getByText('context line')).toBeInTheDocument();
  });

  it('错误结果显示为错误样式', () => {
    render(
      <FileToolRenderer
        toolCall={makeReadCall()}
        toolResult={makeToolResult({ isError: true, result: 'File not found' })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('File not found')).toBeInTheDocument();
  });

  it('流式输出时显示处理中提示', () => {
    render(<FileToolRenderer toolCall={makeReadCall()} isStreaming={true} />);
    expect(screen.getByText('处理中…')).toBeInTheDocument();
  });
});
