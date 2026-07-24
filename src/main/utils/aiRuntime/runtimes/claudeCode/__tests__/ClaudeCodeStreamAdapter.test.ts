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
  convertSdkStreamToChunks,
} from '../ClaudeCodeStreamAdapter';
import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk';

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

// info AC-06: task_event 消息处理
describe('ClaudeCodeStreamAdapter task_event 处理', () => {
  // info 测试用例 1: task_started 事件
  it('task_started 发送 task-started 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_started',
        taskId: 'task-1',
        taskName: '分析代码',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-started',
    ) as { data?: { taskId: string; taskName: string } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.taskId).toBe('task-1');
  });

  // info 测试用例 2: task_progress 事件
  it('task_progress 发送 task-progress 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_progress',
        taskId: 'task-1',
        progress: 50,
        total: 100,
        status: 'running',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-progress',
    ) as { data?: { progress: number; total: number } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.progress).toBe(50);
  });

  // info 测试用例 3: task_completed 事件
  it('task_completed 发送 task-completed 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_completed',
        taskId: 'task-1',
        taskName: '分析代码',
        result: '分析完成',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-completed',
    ) as { data?: { taskId: string; result: string } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.taskId).toBe('task-1');
  });
});

// info AC-07: thinking_tokens 事件处理
describe('ClaudeCodeStreamAdapter thinking_tokens 处理', () => {
  // info 测试用例 1: type=thinking_tokens 事件
  it('thinking_tokens 发送 thinking 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'thinking_tokens',
        tokens: 42,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'thinking',
    ) as { data?: { tokens: number } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.tokens).toBe(42);
  });

  // info 测试用例 2: subtype=thinking_tokens 事件
  it('subtype=thinking_tokens 同样发送 thinking 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'thinking_tokens',
        thinking_tokens: { budget: 100, used: 50, estimated: 75 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const thinkingChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'thinking',
    );
    expect(thinkingChunk).toBeDefined();
  });
});

// info AC-08: 系统消息处理（compact_boundary / steer_boundary / progress）
describe('ClaudeCodeStreamAdapter 系统消息处理', () => {
  // info 测试用例 1: compact_boundary 事件
  it('compact_boundary 发送 context-compacted 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'compact_boundary',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'context-compacted',
    );
    expect(statusChunk).toBeDefined();
  });

  // info 测试用例 2: steer_boundary 事件
  it('steer_boundary 发送 steer-boundary 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'steer_boundary',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'steer-boundary',
    );
    expect(statusChunk).toBeDefined();
  });

  // info 测试用例 3: progress 事件
  it('progress 事件发送 progress 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'progress',
        progress: 30,
        total: 100,
        description: '正在处理...',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'progress',
    ) as { data?: { progress: number; description: string } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.progress).toBe(30);
  });

  // info 测试用例 4: init 子类型不发送 chunk
  it('init 子类型不发送 chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'init',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    expect(chunks.length).toBe(0);
  });
});

// info AC-09: tool_result 变体处理
describe('ClaudeCodeStreamAdapter tool_result 变体处理', () => {
  // info 测试用例 1: MCP 工具结果
  it('mcp_tool_result 发送 tool-result chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'filesystem',
        tool_name: 'read_file',
        content: [{ type: 'text', text: 'file content' }],
        is_error: false,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolResult = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-result',
    ) as { toolName?: string; result?: string } | undefined;
    expect(toolResult).toBeDefined();
    expect(toolResult?.toolName).toContain('mcp__');
  });

  // info 测试用例 2: 网页搜索工具结果
  it('web_search_tool_result 发送 tool-result chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'web_search_tool_result',
        query: 'test query',
        results: [
          { title: 'Result 1', url: 'https://example.com', snippet: 'Snippet 1' },
        ],
        total_results: 1,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolResult = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-result',
    ) as { toolName?: string; result?: string } | undefined;
    expect(toolResult).toBeDefined();
    expect(toolResult?.toolName).toBe('web_search');
  });

  // info 测试用例 3: 标准 tool_result 变体
  it('tool_result 变体正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'tool_result',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_123',
            content: [{ type: 'text', text: 'tool output' }],
            is_error: false,
          },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolResult = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-result',
    );
    expect(toolResult).toBeDefined();
  });
});

