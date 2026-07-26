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
  normalizeMcpContentBlock,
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
  // info 测试用例 1: MCP 工具结果输出 tool-output-available
  it('mcp_tool_result 发送 tool-output-available chunk', () => {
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

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { toolCallId?: string; output?: unknown; providerMetadata?: Record<string, unknown> } | undefined;
    expect(toolOutput).toBeDefined();
    // info providerMetadata 应包含 claude-code 命名空间及服务器名称
    expect(toolOutput?.providerMetadata?.['claude-code']).toBeDefined();
    expect((toolOutput?.providerMetadata?.['claude-code'] as Record<string, unknown>)?.serverName).toBe('filesystem');
  });

  // info 测试用例 2: 网页搜索工具结果输出 tool-output-available
  it('web_search_tool_result 发送 tool-output-available chunk', () => {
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

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { toolCallId?: string; output?: string } | undefined;
    expect(toolOutput).toBeDefined();
    // info output 为结构化 JSON 字符串
    expect(typeof toolOutput?.output).toBe('string');
    const parsed = JSON.parse(toolOutput?.output ?? '{}');
    expect(parsed.query).toBe('test query');
    expect(parsed.results.length).toBe(1);
  });

  // info 测试用例 3: 标准 tool_result 变体输出 tool-output-available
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

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { toolCallId?: string; output?: unknown } | undefined;
    expect(toolOutput).toBeDefined();
    expect(toolOutput?.toolCallId).toBe('toolu_123');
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

    // info 应正常生成 tool-output-available 块
    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { output?: unknown } | undefined;
    expect(toolOutput).toBeDefined();
    // info 验证结果文本完整保留（normalizeToolResult 将纯文本数组提取合并后返回字符串）
    const outputText = typeof toolOutput?.output === 'string' ? toolOutput.output : String(toolOutput?.output);
    expect(outputText.length).toBe(largeResult.length);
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

// info AC-19: normalizeToolResult 统一标准化适配器
describe('ClaudeCodeStreamAdapter normalizeToolResult 标准化适配器', () => {
  // info 测试用例 1: 纯文本字符串返回 text 类型
  it('纯文本字符串返回 text 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult('hello world');

    expect(result.type).toBe('text');
    expect(result.content).toBe('hello world');
    expect(result.isError).toBe(false);
  });

  // info 测试用例 2: JSON 字符串返回 structured 类型
  it('JSON 字符串返回 structured 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult('{"key":"value"}');

    expect(result.type).toBe('structured');
    expect(result.isError).toBe(false);
    // info content 为 JSON 字符串
    const parsed = JSON.parse(result.content);
    expect(parsed.key).toBe('value');
  });

  // info 测试用例 3: 文本块数组提取合并后返回 text 类型
  it('文本块数组合并后返回 text 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult([
      { type: 'text', text: '第一行' },
      { type: 'text', text: '第二行' },
    ]);

    expect(result.type).toBe('text');
    expect(result.content).toBe('第一行\n第二行');
    expect(result.isError).toBe(false);
  });

  // info 测试用例 4: 含非文本块的数组返回 structured 类型
  it('含非文本块的数组返回 structured 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult([
      { type: 'text', text: '描述' },
      { type: 'image', source: { type: 'base64', data: 'abc', media_type: 'image/png' } },
    ]);

    expect(result.type).toBe('structured');
    expect(result.isError).toBe(false);
    // info content 为 JSON 字符串，包含原始块
    const parsed = JSON.parse(result.content);
    expect(Array.isArray(parsed)).toBe(true);
    expect(parsed.length).toBe(2);
  });

  // info 测试用例 5: 含 error 类型内容返回 error 类型
  it('type 以 _error 结尾的对象返回 error 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult({
      type: 'resource_error',
      message: '资源加载失败',
    });

    expect(result.type).toBe('error');
    expect(result.isError).toBe(true);
    const parsed = JSON.parse(result.content);
    expect(parsed.message).toBe('资源加载失败');
  });

  // info 测试用例 6: 普通对象返回 structured 类型
  it('普通对象返回 structured 类型', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult({ key: 'value', count: 42 });

    expect(result.type).toBe('structured');
    expect(result.isError).toBe(false);
    const parsed = JSON.parse(result.content);
    expect(parsed.key).toBe('value');
    expect(parsed.count).toBe(42);
  });

  // info 测试用例 7: null 返回 text 类型空字符串
  it('null 返回 text 类型空字符串', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult(null);

    expect(result.type).toBe('text');
    expect(result.content).toBe('');
    expect(result.isError).toBe(false);
  });

  // info 测试用例 8: 空数组返回 text 类型空字符串
  it('空数组返回 text 类型空字符串', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    const result = adapter.normalizeToolResult([]);

    expect(result.type).toBe('text');
    expect(result.content).toBe('');
    expect(result.isError).toBe(false);
  });
});

