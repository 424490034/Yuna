/**
 * Qwen 聊天模板函数块自愈单测。
 *
 * 覆盖：单数 `<tool_call>` 内的函数块解析、参数逐字保真、HTML 值不误造调用、
 * 多函数块、hermes JSON 回落、解析不出调用时按可见文本保留。
 */

import { createIncrementalToolCallDecoder, parseToolCalls } from '../decoder';

describe('Qwen 函数块自愈', () => {
  it('解析 <function>/<parameter> 单数块为工具调用，路径保持字符串', () => {
    const text =
      '<tool_call><function=read><parameter=path>/x/123</parameter></function></tool_call>';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toEqual([{ name: 'read', args: { path: '/x/123' }, valid: true }]);
    expect(result.text).toBe('');
  });

  it('参数值内的 HTML 元素不误造幻影调用，且正文原样保留', () => {
    const text =
      '<tool_call><function=write><parameter=content>' +
      '<br/>hi<img src="a"/></parameter></function></tool_call>';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toHaveLength(1);
    expect(result.calls[0]).toMatchObject({ name: 'write', valid: true });
    expect((result.calls[0]!.args as { content: string }).content).toBe('<br/>hi<img src="a"/>');
  });

  it('单个区段内的多个函数块都产出调用', () => {
    const text =
      '<tool_call>' +
      '<function=read><parameter=path>a.ts</parameter></function>' +
      '<function=read><parameter=path>b.ts</parameter></function>' +
      '</tool_call>';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toEqual([
      { name: 'read', args: { path: 'a.ts' }, valid: true },
      { name: 'read', args: { path: 'b.ts' }, valid: true },
    ]);
  });

  it('参数首尾的单个换行被剥离，非字符串值按 JSON 解码', () => {
    const text =
      '<tool_call><function=read><parameter=path>\n/x\n</parameter>' +
      '<parameter=limit>10</parameter></function></tool_call>';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toEqual([{ name: 'read', args: { path: '/x', limit: 10 }, valid: true }]);
  });

  it('非函数块内容仍按 hermes JSON 解析', () => {
    const text = '<tool_call>{"name":"grep","arguments":{"q":"abc"}}</tool_call>';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toEqual([{ name: 'grep', args: { q: 'abc' }, valid: true }]);
  });

  it('无法解析出调用的区段按可见文本保留，不静默吞掉', () => {
    const text = '前<tool_call>这不是调用</tool_call>后';
    const result = parseToolCalls(text, 'qwen');
    expect(result.calls).toEqual([]);
    expect(result.text).toBe('前<tool_call>这不是调用</tool_call>后');
  });

  it('增量流式到达时半帧留缓冲、补齐后产出调用', () => {
    const decoder = createIncrementalToolCallDecoder('qwen');
    const first = decoder.push('<tool_call><function=read><parameter=path>/x');
    expect(first.calls).toEqual([]);
    const second = decoder.push('/123</parameter></function></tool_call>');
    expect(second.calls).toEqual([{ name: 'read', args: { path: '/x/123' }, valid: true }]);
    expect(decoder.buffered()).toBe('');
  });

  it('未闭合的函数块冲刷时按可见文本保留', () => {
    const decoder = createIncrementalToolCallDecoder('qwen');
    decoder.push('<tool_call><function=read><parameter=path>/x');
    const flushed = decoder.flush();
    expect(flushed.calls).toEqual([]);
    expect(flushed.text).toContain('<function=read>');
  });
});
