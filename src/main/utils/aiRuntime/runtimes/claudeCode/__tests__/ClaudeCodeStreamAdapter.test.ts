/**
 * @jest-environment node
 */
// info ClaudeCodeStreamAdapter 单元测试
// info 测试 usage 转换、finishReason 映射、截断检测、子代理判断

import {
  convertClaudeCodeUsage,
  mapClaudeCodeFinishReason,
  isClaudeCodeTruncationError,
  isSubagentToolName,
  ClaudeCodeStreamAdapter,
} from '../ClaudeCodeStreamAdapter';

// info AC-01: convertClaudeCodeUsage token 转换
describe('convertClaudeCodeUsage', () => {
  // info 测试用例 1: 完整 usage 字段
  it('正确分离 input/output/cacheRead/cacheWrite', () => {
    const result = convertClaudeCodeUsage({
      input_tokens: 100,
      output_tokens: 50,
      cache_creation_input_tokens: 30,
      cache_read_input_tokens: 20,
    });

    // info promptTokens = input + cacheWrite + cacheRead
    expect(result.promptTokens).toBe(150);
    expect(result.completionTokens).toBe(50);
    expect(result.noCacheTokens).toBe(100);
    expect(result.cacheReadTokens).toBe(20);
    expect(result.cacheWriteTokens).toBe(30);
  });

  // info 测试用例 2: 缺省字段补零
  it('缺省字段补零', () => {
    const result = convertClaudeCodeUsage({});

    expect(result.promptTokens).toBe(0);
    expect(result.completionTokens).toBe(0);
    expect(result.noCacheTokens).toBe(0);
    expect(result.cacheReadTokens).toBe(0);
    expect(result.cacheWriteTokens).toBe(0);
  });
});

// info AC-02: mapClaudeCodeFinishReason 映射
describe('mapClaudeCodeFinishReason', () => {
  // info 测试用例 1: stopReason 优先
  it('stopReason=end_turn 返回 stop', () => {
    expect(mapClaudeCodeFinishReason('success', 'end_turn')).toBe('stop');
  });

  // info 测试用例 2: max_tokens
  it('stopReason=max_tokens 返回 length', () => {
    expect(mapClaudeCodeFinishReason('success', 'max_tokens')).toBe('length');
  });

  // info 测试用例 3: tool_use
  it('stopReason=tool_use 返回 tool-calls', () => {
    expect(mapClaudeCodeFinishReason('success', 'tool_use')).toBe('tool-calls');
  });

  // info 测试用例 4: subtype 回退
  it('subtype=error_max_turns 返回 length', () => {
    expect(mapClaudeCodeFinishReason('error_max_turns')).toBe('length');
  });

  // info 测试用例 5: error_during_execution
  it('subtype=error_during_execution 返回 error', () => {
    expect(mapClaudeCodeFinishReason('error_during_execution')).toBe('error');
  });

  // info 测试用例 6: undefined 默认 stop
  it('subtype=undefined 返回 stop', () => {
    expect(mapClaudeCodeFinishReason(undefined)).toBe('stop');
  });
});

// info AC-03: isClaudeCodeTruncationError 截断检测
describe('isClaudeCodeTruncationError', () => {
  // info 测试用例 1: SyntaxError + 截断特征 + 足够长文本
  it('SyntaxError + 截断特征 + 长文本返回 true', () => {
    const error = new SyntaxError('Unexpected end of JSON input');
    const longText = 'x'.repeat(600);
    expect(isClaudeCodeTruncationError(error, longText)).toBe(true);
  });

  // info 测试用例 2: 非语法错误返回 false
  it('TypeError 返回 false', () => {
    const error = new TypeError('Cannot read property');
    expect(isClaudeCodeTruncationError(error, 'x'.repeat(600))).toBe(false);
  });

  // info 测试用例 3: 文本过短返回 false
  it('文本过短返回 false', () => {
    const error = new SyntaxError('Unexpected end of JSON input');
    expect(isClaudeCodeTruncationError(error, 'short')).toBe(false);
  });

  // info 测试用例 4: 错误消息不含截断特征返回 false
  it('非截断相关 SyntaxError 返回 false', () => {
    const error = new SyntaxError('Unexpected token in JSON');
    expect(isClaudeCodeTruncationError(error, 'x'.repeat(600))).toBe(false);
  });
});

// info AC-04: isSubagentToolName 子代理判断
describe('isSubagentToolName', () => {
  it('Task 返回 true', () => {
    expect(isSubagentToolName('Task')).toBe(true);
  });

  it('Agent 返回 true', () => {
    expect(isSubagentToolName('Agent')).toBe(true);
  });

  it('Bash 返回 false', () => {
    expect(isSubagentToolName('Bash')).toBe(false);
  });
});

// info AC-05: ClaudeCodeStreamAdapter 生命周期方法
describe('ClaudeCodeStreamAdapter 生命周期', () => {
  // info 测试用例 1: reset 清理状态
  it('reset 清理 accumulatedText 和 lastSessionId', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    // info 先通过 processMessage 处理一些消息
    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 验证 lastSessionId 已设置
    expect(adapter.getLastSessionId()).toBe('session-123');
    expect(adapter.getAccumulatedText().length).toBeGreaterThanOrEqual(0);

    // info reset 后清理
    adapter.reset();
    expect(adapter.getLastSessionId()).toBeUndefined();
    expect(adapter.getAccumulatedText()).toBe('');
  });

  // info 测试用例 2: handleTruncationError 非截断错误返回 false
  it('handleTruncationError 非截断错误返回 false', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const error = new TypeError('Network error');
    const chunks: unknown[] = [];

    const handled = adapter.handleTruncationError(error, (chunk) => {
      chunks.push(chunk);
    });

    expect(handled).toBe(false);
    expect(chunks.length).toBe(0);
  });

  // info 测试用例 3: handleTruncationError 截断错误返回 true 并发送 finish
  it('handleTruncationError 截断错误返回 true 并发送 length finish', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    // info 先累积足够长的文本
    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: 'x'.repeat(600) }],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const error = new SyntaxError('Unexpected end of JSON input');
    const chunks: unknown[] = [];

    const handled = adapter.handleTruncationError(error, (chunk) => {
      chunks.push(chunk);
    });

    expect(handled).toBe(true);
    // info 应该至少有一个 finish chunk
    const finishChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'finish',
    );
    expect(finishChunk).toBeDefined();
    expect((finishChunk as { finishReason?: string }).finishReason).toBe('length');
  });
});