// info AC-10: 未知消息类型静默忽略
describe('ClaudeCodeStreamAdapter 未知消息类型', () => {
  // info 测试用例 1: 完全未知类型不发送 chunk
  it('未知类型不发送 chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'unknown_event_type',
        data: 'test',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    expect(chunks.length).toBe(0);
  });
});

// info AC-11: processPartialMessage stream_event 处理
describe('ClaudeCodeStreamAdapter processPartialMessage', () => {
  // info 测试用例 1: content_block_start 发送 text-start
  it('content_block_start 发送 text-start', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const textStart = chunks.find(
      (c) => (c as { type?: string }).type === 'text-start',
    );
    expect(textStart).toBeDefined();
  });

  // info 测试用例 2: content_block_delta（text_delta）发送 text-delta
  it('content_block_delta text 发送 text-delta', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: 'Hello' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    ) as { delta?: string } | undefined;
    expect(textDelta).toBeDefined();
    expect(textDelta?.delta).toBe('Hello');
  });

  // info 测试用例 3: content_block_delta（thinking_delta）发送 reasoning-delta
  it('content_block_delta thinking 发送 reasoning-delta', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: '思考过程...' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const reasoningDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'reasoning-delta',
    ) as { delta?: string } | undefined;
    expect(reasoningDelta).toBeDefined();
    expect(reasoningDelta?.delta).toBe('思考过程...');
  });

  // info 测试用例 4: content_block_stop 发送 text-end（关闭文本块）
  it('content_block_stop 发送 text-end', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 先发送 text-start 确保 isInText 为 true
    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'text', text: '' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_stop',
          index: 0,
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info content_block_stop 发送 text-end（不是 text-stop）
    const textEnd = chunks.find(
      (c) => (c as { type?: string }).type === 'text-end',
    );
    expect(textEnd).toBeDefined();
  });

  // info 测试用例 5: message_delta 关闭活动块（不发送 finish）
  it('message_delta 关闭活动块', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info message_delta 仅关闭活动块，不发送 finish chunk
    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn', stop_sequence: null },
          context_management: null,
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info message_delta 不发送 finish chunk，因为 finish 由 result 消息处理
    const finishChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'finish',
    );
    expect(finishChunk).toBeUndefined();
  });

  // info 测试用例 6: input_json_delta 发送 tool-call-delta
  it('input_json_delta 发送 tool-call-delta', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: '{"key": "value"}' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolCallDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-call-delta',
    );
    expect(toolCallDelta).toBeDefined();
  });
});

// info AC-12: processResultMessage 非 success 分支
describe('ClaudeCodeStreamAdapter processResultMessage 非 success', () => {
  // info 测试用例 1: error 子类型发送 error chunk
  it('error 子类型发送 error chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'result',
        subtype: 'error',
        error: { message: '执行失败', code: 500 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const errorChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'error',
    );
    expect(errorChunk).toBeDefined();
  });

  // info 测试用例 2: 无 subtype 的 result 发送 error chunk（走 else 分支）
  it('无 subtype 的 result 发送 error chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'result',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 无 subtype 走 else 分支，发送 error chunk + 可能关闭块
    const errorChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'error',
    );
    expect(errorChunk).toBeDefined();
  });
});

// info AC-13: processToolUseSummary 处理
describe('ClaudeCodeStreamAdapter processToolUseSummary', () => {
  // info 测试用例 1: tool_use_summary 消息发送 tool-result chunk
  it('tool_use_summary 发送 tool-result chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'tool_use_summary',
        tool_use_id: 'toolu_123',
        tool_name: 'Bash',
        tool_input: { command: 'ls' },
        tool_result: { exit_code: 0, stdout: 'file1.txt' },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolResult = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-result',
    );
    expect(toolResult).toBeDefined();
  });
});

