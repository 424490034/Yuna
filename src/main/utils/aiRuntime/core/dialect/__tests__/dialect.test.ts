/**
 * 方言解码、泄漏修复与流转换单测。
 */

import { createIncrementalToolCallDecoder, parseToolCalls, safeVisibleCut } from '../decoder';
import { findLeaks, repairLeaks } from '../leakGuard';
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import { createInlineProviderStreamTransform, createInlineStreamDecoder } from '../streamTransformCore';
import { DIALECT_MARKERS, escapeDialectText, getDialectProfile } from '../types';

describe('decoder · yuan 形状', () => {
  it('完整块解析为调用并保留正文', () => {
    const result = parseToolCalls('前<tool_call name="read">{"p":"a"}</tool_call>后');
    expect(result.incomplete).toBe(false);
    expect(result.text).toBe('前后');
    expect(result.calls).toEqual([{ name: 'read', args: { p: 'a' }, valid: true }]);
  });

  it('半截开始标记留缓冲，不提前输出可见文本', () => {
    const decoder = createIncrementalToolCallDecoder('yuan');
    const first = decoder.push('前<tool_ca');
    expect(first.text).toBe('前');
    expect(first.incomplete).toBe(false);
    const second = decoder.push('ll name="read">{"p":"a"}</tool_call>后');
    expect(second.calls).toHaveLength(1);
    expect(second.text).toBe('后');
    expect(decoder.buffered()).toBe('');
  });

  it('完整调用后紧跟半截下一调用标记时不丢调用', () => {
    const decoder = createIncrementalToolCallDecoder('yuan');
    // info 一次推到「完整调用 A + 半截 B 的开标记」：B 的半帧必须留缓冲
    const first = decoder.push('<tool_call name="a">{"x":1}</tool_call><tool_ca');
    expect(first.calls).toEqual([{ name: 'a', args: { x: 1 }, valid: true }]);
    expect(first.text).toBe('');
    expect(decoder.buffered()).toBe('<tool_ca');
    // info 补齐 B 后应解析出第二个调用，而非把半帧当正文丢弃
    const second = decoder.push('ll name="b">{"y":2}</tool_call>');
    expect(second.calls).toEqual([{ name: 'b', args: { y: 2 }, valid: true }]);
    expect(decoder.buffered()).toBe('');
  });

  it('未闭合调用块 flush 收敛为诊断哨兵调用', () => {
    const decoder = createIncrementalToolCallDecoder('yuan');
    decoder.push('<tool_call name="read">{"p":');
    const flushed = decoder.flush();
    expect(flushed.incomplete).toBe(true);
    expect(flushed.calls).toHaveLength(1);
    expect(flushed.calls[0]).toMatchObject({
      name: 'read',
      valid: false,
      args: {
        __parseError: 'Incomplete in-band tool call',
        __rawJson: '<tool_call name="read">{"p":',
      },
    });
  });

  it('safeVisibleCut 保留任意标记的半帧', () => {
    expect(safeVisibleCut('abc</tool_ca')).toBe(3);
    expect(safeVisibleCut('abc<invo')).toBe(3);
  });
});

describe('decoder · 未闭合调用兜底（诊断哨兵）', () => {
  it('qwen JSON 标签截断仍产出带哨兵调用', () => {
    const decoder = createIncrementalToolCallDecoder('qwen');
    decoder.push('<tool_call>{"name":"write","arguments":{"path":"a.ts","content":"hel');
    const flushed = decoder.flush();
    expect(flushed.calls).toHaveLength(1);
    expect(flushed.calls[0]).toMatchObject({ name: 'write', valid: false });
    expect((flushed.calls[0]!.args as { __parseError: string }).__parseError).toBe(
      'Incomplete in-band tool call',
    );
  });

  it('anthropic 未闭合 invoke 仍产出带哨兵调用', () => {
    const decoder = createIncrementalToolCallDecoder('anthropic');
    decoder.push('<invoke name="read"><parameter name="path">a.ts</parameter>');
    const flushed = decoder.flush();
    expect(flushed.calls).toHaveLength(1);
    expect(flushed.calls[0]).toMatchObject({ name: 'read', valid: false });
  });

  it('__rawJson 有界到 512 字符并标注截断', () => {
    const decoder = createIncrementalToolCallDecoder('yuan');
    const long = 'x'.repeat(2000);
    decoder.push(`<tool_call name="write">{"content":"${long}`);
    const flushed = decoder.flush();
    const raw = (flushed.calls[0]!.args as { __rawJson: string }).__rawJson;
    expect(raw.slice(0, 512)).toHaveLength(512);
    expect(raw).toContain('[truncated');
  });

  it('流转换 flush 产出工具调用而非丢帧', () => {
    const decoder = createInlineStreamDecoder({
      dialectId: 'qwen',
      toolNames: new Set(['write']),
    });
    decoder.feed('<tool_call>{"name":"write","arguments":{"path":"a.ts","content":"hel');
    const parts = decoder.flush();
    expect(
      parts.some((part) => part.type === 'tool-call' && part.toolName === 'write'),
    ).toBe(true);
  });
});