// info AC-20: tool_result 错误场景标准化处理
describe('ClaudeCodeStreamAdapter 工具结果错误场景', () => {
  // info 测试用例 1: tool_result is_error=true 输出 tool-output-error
  it('tool_result is_error=true 输出 tool-output-error chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'tool_result',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_err_1',
            content: [{ type: 'text', text: '命令执行失败' }],
            is_error: true,
          },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const errorOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-error',
    ) as { toolCallId?: string; errorText?: string } | undefined;
    expect(errorOutput).toBeDefined();
    expect(errorOutput?.toolCallId).toBe('toolu_err_1');
    expect(errorOutput?.errorText).toContain('命令执行失败');
  });

  // info 测试用例 2: mcp_tool_result is_error=true 输出 tool-output-error
  it('mcp_tool_result is_error=true 输出 tool-output-error chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'filesystem',
        tool_name: 'write_file',
        content: [{ type: 'text', text: '权限不足' }],
        is_error: true,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const errorOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-error',
    ) as { toolCallId?: string; errorText?: string } | undefined;
    expect(errorOutput).toBeDefined();
    expect(errorOutput?.errorText).toContain('权限不足');
  });

  // info 测试用例 3: tool_result 内容块 type 以 _error 结尾输出 tool-output-error
  it('tool_result 内容 type 以 _error 结尾输出 tool-output-error', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'tool_result',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_err_2',
            content: { type: 'resource_error', message: '资源不存在' },
          },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const errorOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-error',
    );
    expect(errorOutput).toBeDefined();
  });
});

// info AC-21: MCP 工具结果非文本内容规范化
describe('ClaudeCodeStreamAdapter MCP 非文本内容规范化', () => {
  // info 测试用例 1: MCP 图片内容输出 tool-output-available 结构化内容
  it('mcp_tool_result 含图片块输出结构化内容', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'screenshot',
        tool_name: 'capture',
        content: [
          { type: 'text', text: '截图结果' },
          {
            type: 'image',
            source: {
              type: 'base64',
              data: 'iVBORw0KGgo=',
              media_type: 'image/png',
            },
          },
        ],
        is_error: false,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { output?: unknown; providerMetadata?: Record<string, unknown> } | undefined;
    expect(toolOutput).toBeDefined();
    // info 输出应为字符串（结构化 JSON）
    expect(typeof toolOutput?.output).toBe('string');
    // info providerMetadata 应包含服务器名称
    const meta = toolOutput?.providerMetadata?.['claude-code'] as Record<string, unknown> | undefined;
    expect(meta?.serverName).toBe('screenshot');
  });

  // info 测试用例 2: MCP resource 块含 blob 输出结构化内容
  it('mcp_tool_result 含 resource blob 输出结构化内容', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'filesystem',
        tool_name: 'read_resource',
        content: [
          {
            type: 'resource',
            resource: {
              uri: 'file:///test.txt',
              mimeType: 'text/plain',
              blob: 'dGVzdCBjb250ZW50',
            },
          },
        ],
        is_error: false,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    );
    expect(toolOutput).toBeDefined();
    expect(typeof (toolOutput as { output?: unknown })?.output).toBe('string');
  });
});