// info AC-14: convertClaudeCodeUsage reasoning_tokens
describe('convertClaudeCodeUsage reasoning_tokens', () => {
  // info 测试用例 1: 包含 reasoning_tokens
  it('提取 reasoning_tokens', () => {
    const usage = convertClaudeCodeUsage({
      input_tokens: 100,
      output_tokens: 50,
      reasoning_tokens: 20,
    });

    expect(usage.reasoningTokens).toBe(20);
  });

  // info 测试用例 2: 缺失 reasoning_tokens 补零
  it('缺失 reasoning_tokens 补零', () => {
    const usage = convertClaudeCodeUsage({
      input_tokens: 100,
      output_tokens: 50,
    });

    expect(usage.reasoningTokens).toBe(0);
  });
});

// info AC-15: mapClaudeCodeFinishReason stop_sequence
describe('mapClaudeCodeFinishReason stop_sequence', () => {
  // info 测试用例 1: stop_sequence 映射为 stop
  it('stop_sequence 映射为 stop', () => {
    // info 函数签名: mapClaudeCodeFinishReason(subtype?, stopReason?)
    const result = mapClaudeCodeFinishReason('success', 'stop_sequence');

    expect(result).toBe('stop');
  });
});

// info AC-16: convertSdkStreamToChunks 流式迭代器
describe('convertSdkStreamToChunks 流式迭代器', () => {
  // info 测试用例 1: 空流返回空迭代
  it('空流返回空迭代', async () => {
    async function* emptyStream() {
      // info 空迭代器
    }

    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    for await (const chunk of convertSdkStreamToChunks(emptyStream(), adapter)) {
      chunks.push(chunk);
    }

    expect(chunks.length).toBe(0);
  });

  // info 测试用例 2: 单条消息转换
  it('单条消息转换', async () => {
    async function* singleMessageStream() {
      yield {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        usage: { input_tokens: 10, output_tokens: 20 },
      } as unknown as SDKMessage;
    }

    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    for await (const chunk of convertSdkStreamToChunks(singleMessageStream(), adapter)) {
      chunks.push(chunk);
    }

    expect(chunks.length).toBeGreaterThan(0);
    // info 最后应收到 finish chunk
    const finishChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'finish',
    ) as { finishReason?: string } | undefined;
    expect(finishChunk).toBeDefined();
    expect(finishChunk?.finishReason).toBe('stop');
  });

  // info 测试用例 3: 多条消息转换
  it('多条消息转换', async () => {
    async function* multiMessageStream() {
      yield {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      } as unknown as SDKMessage;
      yield {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Hello' } },
      } as unknown as SDKMessage;
      yield {
        type: 'stream_event',
        event: { type: 'content_block_stop', index: 0 },
      } as unknown as SDKMessage;
      yield {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        usage: { input_tokens: 10, output_tokens: 20 },
      } as unknown as SDKMessage;
    }

    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    for await (const chunk of convertSdkStreamToChunks(multiMessageStream(), adapter)) {
      chunks.push(chunk);
    }

    // info 应收到 text-start, text-delta, text-end, message-metadata, finish
    expect(chunks.length).toBeGreaterThanOrEqual(4);
  });

  // info 测试用例 4: finally 块调用 adapter.reset()
  it('finally 块调用 adapter.reset()', async () => {
    async function* throwingStream() {
      yield {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      } as unknown as SDKMessage;
      throw new Error('stream error');
    }

    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    try {
      for await (const _chunk of convertSdkStreamToChunks(throwingStream(), adapter)) {
        // info 消费流
      }
    } catch {
      // info 预期异常
    }

    // info reset 后 lastSessionId 应为 undefined
    expect(adapter.getLastSessionId()).toBeUndefined();
  });
});