describe('decoder · 常用 provider 方言', () => {
  it('anthropic invoke/parameter 解析', () => {
    const text =
      '<function_calls><invoke name="read"><parameter name="path">a.ts</parameter>' +
      '<parameter name="limit">10</parameter></invoke></function_calls>';
    const result = parseToolCalls(text, 'anthropic');
    expect(result.calls).toEqual([
      { name: 'read', args: { path: 'a.ts', limit: 10 }, valid: true },
    ]);
  });

  it('qwen/hermes JSON 标签解析并跳过半帧包装', () => {
    const decoder = createIncrementalToolCallDecoder('qwen');
    const first = decoder.push('<tool_call>{"name":"grep","arguments":{"q":');
    expect(first.calls).toEqual([]);
    const second = decoder.push('"abc"}}</tool_call>');
    expect(second.calls).toEqual([{ name: 'grep', args: { q: 'abc' }, valid: true }]);
  });
});

describe('leakGuard', () => {
  it('目录块包含调用块时合并区间，不重复删除', () => {
    const text =
      '开始<tool_catalog><tool_call name="read">{"p":"a"}</tool_call></tool_catalog>结束';
    const leaks = findLeaks(text);
    expect(leaks).toHaveLength(1);
    expect(leaks[0].kind).toBe('catalog-block');
    expect(repairLeaks(text).text).toBe('开始结束');
  });

  it('尾部半截标记作为 partial-marker 移除', () => {
    const repaired = repairLeaks('正文<tool_call name="read">{"p":');
    expect(repaired.text).toBe('正文');
    expect(repaired.leakCount).toBe(1);
  });

  it('多种方言标记同文本只删除一次', () => {
    const text = '<invoke name="a"><parameter name="x">1</parameter></invoke>';
    expect(repairLeaks(text).text).toBe('');
  });
});

describe('streamTransformCore', () => {
  it('内联解码产出文本与工具调用，未知工具按泄漏丢弃', () => {
    const decoder = createInlineStreamDecoder({
      dialectId: 'yuan',
      toolNames: new Set(['read']),
    });
    const parts = decoder.feed('hi <tool_call name="read">{"p":"a"}</tool_call>');
    expect(parts).toEqual([
      { type: 'text', text: 'hi ' },
      { type: 'tool-call', toolCallId: 'inline-tc-1', toolName: 'read', input: { p: 'a' } },
    ]);
    expect(decoder.feed('<tool_call name="unknown">{}</tool_call>')).toEqual([]);
  });

  it('provider 流转换保留正文顺序并插入 tool-call', async () => {
    const transform = createInlineProviderStreamTransform({
      dialectId: 'yuan',
      toolNames: new Set(['read']),
    });
    const source = new ReadableStream<LanguageModelV3StreamPart>({
      start(controller) {
        const parts: LanguageModelV3StreamPart[] = [
          { type: 'stream-start', warnings: [] },
          { type: 'text-start', id: 'up' },
          {
            type: 'text-delta',
            id: 'up',
            delta: '前<tool_call name="read">{"p":"a"}</tool_call>后',
          },
          { type: 'text-end', id: 'up' },
          {
            type: 'finish',
            finishReason: { unified: 'stop', raw: 'stop' },
            usage: {
              inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
              outputTokens: { total: 1, text: 1, reasoning: 0 },
            },
          },
        ];
        for (const part of parts) {
          controller.enqueue(part);
        }
        controller.close();
      },
    });
    const reader = source.pipeThrough(transform).getReader();
    const parts: LanguageModelV3StreamPart[] = [];
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      parts.push(value);
    }
    const types = parts.map((part) => part.type);
    expect(types).toEqual([
      'stream-start',
      'text-start',
      'text-delta',
      'text-end',
      'tool-call',
      'text-start',
      'text-delta',
      'text-end',
      'finish',
    ]);
    expect(parts.filter((part) => part.type === 'tool-call')).toHaveLength(1);
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.finishReason.unified : '').toBe('tool-calls');
  });
});

describe('streamTransformCore · 非法参数回灌', () => {
  it('参数解析失败仍产出工具调用，交由 SDK 校验回灌错误', () => {
    const observed: string[] = [];
    const decoder = createInlineStreamDecoder({
      dialectId: 'yuan',
      toolNames: new Set(['edit']),
      onDrop: (info) => observed.push(info.kind),
    });
    const parts = decoder.feed('<tool_call name="edit">{"broken":</tool_call>');
    const call = parts.find((part) => part.type === 'tool-call');
    expect(call).toBeDefined();
    expect(call && call.type === 'tool-call' ? call.toolName : '').toBe('edit');
    expect(observed).toContain('invalid-args');
  });
});

describe('encoder 转义', () => {
  it('参数中的结束标记被转义后可原样解析', () => {
    const profile = getDialectProfile('qwen');
    const raw = JSON.stringify({ text: `x${DIALECT_MARKERS.callClose}y` });
    const escaped = escapeDialectText(raw, profile);
    expect(escaped).not.toContain(DIALECT_MARKERS.callClose);
    const decoded = JSON.parse(escaped) as { text: string };
    expect(decoded.text).toContain(DIALECT_MARKERS.callClose);
  });
});