// info AC-22: web_search_tool_result 结构化输出
describe('ClaudeCodeStreamAdapter web_search_tool_result 结构化输出', () => {
  // info 测试用例 1: 搜索结果转换为结构化 JSON 字符串
  it('web_search_tool_result 输出结构化 JSON 字符串', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'web_search_tool_result',
        tool_use_id: 'toolu_search_1',
        query: 'TypeScript 教程',
        results: [
          { title: '结果1', url: 'https://example.com/1', snippet: '片段1' },
          { title: '结果2', url: 'https://example.com/2', snippet: '片段2' },
        ],
        total_results: 2,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { toolCallId?: string; output?: unknown } | undefined;
    expect(toolOutput).toBeDefined();
    expect(toolOutput?.toolCallId).toBe('toolu_search_1');
    // info output 为 JSON 字符串
    expect(typeof toolOutput?.output).toBe('string');
    const parsed = JSON.parse(toolOutput?.output as string);
    expect(parsed.query).toBe('TypeScript 教程');
    expect(parsed.results.length).toBe(2);
    expect(parsed.results[0].title).toBe('结果1');
    expect(parsed.totalResults).toBe(2);
  });

  // info 测试用例 2: web_search 使用 content 字段（SDK 标准格式）
  it('web_search_tool_result 使用 content 字段', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'web_search_tool_result',
        tool_use_id: 'toolu_search_2',
        content: [{ type: 'text', text: '搜索完成' }],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { output?: unknown } | undefined;
    expect(toolOutput).toBeDefined();
    expect(typeof toolOutput?.output).toBe('string');
  });
});

// info AC-23: task_updated 事件完整处理
describe('ClaudeCodeStreamAdapter task_updated 事件处理', () => {
  // info 测试用例 1: task_updated 输出 task-updated 状态
  it('task_updated 发送 task-updated 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_updated',
        taskId: 'task-update-1',
        taskName: '代码审查',
        patch: {
          status: 'running',
          description: '正在审查模块 A',
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-updated',
    ) as { data?: { taskId: string; event: string; status: string; description: string } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.taskId).toBe('task-update-1');
    expect(statusChunk?.data?.event).toBe('updated');
    expect(statusChunk?.data?.status).toBe('in_progress');
    expect(statusChunk?.data?.description).toBe('正在审查模块 A');
  });

  // info 测试用例 2: task_updated 含 error 字段
  it('task_updated 含 error patch 字段', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_updated',
        taskId: 'task-update-2',
        taskName: '测试任务',
        patch: {
          status: 'failed',
          description: '测试失败',
          error: '断言错误：期望 true 实际 false',
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-updated',
    ) as { data?: { status: string; error: string } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.status).toBe('error');
    expect(statusChunk?.data?.error).toBe('断言错误：期望 true 实际 false');
  });
});

// info AC-24: task_notification 事件完整处理
describe('ClaudeCodeStreamAdapter task_notification 事件处理', () => {
  // info 测试用例 1: task_notification 输出 task-notification 状态
  it('task_notification 发送 task-notification 状态', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_notification',
        taskId: 'task-notify-1',
        taskName: '构建任务',
        status: 'completed',
        summary: '构建成功完成',
        outputFile: '/dist/build.log',
        usage: { total_tokens: 5000, tool_uses: 12, duration_ms: 30000 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-notification',
    ) as { data?: { taskId: string; event: string; status: string; summary: string; outputFile: string; usage: Record<string, unknown> } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.taskId).toBe('task-notify-1');
    expect(statusChunk?.data?.event).toBe('notification');
    expect(statusChunk?.data?.status).toBe('completed');
    expect(statusChunk?.data?.summary).toBe('构建成功完成');
    expect(statusChunk?.data?.outputFile).toBe('/dist/build.log');
    expect(statusChunk?.data?.usage?.totalTokens).toBe(5000);
    expect(statusChunk?.data?.usage?.toolUses).toBe(12);
    expect(statusChunk?.data?.usage?.durationMs).toBe(30000);
  });

  // info 测试用例 2: task_notification 含 skipTranscript
  it('task_notification 含 skipTranscript 字段', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_notification',
        taskId: 'task-notify-2',
        taskName: '后台任务',
        status: 'running',
        summary: '后台处理中',
        skipTranscript: true,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-notification',
    ) as { data?: { skipTranscript: boolean } } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.skipTranscript).toBe(true);
  });
});

