// info 工具状态颜色映射测试
import { getToolStatus } from '../toolStatusMap';
import type {
  ToolCallPart,
  ToolResultPart,
  ToolCallPartData,
  ToolResultPartData,
} from '../../../../types/parts';

// info 构造工具调用 part
function makeToolCall(overrides: Partial<ToolCallPartData> = {}): ToolCallPart {
  return {
    id: 'test-id',
    type: 'data-tool-call',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'bash',
      args: {},
      ...overrides,
    },
  };
}

// info 构造工具结果 part
function makeToolResult(overrides: Partial<ToolResultPartData> = {}): ToolResultPart {
  return {
    id: 'test-id',
    type: 'data-tool-result',
    timestamp: Date.now(),
    data: {
      toolCallId: 'tc-1',
      toolName: 'bash',
      result: '',
      ...overrides,
    },
  };
}

describe('toolStatusMap', () => {
  it('流式中的工具调用返回 pending', () => {
    const part = makeToolCall();
    expect(getToolStatus(part, true)).toBe('pending');
  });

  it('非流式的工具调用返回 success', () => {
    const part = makeToolCall();
    expect(getToolStatus(part, false)).toBe('success');
  });

  it('成功的工具结果返回 success', () => {
    const part = makeToolResult({ isError: false });
    expect(getToolStatus(part, false)).toBe('success');
  });

  it('错误的工具结果返回 error', () => {
    const part = makeToolResult({ isError: true });
    expect(getToolStatus(part, false)).toBe('error');
  });

  it('工具结果忽略 isStreaming 参数', () => {
    const part = makeToolResult({ isError: true });
    expect(getToolStatus(part, true)).toBe('error');
  });
});
