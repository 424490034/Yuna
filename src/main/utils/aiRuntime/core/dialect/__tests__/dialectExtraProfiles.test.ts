// info 新增方言 profile 单测：MiniMax（anthropic 同构 + 包裹 + function_results）与 Harmony（channel 令牌）
import { createIncrementalToolCallDecoder, parseToolCalls } from '../decoder';
import { buildDialectSystemSection, encodeToolCall } from '../encoder';
import { encodeHistoryToolCalls, encodeHistoryToolResults } from '../historyEncoder';
import { repairLeaks } from '../leakGuard';
import { DIALECT_GUIDES, resolveDialectIdForModel } from '../types';

describe('方言探测 · minimax/harmony', () => {
  it('厂商/模型命中对应方言', () => {
    expect(resolveDialectIdForModel('minimax', 'abab-6.5')).toBe('minimax');
    expect(resolveDialectIdForModel('', 'MiniMax-M2')).toBe('minimax');
    expect(resolveDialectIdForModel('', 'gpt-oss-120b')).toBe('harmony');
    expect(resolveDialectIdForModel('openai', 'harmony-3')).toBe('harmony');
  });

  it('教学文本注册', () => {
    expect(DIALECT_GUIDES.minimax?.length).toBeGreaterThan(0);
    expect(DIALECT_GUIDES.harmony?.length).toBeGreaterThan(0);
  });
});

describe('MiniMax · 解析/编码/历史', () => {
  const block =
    '<minimax:tool_call>\n<invoke name="echo"><parameter name="text">hi</parameter><parameter name="count">2</parameter></invoke>\n</minimax:tool_call>';

  it('包裹块内 invoke/parameter 解析为调用，包裹不进可见文本', () => {
    const result = parseToolCalls(block, 'minimax');
    // info 包裹标签被剥离；换行等空白保留
    expect(result.text.trim()).toBe('');
    expect(result.calls).toEqual([{ name: 'echo', args: { text: 'hi', count: 2 }, valid: true }]);
  });

  it('编码为 invoke/parameter 且可回解', () => {
    const encoded = encodeToolCall({ name: 'echo', args: { text: 'hi' }, valid: true }, 'minimax');
    expect(encoded).toContain('<invoke name="echo">');
    expect(encoded).toContain('<parameter name="text">hi</parameter>');
    const decoded = parseToolCalls(encoded, 'minimax');
    expect(decoded.calls[0]).toMatchObject({ name: 'echo', args: { text: 'hi' } });
  });

  it('历史调用带 minimax 包裹，结果走 function_results', () => {
    const calls = encodeHistoryToolCalls(
      [{ name: 'echo', args: { text: 'hi' }, valid: true }],
      'minimax',
    );
    expect(calls.startsWith('<minimax:tool_call>')).toBe(true);
    expect(calls.endsWith('</minimax:tool_call>')).toBe(true);
    const results = encodeHistoryToolResults([{ name: 'echo', text: 'ok', index: 0 }], 'minimax');
    expect(results).toContain('<function_results>');
    expect(results).toContain('<tool_name>echo</tool_name>');
    expect(results).toContain('<stdout>ok</stdout>');
  });

  it('包裹块泄漏整段修复', () => {
    const repaired = repairLeaks(`前文\n${block}\n后文`);
    expect(repaired.repaired).toBe(true);
    expect(repaired.text).not.toContain('<minimax:tool_call>');
    expect(repaired.text).toContain('前文');
    expect(repaired.text).toContain('后文');
  });

  it('系统段示例带包裹', () => {
    const section = buildDialectSystemSection(
      [{ name: 'echo', description: '回显', parameters: { type: 'object' } }],
      'minimax',
    );
    expect(section).toContain('<minimax:tool_call>');
    expect(section).toContain('<parameter name="参数">值</parameter>');
  });
});

describe('Harmony · 解析/编码/历史', () => {
  const call =
    '<|start|>assistant<|channel|>commentary to=functions.echo<|message|>{"text":"hi"}<|call|>';

  it('channel 调用令牌解析为调用', () => {
    const result = parseToolCalls(`前文${call}后文`, 'harmony');
    expect(result.calls).toEqual([{ name: 'echo', args: { text: 'hi' }, valid: true }]);
    expect(result.text).toContain('前文');
    expect(result.text).toContain('后文');
    expect(result.text).not.toContain('<|call|>');
  });

  it('编码可回解（参数中的结束令牌被 JSON 安全转义）', () => {
    const encoded = encodeToolCall(
      { name: 'echo', args: { text: 'a<|call|>b' }, valid: true },
      'harmony',
    );
    expect(encoded).toContain('<|message|>');
    const decoded = parseToolCalls(encoded, 'harmony');
    expect(decoded.calls[0]).toMatchObject({ name: 'echo', args: { text: 'a<|call|>b' } });
  });

  it('历史结果以 functions 消息回放', () => {
    const results = encodeHistoryToolResults([{ name: 'echo', text: 'ok', index: 0 }], 'harmony');
    expect(results).toBe(
      '<|start|>functions.echo to=assistant<|channel|>commentary<|message|>ok<|end|>',
    );
  });

  it('增量解码：半帧保留、补齐后产出调用', () => {
    const decoder = createIncrementalToolCallDecoder('harmony');
    const first = decoder.push('<|start|>assistant<|channel|>commentary to=functions.ech');
    expect(first.calls).toHaveLength(0);
    expect(first.incomplete).toBe(true);
    const second = decoder.push('o<|message|>{"text":"hi"}<|call|>');
    expect(second.calls[0]).toMatchObject({ name: 'echo', args: { text: 'hi' } });
  });

  it('调用泄漏整段修复', () => {
    const repaired = repairLeaks(`前文${call}后文`);
    expect(repaired.repaired).toBe(true);
    expect(repaired.text).not.toContain('<|call|>');
    expect(repaired.text).toContain('前文');
    expect(repaired.text).toContain('后文');
  });
});