// info AC-25: task 事件完整字段映射
describe('ClaudeCodeStreamAdapter task 事件完整字段映射', () => {
  // info 测试用例 1: task_started 完整字段映射
  it('task_started 映射 subagentType/workflowName/prompt 字段', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_started',
        taskId: 'task-full-1',
        taskName: '完整字段任务',
        description: '执行代码分析',
        subagentType: 'code-reviewer',
        taskType: 'analysis',
        workflowName: 'ci-pipeline',
        prompt: '分析 src 目录的代码质量',
        skipTranscript: false,
        tool_use_id: 'toolu_task_1',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-started',
    ) as { data?: Record<string, unknown> } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.subagentType).toBe('code-reviewer');
    expect(statusChunk?.data?.taskType).toBe('analysis');
    expect(statusChunk?.data?.workflowName).toBe('ci-pipeline');
    expect(statusChunk?.data?.prompt).toBe('分析 src 目录的代码质量');
    expect(statusChunk?.data?.description).toBe('执行代码分析');
    expect(statusChunk?.data?.skipTranscript).toBe(false);
    expect(statusChunk?.data?.toolUseId).toBe('toolu_task_1');
  });

  // info 测试用例 2: task_progress 完整字段映射
  it('task_progress 映射 subagentType/lastToolName/usage 字段', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'task_event',
        subtype: 'task_progress',
        taskId: 'task-full-2',
        taskName: '进度任务',
        progress: 75,
        total: 100,
        status: 'running',
        description: '正在执行步骤 3/4',
        summary: '已完成 75%',
        subagentType: 'builder',
        lastToolName: 'Bash',
        usage: { total_tokens: 3000, tool_uses: 8, duration_ms: 15000 },
        tool_use_id: 'toolu_task_2',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const statusChunk = chunks.find(
      (c) => (c as { type?: string; status?: string }).status === 'task-progress',
    ) as { data?: Record<string, unknown> } | undefined;
    expect(statusChunk).toBeDefined();
    expect(statusChunk?.data?.progress).toBe(75);
    expect(statusChunk?.data?.total).toBe(100);
    expect(statusChunk?.data?.subagentType).toBe('builder');
    expect(statusChunk?.data?.lastToolName).toBe('Bash');
    expect(statusChunk?.data?.summary).toBe('已完成 75%');
    expect(statusChunk?.data?.description).toBe('正在执行步骤 3/4');
    expect((statusChunk?.data?.usage as Record<string, unknown>)?.totalTokens).toBe(3000);
    expect((statusChunk?.data?.usage as Record<string, unknown>)?.toolUses).toBe(8);
    expect((statusChunk?.data?.usage as Record<string, unknown>)?.durationMs).toBe(15000);
    expect(statusChunk?.data?.toolUseId).toBe('toolu_task_2');
  });
});

