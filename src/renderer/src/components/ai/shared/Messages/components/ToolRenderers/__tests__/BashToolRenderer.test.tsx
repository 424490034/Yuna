// info Bash 命令渲染器测试
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { BashToolRenderer } from '../BashToolRenderer';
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
      toolName: 'bash',
      args: { command: 'ls -la' },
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
      toolName: 'bash',
      result: 'total 8\ndrwxr-xr-x 2 user user 4096 Jan 1 00:00 .',
      ...overrides,
    },
  };
}

describe('BashToolRenderer', () => {
  it('渲染命令预览', () => {
    render(<BashToolRenderer toolCall={makeToolCall()} isStreaming={false} />);
    expect(screen.getByText('ls -la')).toBeInTheDocument();
  });

  it('流式输出时显示执行中提示', () => {
    render(<BashToolRenderer toolCall={makeToolCall()} isStreaming={true} />);
    expect(screen.getByText('执行中…')).toBeInTheDocument();
  });

  it('渲染成功输出', () => {
    render(
      <BashToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult()}
        isStreaming={false}
      />,
    );
    expect(screen.getByText(/total 8/)).toBeInTheDocument();
  });

  it('渲染错误输出', () => {
    render(
      <BashToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult({ isError: true, result: 'command not found' })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('command not found')).toBeInTheDocument();
  });

  it('超长输出截断并显示展开按钮', () => {
    const longOutput = 'x'.repeat(1500);
    render(
      <BashToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult({ result: longOutput })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText(/展开全部/)).toBeInTheDocument();
  });

  it('点击展开按钮切换显示', () => {
    const longOutput = 'x'.repeat(1500);
    render(
      <BashToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult({ result: longOutput })}
        isStreaming={false}
      />,
    );
    const expandBtn = screen.getByText(/展开全部/);
    fireEvent.click(expandBtn);
    expect(screen.getByText('收起')).toBeInTheDocument();
  });

  it('清理 ANSI 转义序列', () => {
    const ansiOutput = '\x1b[32mgreen text\x1b[0m';
    render(
      <BashToolRenderer
        toolCall={makeToolCall()}
        toolResult={makeToolResult({ result: ansiOutput })}
        isStreaming={false}
      />,
    );
    expect(screen.getByText('green text')).toBeInTheDocument();
  });
});