// info AC-17: updateChunkCallback 更新回调
describe('ClaudeCodeStreamAdapter updateChunkCallback', () => {
  // info 测试用例 1: updateChunkCallback 不抛出异常
  it('updateChunkCallback 不抛出异常', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    expect(() => adapter.updateChunkCallback(jest.fn())).not.toThrow();
  });
});

// info AC-18: 边缘场景测试
describe('ClaudeCodeStreamAdapter 边缘场景', () => {
  // ──────────────────────────────────────────────
  // info 大尺寸工具输入处理
  // ──────────────────────────────────────────────

  // info 测试用例 1: 工具调用输入大于 100KB 但小于 1MB 限制时正常处理
  it('大尺寸工具输入（>100KB）正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 生成 200KB 的输入数据
    const largeInput = { data: 'x'.repeat(200 * 1024) };

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_large',
              name: 'Bash',
              input: largeInput,
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应正常生成 tool-call-begin 块，而非 error 块
    const toolCallBegin = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-call-begin',
    ) as { toolName?: string } | undefined;
    expect(toolCallBegin).toBeDefined();
    expect(toolCallBegin?.toolName).toBe('Bash');

    // info 不应产生错误块
    const errorChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'error',
    );
    expect(errorChunk).toBeUndefined();
  });

  // info 测试用例 2: 工具调用输入超过 1MB 限制时触发错误
  it('超大工具输入（>1MB）触发错误', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 生成超过 1MB 的输入数据
    const oversizedInput = { data: 'x'.repeat(2 * 1024 * 1024) };

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_oversized',
              name: 'Bash',
              input: oversizedInput,
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应发送 error 块而非 tool-call-begin 块
    const errorChunk = chunks.find(
      (c) => (c as { type?: string }).type === 'error',
    ) as { error?: { name: string } } | undefined;
    expect(errorChunk).toBeDefined();
    expect(errorChunk?.error?.name).toBe('ToolInputTooLarge');

    // info 不应产生 tool-call-begin 块
    const toolCallBegin = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-call-begin',
    );
    expect(toolCallBegin).toBeUndefined();
  });

  // info 测试用例 3: 工具调用返回超大结果（>1MB）正常处理
  it('超大工具结果（>1MB）正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 生成超过 1MB 的工具结果文本
    const largeResult = 'x'.repeat(2 * 1024 * 1024);

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'filesystem',
        tool_name: 'read_file',
        content: [{ type: 'text', text: largeResult }],
        is_error: false,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应正常生成 tool-result 块
    const toolResult = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-result',
    ) as { result?: string } | undefined;
    expect(toolResult).toBeDefined();
    // info 验证结果未被截断
    expect(toolResult?.result?.length).toBe(largeResult.length);
  });

  // ──────────────────────────────────────────────
  // info 异常消息类型处理
  // ──────────────────────────────────────────────

  // info 测试用例 4: 未知消息类型不会导致流中断，后续消息仍然正常处理
  it('未知消息类型不会导致流中断', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 先发送未知消息类型
    adapter.processMessage(
      {
        type: 'completely_unknown_type',
        data: 'test',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 再发送正常消息
    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'text_delta', text: '后续消息正常处理' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 未知消息不应产生 chunk
    // info 正常消息应产生 text-delta 块
    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    ) as { delta?: string } | undefined;
    expect(textDelta).toBeDefined();
    expect(textDelta?.delta).toBe('后续消息正常处理');
  });

  // info 测试用例 5: null/undefined 消息块不会导致适配器永久崩溃
  it('null/undefined 消息块不会导致适配器永久崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 尝试发送 null 消息，捕获可能的异常
    try {
      adapter.processMessage(
        null as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    } catch {
      // info 即使抛出异常，适配器仍可继续使用
    }

    // info 尝试发送 undefined 消息
    try {
      adapter.processMessage(
        undefined as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    } catch {
      // info 即使抛出异常，适配器仍可继续使用
    }

    // info 验证适配器仍可正常处理后续消息
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '恢复后正常' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    );
    expect(textDelta).toBeDefined();
  });

  // info 测试用例 6: 缺少 type 字段的消息不会导致崩溃
  it('缺少 type 字段的消息不会导致崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 发送空对象消息（无 type 字段，走 default 分支）
    expect(() => {
      adapter.processMessage(
        {} as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }).not.toThrow();

    // info 不应产生任何 chunk
    expect(chunks.length).toBe(0);
  });

  // ──────────────────────────────────────────────
  // info 并发消息处理
  // ──────────────────────────────────────────────

  // info 测试用例 7: 快速连续的消息块不会导致状态混乱
  it('快速连续的消息块不会导致状态混乱', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 快速连续发送多个流式事件
    // 使用 as 类型断言，因为测试数据是 SDK 流式事件的简化表示
    const messages: Parameters<ClaudeCodeStreamAdapter['processMessage']>[0][] = [
      {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } as unknown as Record<string, unknown> },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'A' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'B' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'C' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      {
        type: 'stream_event',
        event: { type: 'content_block_stop', index: 0 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
    ];

    for (const msg of messages) {
      adapter.processMessage(
        msg as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }

    // info 验证文本块起始和结束状态正确
    const textStarts = chunks.filter((c) => (c as { type?: string }).type === 'text-start');
    const textEnds = chunks.filter((c) => (c as { type?: string }).type === 'text-end');
    const textDeltas = chunks.filter((c) => (c as { type?: string }).type === 'text-delta');

    // info 应只有一个 text-start 和一个 text-end
    expect(textStarts.length).toBe(1);
    expect(textEnds.length).toBe(1);
    // info 应有 3 个 text-delta
    expect(textDeltas.length).toBe(3);
    // info 验证累积文本
    const allText = textDeltas.map((c) => (c as { delta?: string }).delta).join('');
    expect(allText).toBe('ABC');
  });

  // info 测试用例 8: 未 start 先 delta 不会导致崩溃
  it('未 start 先 delta 不会导致崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 在没有 text-start 的情况下发送 text-delta
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '孤儿 delta' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 不应抛出异常
    expect(() => {
      adapter.processMessage(
        {
          type: 'stream_event',
          event: { type: 'content_block_stop', index: 0 },
        } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }).not.toThrow();

    // info 处于非文本状态时，content_block_stop 不会发送 text-end
    const textEnd = chunks.find((c) => (c as { type?: string }).type === 'text-end');
    expect(textEnd).toBeUndefined();
  });

  // info 测试用例 9: 重复的 content_block_stop 不会导致崩溃
  it('重复的 content_block_stop 不会导致崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 先正常开始文本块
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 连续发送两次 content_block_stop
    for (let i = 0; i < 2; i++) {
      adapter.processMessage(
        {
          type: 'stream_event',
          event: { type: 'content_block_stop', index: 0 },
        } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }

    // info 第一次 stop 发送 text-end，第二次 stop 不发送（因 isInText 已为 false）
    const textEnds = chunks.filter((c) => (c as { type?: string }).type === 'text-end');
    expect(textEnds.length).toBe(1);
  });

  // ──────────────────────────────────────────────
  // info 空内容处理
  // ──────────────────────────────────────────────

  // info 测试用例 10: 文本内容为空字符串时的处理
  it('文本内容为空字符串时正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 发送空文本内容
    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: '' }],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应生成 text-start 和 text-end，但不应有 text-delta
    const textStart = chunks.find((c) => (c as { type?: string }).type === 'text-start');
    const textEnd = chunks.find((c) => (c as { type?: string }).type === 'text-end');
    const textDelta = chunks.find((c) => (c as { type?: string }).type === 'text-delta');

    expect(textStart).toBeDefined();
    expect(textEnd).toBeDefined();
    // info 空文本不应产生 text-delta
    expect(textDelta).toBeUndefined();
  });

  // info 测试用例 11: 工具调用参数为空对象时的处理
  it('工具调用参数为空对象时正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_empty',
              name: 'Bash',
              input: {},
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应生成 tool-call-begin 块，args 应为 '{}'
    const toolCallBegin = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-call-begin',
    ) as { args?: string } | undefined;
    expect(toolCallBegin).toBeDefined();
    expect(toolCallBegin?.args).toBe('{}');
  });

  // info 测试用例 12: 图片内容为 null 时的处理
  it('图片内容为 null 时不会导致崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 发送包含 null image 的用户消息
    expect(() => {
      adapter.processMessage(
        {
          type: 'user',
          content: [
            { type: 'text', text: '描述这张图片' },
            { type: 'image', data: null },
          ],
        } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }).not.toThrow();

    // info 文本部分应正常处理
    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    );
    expect(textDelta).toBeDefined();
  });

  // info 测试用例 13: 工具调用输入为 null 时不会导致崩溃
  it('工具调用输入为 null 时不会导致崩溃', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    expect(() => {
      adapter.processMessage(
        {
          type: 'assistant',
          message: {
            content: [
              {
                type: 'tool_use',
                id: 'toolu_null',
                name: 'Bash',
                input: null,
              },
            ],
          },
        } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }).not.toThrow();

    // info JSON.stringify(null) 返回 'null'，不应崩溃
    const toolCallBegin = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-call-begin',
    ) as { args?: string } | undefined;
    expect(toolCallBegin).toBeDefined();
    expect(toolCallBegin?.args).toBe('null');
  });

  // ──────────────────────────────────────────────
  // info 消息边界（块边界截断）
  // ──────────────────────────────────────────────

  // info 测试用例 14: 文本块在 content_block_start 后没有对应的 content_block_stop
  // info 通过 result 消息关闭活动块
  it('文本块缺少 content_block_stop 时 result 消息关闭块', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 发送 content_block_start 开始文本块
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 发送 text_delta
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '部分文本' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 没有 content_block_stop，直接发送 result 消息（应关闭活动块）
    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        usage: { input_tokens: 10, output_tokens: 5 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info result 应关闭活动文本块并发送 text-end
    const textEnd = chunks.find((c) => (c as { type?: string }).type === 'text-end');
    expect(textEnd).toBeDefined();

    // info 应收到 finish chunk
    const finish = chunks.find((c) => (c as { type?: string }).type === 'finish');
    expect(finish).toBeDefined();
  });

  // info 测试用例 15: 推理块在 content_block_start 后没有对应的 content_block_stop
  it('推理块缺少 content_block_stop 时 result 消息关闭块', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 发送 content_block_start 开始推理块（无 signature_delta 标记结束）
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 发送 thinking_delta
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: '思考中...' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 没有 content_block_stop，直接发送 result 消息（应关闭推理块）
    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        usage: { input_tokens: 10, output_tokens: 5 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info result 应关闭推理块并发送 reasoning-end
    const reasoningEnd = chunks.find((c) => (c as { type?: string }).type === 'reasoning-end');
    expect(reasoningEnd).toBeDefined();
  });

  // info 测试用例 16: 文本块缺少 content_block_stop 时 message_delta 关闭块
  it('文本块缺少 content_block_stop 时 message_delta 关闭块', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    // info 先发送 text-start
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 发送 text_delta
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '一些文本' } },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 没有 content_block_stop，直接发送 message_delta（应关闭活动块）
    adapter.processMessage(
      {
        type: 'stream_event',
        event: { type: 'message_delta', delta: { stop_reason: 'tool_use', stop_sequence: null }, context_management: null },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info message_delta 应关闭文本块
    const textEnd = chunks.find((c) => (c as { type?: string }).type === 'text-end');
    expect(textEnd).toBeDefined();
  });
});