// info AC-26: M1 JSON responseFormat 处理
describe('ClaudeCodeStreamAdapter JSON responseFormat 处理', () => {
  // info 测试用例 1: JSON 模式下不输出流式文本块
  it('JSON 模式下 assistant 文本块不输出 text-delta', () => {
    const adapter = new ClaudeCodeStreamAdapter({
      sessionId: 'test',
      responseFormat: { type: 'json' },
    });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: '{"key":"value"}' }],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 不应有 text-start/text-delta/text-end（仅累积）
    const textChunks = chunks.filter(
      (c) => typeof (c as { type?: string }).type === 'string'
        && (c as { type: string }).type.startsWith('text-'),
    );
    expect(textChunks.length).toBe(0);
    // info 累积文本应保留
    expect(adapter.getAccumulatedText()).toBe('{"key":"value"}');
  });

  // info 测试用例 2: JSON 模式 + structured_output 一次性输出
  it('JSON 模式 result 消息一次性输出 structured_output', () => {
    const adapter = new ClaudeCodeStreamAdapter({
      sessionId: 'test',
      responseFormat: { type: 'json' },
    });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: '{"partial":' }],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        structured_output: { name: 'test', value: 42 },
        usage: { input_tokens: 10, output_tokens: 5 },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info 应有 text-start / text-delta / text-end（一次性输出 structured_output）
    const textStart = chunks.find((c) => (c as { type?: string }).type === 'text-start');
    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    ) as { delta?: string } | undefined;
    const textEnd = chunks.find((c) => (c as { type?: string }).type === 'text-end');

    expect(textStart).toBeDefined();
    expect(textDelta).toBeDefined();
    // info 内容应为结构化输出的 JSON 字符串
    const parsed = JSON.parse(textDelta?.delta ?? '{}');
    expect(parsed.name).toBe('test');
    expect(parsed.value).toBe(42);
    expect(textEnd).toBeDefined();
  });

  // info 测试用例 3: JSON 模式 + input_json_delta 流式输出后不重复输出
  it('JSON 模式下 input_json_delta 流式输出后 result 不重复输出', () => {
    const adapter = new ClaudeCodeStreamAdapter({
      sessionId: 'test',
      responseFormat: { type: 'json' },
    });
    const chunks: unknown[] = [];

    // info 流式 input_json_delta 输出 JSON 片段
    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: '{"streamed":' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );
    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'input_json_delta', partial_json: 'true}' },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const streamedTextDeltas = chunks.filter(
      (c) => (c as { type?: string }).type === 'text-delta',
    );

    // info result 消息处理
    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
        structured_output: { other: 'data' },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info result 之后不应再产生新的 text-delta（已通过流式输出）
    const finalTextDeltas = chunks.filter(
      (c) => (c as { type?: string }).type === 'text-delta',
    );
    expect(finalTextDeltas.length).toBe(streamedTextDeltas.length);
  });

  // info 测试用例 4: JSON 模式 + 无 structured_output 时回退到累积文本
  it('JSON 模式无 structured_output 时回退到累积文本输出', () => {
    const adapter = new ClaudeCodeStreamAdapter({
      sessionId: 'test',
      responseFormat: { type: 'json' },
    });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [{ type: 'text', text: '{"fallback":true}' }],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    adapter.processMessage(
      {
        type: 'result',
        subtype: 'success',
        session_id: 'session-123',
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const textDelta = chunks.find(
      (c) => (c as { type?: string }).type === 'text-delta',
    ) as { delta?: string } | undefined;
    expect(textDelta).toBeDefined();
    expect(textDelta?.delta).toBe('{"fallback":true}');
  });
});

// info AC-27: M2 providerMetadata 的 sdkBlockType 字段
describe('ClaudeCodeStreamAdapter providerMetadata sdkBlockType 字段', () => {
  // info 测试用例 1: tool_use 块的 state 包含 sdkBlockType
  it('tool_use 块的 ToolState 含 sdkBlockType=tool_use', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_meta_1',
              name: 'Bash',
              input: { command: 'ls' },
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const state = adapter.getToolState('toolu_meta_1');
    expect(state).toBeDefined();
    expect(state?.sdkBlockType).toBe('tool_use');
  });

  // info 测试用例 2: mcp_tool_result 的 providerMetadata 含 sdkBlockType
  it('mcp_tool_result 的 providerMetadata 含 sdkBlockType', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'mcp_tool_result',
        server_name: 'filesystem',
        tool_name: 'read_file',
        content: [{ type: 'text', text: 'content' }],
        is_error: false,
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { providerMetadata?: Record<string, unknown> } | undefined;
    expect(toolOutput).toBeDefined();
    const meta = toolOutput?.providerMetadata?.['claude-code'] as Record<string, unknown> | undefined;
    expect(meta?.sdkBlockType).toBe('mcp_tool_result');
    expect(meta?.toolType).toBe('mcp');
  });

  // info 测试用例 3: 标准 tool_result 的 providerMetadata 含 sdkBlockType
  it('标准 tool_result 的 providerMetadata 含 sdkBlockType', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'tool_result',
        content: [
          {
            type: 'tool_result',
            tool_use_id: 'toolu_meta_2',
            content: [{ type: 'text', text: 'result' }],
            is_error: false,
          },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    const toolOutput = chunks.find(
      (c) => (c as { type?: string }).type === 'tool-output-available',
    ) as { providerMetadata?: Record<string, unknown> } | undefined;
    expect(toolOutput).toBeDefined();
    const meta = toolOutput?.providerMetadata?.['claude-code'] as Record<string, unknown> | undefined;
    expect(meta?.sdkBlockType).toBe('tool_result');
  });

  // info 测试用例 4: MCP 工具名称解析为 mcp 工具类型
  it('mcp__server__tool 工具名称解析 toolType=mcp', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_meta_3',
              name: 'mcp__github__create_issue',
              input: { title: 'test' },
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const state = adapter.getToolState('toolu_meta_3');
    expect(state?.toolType).toBe('mcp');
    expect(state?.serverName).toBe('github');
  });
});

// info AC-28: M3 normalizeMcpContentBlock 规范化
describe('normalizeMcpContentBlock 内容块规范化', () => {
  // info 测试用例 1: 图片块规范化
  it('image 块提取 base64 数据', () => {
    const result = normalizeMcpContentBlock({
      type: 'image',
      source: {
        type: 'base64',
        data: 'iVBORw0KGgo=',
        media_type: 'image/png',
      },
    });

    expect(result.type).toBe('image');
    expect(result.data).toBe('iVBORw0KGgo=');
    expect(result.mimeType).toBe('image/png');
  });

  // info 测试用例 2: 音频块规范化
  it('audio 块提取 base64 数据', () => {
    const result = normalizeMcpContentBlock({
      type: 'audio',
      source: {
        type: 'base64',
        data: 'audioBase64Data',
        media_type: 'audio/mpeg',
      },
    });

    expect(result.type).toBe('audio');
    expect(result.data).toBe('audioBase64Data');
    expect(result.mimeType).toBe('audio/mpeg');
  });

  // info 测试用例 3: resource 块含 blob 规范化
  it('resource 块含 blob 规范化字段', () => {
    const result = normalizeMcpContentBlock({
      type: 'resource',
      resource: {
        uri: 'file:///test.txt',
        mimeType: 'text/plain',
        blob: 'dGVzdA==',
      },
    });

    expect(result.type).toBe('resource');
    const resource = result.resource as Record<string, unknown>;
    expect(resource.uri).toBe('file:///test.txt');
    expect(resource.mimeType).toBe('text/plain');
    expect(resource.blob).toBe('dGVzdA==');
  });

  // info 测试用例 4: text 块原样保留
  it('text 块原样保留', () => {
    const result = normalizeMcpContentBlock({ type: 'text', text: 'hello' });

    expect(result.type).toBe('text');
    expect(result.text).toBe('hello');
  });

  // info 测试用例 5: 非对象值转为文本块
  it('字符串值转为 text 块', () => {
    const result = normalizeMcpContentBlock('plain string');

    expect(result.type).toBe('text');
    expect(result.text).toBe('plain string');
  });

  // info 测试用例 6: 非标准 image 块原样保留
  it('非标准 image 块原样保留', () => {
    const nonStandard = { type: 'image', custom: 'data' };
    const result = normalizeMcpContentBlock(nonStandard);

    expect(result.type).toBe('image');
    expect(result).toBe(nonStandard);
  });
});

// info AC-29: M4 子代理工具父子关系
describe('ClaudeCodeStreamAdapter 子代理工具父子关系', () => {
  // info 测试用例 1: Task 工具登记到 activeTaskTools
  it('Task 工具触发 activeTaskTools 登记', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_task_1',
              name: 'Task',
              input: { description: '执行子任务' },
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const state = adapter.getToolState('toolu_task_1');
    expect(state).toBeDefined();
    expect(state?.toolType).toBe('subagent');
    // info 子代理工具本身不应有 parentToolCallId
    expect(state?.parentToolCallId).toBeUndefined();
    // info 子任务工具调用应可通过父子索引查询到其后续子工具
    const children = adapter.getToolStatesByParent('toolu_task_1');
    expect(Array.isArray(children)).toBe(true);
  });

  // info 测试用例 2: 子代理工具调用后，后续子工具自动关联父 ID
  it('子代理工具内的子工具自动回退填充 parentToolCallId', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    // info 先调用 Task 子代理工具
    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_task_parent',
              name: 'Task',
              input: { description: '父任务' },
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 然后调用普通工具（应自动关联到 Task 作为父）
    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            {
              type: 'tool_use',
              id: 'toolu_child_1',
              name: 'Bash',
              input: { command: 'ls' },
            },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const childState = adapter.getToolState('toolu_child_1');
    expect(childState?.parentToolCallId).toBe('toolu_task_parent');

    // info 父子索引应能查询到子工具
    const children = adapter.getToolStatesByParent('toolu_task_parent');
    expect(children.length).toBe(1);
    expect(children[0]?.toolCallId).toBe('toolu_child_1');
  });

  // info 测试用例 3: 多个 activeTaskTools 时不自动回退（避免歧义）
  it('多个活跃子代理时子工具不自动回退填充父 ID', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    // info 调用两个 Task 子代理
    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'toolu_task_a', name: 'Task', input: {} },
            { type: 'tool_use', id: 'toolu_task_b', name: 'Agent', input: {} },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    adapter.processMessage(
      {
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', id: 'toolu_child_ambiguous', name: 'Bash', input: {} },
          ],
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    // info 多个父候选时不应自动选择
    const childState = adapter.getToolState('toolu_child_ambiguous');
    expect(childState?.parentToolCallId).toBeUndefined();
  });

  // info 测试用例 4: 流式事件中的子代理父子关系
  it('流式 content_block_start 中 Task 工具也登记到 activeTaskTools', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'tool_use', id: 'toolu_stream_task', name: 'Task', input: {} },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    adapter.processMessage(
      {
        type: 'stream_event',
        event: {
          type: 'content_block_start',
          index: 1,
          content_block: { type: 'tool_use', id: 'toolu_stream_child', name: 'Bash', input: {} },
        },
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      () => {},
    );

    const childState = adapter.getToolState('toolu_stream_child');
    expect(childState?.parentToolCallId).toBe('toolu_stream_task');
  });
});

// info AC-30: M7 MCP init 连接问题日志
describe('ClaudeCodeStreamAdapter MCP init 连接问题日志', () => {
  // info 测试用例 1: init 消息含失败的 MCP 服务器不发送 chunk（仅记录日志）
  it('init 消息含 failed 状态 MCP 服务器不发送 chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'init',
        session_id: 'session-init-1',
        mcp_servers: [
          { name: 'filesystem', status: 'connected' },
          { name: 'broken-server', status: 'failed', error: 'connection refused' },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    // info init 子类型不发送 chunk（仅日志）
    expect(chunks.length).toBe(0);
  });

  // info 测试用例 2: init 消息含 needs-auth 状态也不发送 chunk
  it('init 消息含 needs-auth 状态不发送 chunk', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'init',
        session_id: 'session-init-2',
        mcp_servers: [
          { name: 'auth-required', status: 'needs-auth' },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    expect(chunks.length).toBe(0);
  });

  // info 测试用例 3: init 消息无 mcp_servers 字段也不发送 chunk
  it('init 消息无 mcp_servers 字段正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    expect(() => {
      adapter.processMessage(
        {
          type: 'system',
          subtype: 'init',
          session_id: 'session-init-3',
        } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
        (chunk) => { chunks.push(chunk); },
      );
    }).not.toThrow();

    expect(chunks.length).toBe(0);
  });

  // info 测试用例 4: init 消息含全部已连接的 MCP 服务器正常处理
  it('init 消息全部 MCP 已连接正常处理', () => {
    const adapter = new ClaudeCodeStreamAdapter({ sessionId: 'test' });
    const chunks: unknown[] = [];

    adapter.processMessage(
      {
        type: 'system',
        subtype: 'init',
        session_id: 'session-init-4',
        mcp_servers: [
          { name: 'server-1', status: 'connected' },
          { name: 'server-2', status: 'ready' },
        ],
      } as unknown as Parameters<ClaudeCodeStreamAdapter['processMessage']>[0],
      (chunk) => { chunks.push(chunk); },
    );

    expect(chunks.length).toBe(0);
  });
});
