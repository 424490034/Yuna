/**
 * 方言注册与 deepseek/glm/kimi 三方言解析单测。
 *
 * 口径：
 * - deepseek 走专用解码器：B.10 语义（未闭合反引号防护、JSON 状态门控 close、
 *   fallback 终结符按参数文本处理）；
 * - kimi/glm 复用通用增量解码器（参数化形状：kimi 为 id+JSON，glm 为键值对）；
 * - 未登记模型名回落本仓默认方言。
 */

import { createIncrementalToolCallDecoder, parseToolCalls, safeVisibleCut } from '../decoder';
import { findLeaks, repairLeaks } from '../leakGuard';
import { buildDialectSystemSection, encodeToolCall } from '../encoder';
import {
  getDialectProfile,
  resolveDialectIdForModel,
} from '../types';
/** deepseek 单调用完整区段文本 */
const DS_CALL =
  '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>read_file<｜tool▁sep｜>{"path":"a.ts"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>';

describe('方言探测 · 新增 deepseek/glm/kimi', () => {
  it('deepseek 模型名命中 deepseek 方言', () => {
    expect(resolveDialectIdForModel('deepseek', 'deepseek-chat')).toBe('deepseek');
    expect(resolveDialectIdForModel('', 'deepseek-v4')).toBe('deepseek');
  });

  it('glm/zhipu 命中 glm 方言', () => {
    expect(resolveDialectIdForModel('zhipu', 'glm-5.1')).toBe('glm');
    expect(resolveDialectIdForModel('', 'glm-4-flash')).toBe('glm');
  });

  it('kimi/moonshot 命中 kimi 方言', () => {
    expect(resolveDialectIdForModel('moonshot', 'kimi-k2')).toBe('kimi');
    expect(resolveDialectIdForModel('kimi', 'latest')).toBe('kimi');
  });

  it('未登记模型回落本仓默认方言', () => {
    expect(resolveDialectIdForModel('openai', 'gpt-5')).toBe('yuan');
    expect(resolveDialectIdForModel(undefined, undefined)).toBe('yuan');
  });

  it('既有方言探测零回归', () => {
    expect(resolveDialectIdForModel('anthropic', 'claude-sonnet-4-6')).toBe('anthropic');
    expect(resolveDialectIdForModel('', 'qwen3-max')).toBe('qwen');
    expect(resolveDialectIdForModel('', 'hermes-3')).toBe('hermes');
  });

  it('新方言配置可按标识取回', () => {
    expect(getDialectProfile('deepseek').shape).toBe('deepseek-token');
    expect(getDialectProfile('glm').shape).toBe('glm-key-value');
    expect(getDialectProfile('kimi').shape).toBe('kimi-token');
  });
});

describe('deepseek 专用解码器', () => {
  it('完整区段解析出调用与参数', () => {
    const result = parseToolCalls(DS_CALL, 'deepseek');
    expect(result.incomplete).toBe(false);
    expect(result.text).toBe('');
    expect(result.calls).toEqual([
      { name: 'read_file', args: { path: 'a.ts' }, valid: true },
    ]);
  });

  it('调用前后正文按序保留', () => {
    const result = parseToolCalls(
      `分析${DS_CALL}完成`,
      'deepseek',
    );
    expect(result.text).toBe('分析完成');
    expect(result.calls).toHaveLength(1);
  });

  it('跨 chunk 安全：标记切在任意位置都能拼回', () => {
    const decoder = createIncrementalToolCallDecoder('deepseek');
    const first = decoder.push('前<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>re');
    expect(first.calls).toEqual([]);
    expect(first.text).toBe('前');
    const second = decoder.push(
      'ad_file<｜tool▁sep｜>{"pa',
    );
    expect(second.calls).toEqual([]);
    const third = decoder.push('th":"a.ts"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>后');
    expect(third.calls).toEqual([
      { name: 'read_file', args: { path: 'a.ts' }, valid: true },
    ]);
    expect(third.text).toBe('后');
  });

  it('B.10 fallback 终结符落在未闭合 JSON 内按参数文本处理', () => {
    const text =
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>grep<｜tool▁sep｜>' +
      '{"q":"<｜tool▁calls▁end｜>"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>';
    const result = parseToolCalls(text, 'deepseek');
    expect(result.calls).toEqual([
      { name: 'grep', args: { q: '<｜tool▁calls▁end｜>' }, valid: true },
    ]);
  });

  it('B.10 JSON 状态门控：参数为完整 JSON 时 fallback 终结符真实终结', () => {
    const text =
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>a<｜tool▁sep｜>{"x":1}' +
      '<｜tool▁calls▁end｜>';
    const result = parseToolCalls(text, 'deepseek');
    expect(result.calls).toEqual([{ name: 'a', args: { x: 1 }, valid: true }]);
  });

  it('B.10 JSON 状态门控：重拼写的 close 在未闭合 JSON 内不终结', () => {
    const text =
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>w<｜tool▁sep｜>' +
      '{"q":"<tool_call_end｜>"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>';
    const result = parseToolCalls(text, 'deepseek');
    expect(result.calls).toEqual([
      { name: 'w', args: { q: '<tool_call_end｜>' }, valid: true },
    ]);
  });

  it('B.10 未闭合反引号防护：反引号未闭合时重拼写开始标记先暂留', () => {
    const decoder = createIncrementalToolCallDecoder('deepseek');
    // info 行内反引号未闭合：后续重拼写标记先留在缓冲，等待段落决定
    const first = decoder.push('看 ` 这个 <tool_calls_begin');
    expect(first.text).not.toContain('<tool_calls_begin');
    // info 段落结束仍未闭合 → 反引号按普通文本渲染，重拼写标记按真实标记恢复
    const second = decoder.push('｜>\n\n正文');
    expect(second.text).not.toContain('<tool_calls_begin');
    expect(second.text).toContain('正文');
  });

  it('B.10 反引号闭合后重拼写开始标记按标记处理', () => {
    const decoder = createIncrementalToolCallDecoder('deepseek');
    decoder.push('看 `x` <tool_calls_begin');
    const second = decoder.push(
      '｜><｜tool▁call▁begin｜>r<｜tool▁sep｜>{}<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
    );
    expect(second.calls).toEqual([{ name: 'r', args: {}, valid: true }]);
  });

  it('流末截断的调用开始标记按丢弃处理', () => {
    const decoder = createIncrementalToolCallDecoder('deepseek');
    decoder.push('<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>read');
    const flushed = decoder.flush();
    expect(flushed.calls).toEqual([]);
    expect(flushed.text).not.toContain('read');
  });

  it('流末截断的参数收敛为诊断哨兵调用（名字已知）', () => {
    const decoder = createIncrementalToolCallDecoder('deepseek');
    decoder.push(
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>write<｜tool▁sep｜>{"path":"a.ts","content":"hel',
    );
    const flushed = decoder.flush();
    expect(flushed.calls).toHaveLength(1);
    expect(flushed.calls[0]).toMatchObject({ name: 'write', valid: false });
    expect((flushed.calls[0]!.args as { __parseError: string }).__parseError).toBe(
      'Incomplete in-band tool call',
    );
  });

  it('多次调用按序解析', () => {
    const text =
      '<｜tool▁calls▁begin｜>' +
      '<｜tool▁call▁begin｜>a<｜tool▁sep｜>{"x":1}<｜tool▁call▁end｜>' +
      '<｜tool▁call▁begin｜>b<｜tool▁sep｜>{"y":2}<｜tool▁call▁end｜>' +
      '<｜tool▁calls▁end｜>';
    expect(parseToolCalls(text, 'deepseek').calls).toEqual([
      { name: 'a', args: { x: 1 }, valid: true },
      { name: 'b', args: { y: 2 }, valid: true },
    ]);
  });
});

describe('kimi 参数化解码（复用通用解码器）', () => {
  it('区段与调用解析', () => {
    const text =
      '<|tool_calls_section_begin|><|tool_call_begin|>functions.read:0' +
      '<|tool_call_argument_begin|>{"path":"a.ts"}<|tool_call_end|>' +
      '<|tool_calls_section_end|>';
    const result = parseToolCalls(text, 'kimi');
    expect(result.text).toBe('');
    expect(result.calls).toEqual([
      { name: 'read', args: { path: 'a.ts' }, valid: true },
    ]);
  });

  it('跨 chunk 安全', () => {
    const decoder = createIncrementalToolCallDecoder('kimi');
    const first = decoder.push('<|tool_call_be');
    expect(first.text).toBe('');
    const second = decoder.push(
      'gin|>functions.echo:0<|tool_call_argument_begin|>{"x":1}<|tool_call_end|><|tool_calls_section_end|>',
    );
    expect(second.calls).toEqual([{ name: 'echo', args: { x: 1 }, valid: true }]);
  });
});

describe('glm 键值对解码（复用通用解码器）', () => {
  it('arg_key/arg_value 键值对解析，非字符串值按 JSON 解码', () => {
    const text =
      '<tool_call>get_weather\n<arg_key>location</arg_key><arg_value>Beijing</arg_value>' +
      '<arg_key>days</arg_key><arg_value>3</arg_value></tool_call>';
    const result = parseToolCalls(text, 'glm');
    expect(result.calls).toEqual([
      {
        name: 'get_weather',
        args: { location: 'Beijing', days: 3 },
        valid: true,
      },
    ]);
  });

  it('跨 chunk 安全：半截开始标记不提前输出', () => {
    const decoder = createIncrementalToolCallDecoder('glm');
    const first = decoder.push('前<tool_ca');
    expect(first.text).toBe('前');
    const second = decoder.push(
      'll>echo\n<arg_key>x</arg_key><arg_value>{"a":1}</arg_value></tool_call>后',
    );
    expect(second.calls).toEqual([{ name: 'echo', args: { x: { a: 1 } }, valid: true }]);
    expect(second.text).toBe('后');
  });

  it('qwen JSON 形状与 glm 键值形状互不误判', () => {
    const qwenText = '<tool_call>{"name":"grep","arguments":{"q":"a"}}</tool_call>';
    expect(parseToolCalls(qwenText, 'qwen').calls).toEqual([
      { name: 'grep', args: { q: 'a' }, valid: true },
    ]);
  });
});

describe('新方言半帧保留与泄漏修复', () => {
  it('safeVisibleCut 保留新方言标记半帧', () => {
    expect(safeVisibleCut('abc<｜tool▁calls▁beg')).toBe(3);
    expect(safeVisibleCut('abc<|tool_calls_sec')).toBe(3);
  });

  it('泄漏修复覆盖 deepseek 区段与 kimi 区段', () => {
    expect(repairLeaks(DS_CALL).text).toBe('');
    expect(
      repairLeaks(
        '<|tool_calls_section_begin|><|tool_call_begin|>functions.a:0<|tool_call_argument_begin|>{}<|tool_call_end|><|tool_calls_section_end|>',
      ).text,
    ).toBe('');
    expect(findLeaks(DS_CALL)).toHaveLength(1);
  });
});

describe('新方言提示词示例与调用编码', () => {
  it('deepseek 示例含分隔标记与 JSON 参数', () => {
    const section = buildDialectSystemSection(
      [{ name: 'read', description: 'r', parameters: { type: 'object' } }],
      'deepseek',
    );
    expect(section).toContain('<｜tool▁call▁begin｜>工具名<｜tool▁sep｜>');
    expect(section).toContain('<｜tool▁call▁end｜>');
  });

  it('kimi 示例含 functions.id 与参数开始标记', () => {
    const section = buildDialectSystemSection([{ name: 'read' }], 'kimi');
    expect(section).toContain('<|tool_call_begin|>functions.工具名:0<|tool_call_argument_begin|>');
  });

  it('glm 示例含键值对形态', () => {
    const section = buildDialectSystemSection([{ name: 'read' }], 'glm');
    expect(section).toContain('<arg_key>参数</arg_key><arg_value>值</arg_value>');
  });

  it('encodeToolCall 按方言形状编码', () => {
    const call = { name: 'read', args: { p: 'a' }, valid: true };
    expect(encodeToolCall(call, 'deepseek')).toBe(
      '<｜tool▁call▁begin｜>read<｜tool▁sep｜>{"p":"a"}<｜tool▁call▁end｜>',
    );
    expect(encodeToolCall(call, 'kimi')).toBe(
      '<|tool_call_begin|>functions.read:0<|tool_call_argument_begin|>{"p":"a"}<|tool_call_end|>',
    );
    expect(encodeToolCall(call, 'glm')).toBe(
      '<tool_call>read\n<arg_key>p</arg_key><arg_value>"a"</arg_value></tool_call>',
    );
  });
});

describe('方言探测 · 第二阶段六方言', () => {
  it('mistral 系模型名命中 mistral 方言', () => {
    expect(resolveDialectIdForModel('mistral', 'mistral-large-4')).toBe('mistral');
    expect(resolveDialectIdForModel('', 'mixtral-8x22b')).toBe('mistral');
    expect(resolveDialectIdForModel('openrouter', 'pixtral-12b')).toBe('mistral');
  });

  it('llama 系模型名命中 llama 方言', () => {
    expect(resolveDialectIdForModel('meta', 'llama-3.3-70b')).toBe('llama');
    expect(resolveDialectIdForModel('ollama', 'llama4-scout')).toBe('llama');
  });

  it('phi 系模型名命中 phi 方言', () => {
    expect(resolveDialectIdForModel('microsoft', 'phi-4')).toBe('phi');
    expect(resolveDialectIdForModel('', 'phi3-mini')).toBe('phi');
    expect(resolveDialectIdForModel('', 'phi4-reasoning')).toBe('phi');
  });

  it('含 phi 字样的无关模型名不误判', () => {
    expect(resolveDialectIdForModel('', 'dolphin-mix')).toBe('yuan');
    expect(resolveDialectIdForModel('', 'sophia-chat')).toBe('yuan');
  });

  it('gemma 模型命中 gemma 方言', () => {
    expect(resolveDialectIdForModel('google', 'gemma-3-27b')).toBe('gemma');
  });

  it('cohere 系模型名命中 cohere 方言', () => {
    expect(resolveDialectIdForModel('cohere', 'command-r-plus')).toBe('cohere');
    expect(resolveDialectIdForModel('', 'command-a-03')).toBe('cohere');
  });

  it('aly 独立词命中 aly 方言（未知形状回落声明）', () => {
    expect(resolveDialectIdForModel('aly', 'aly-1')).toBe('aly');
    expect(resolveDialectIdForModel('gateway', 'aly')).toBe('aly');
    expect(resolveDialectIdForModel('', 'totality-9')).toBe('yuan');
  });

  it('aly 保守登记同族通用形状 leakMarkers（原生形状未知，不虚构标记）', () => {
    expect(getDialectProfile('aly').leakMarkers).toEqual([['<tool_call>', '</tool_call>']]);
  });

  it('aly 重放同族通用工具调用标记时整段修复', () => {
    const text = '前文<tool_call>{"name":"read_file","arguments":{"path":"a.ts"}}</tool_call>后文';
    expect(repairLeaks(text)).toEqual({
      text: '前文后文',
      repaired: true,
      leakCount: 1,
    });
  });

  it('同构方言（llama/phi）命中 json-tag 形状全量语义', () => {
    expect(getDialectProfile('llama').shape).toBe('json-tag');
    expect(getDialectProfile('phi').shape).toBe('json-tag');
  });

  it('异构方言（mistral/gemma/cohere/aly）回落声明为默认协议形状', () => {
    expect(getDialectProfile('mistral').shape).toBe('attribute-xml');
    expect(getDialectProfile('gemma').shape).toBe('attribute-xml');
    expect(getDialectProfile('cohere').shape).toBe('attribute-xml');
    expect(getDialectProfile('aly').shape).toBe('attribute-xml');
  });

  it('第二阶段既有方言探测零回归', () => {
    expect(resolveDialectIdForModel('deepseek', 'deepseek-chat')).toBe('deepseek');
    expect(resolveDialectIdForModel('zhipu', 'glm-5.1')).toBe('glm');
    expect(resolveDialectIdForModel('moonshot', 'kimi-k2')).toBe('kimi');
    expect(resolveDialectIdForModel('anthropic', 'claude-sonnet-4-6')).toBe('anthropic');
    expect(resolveDialectIdForModel('', 'qwen3-max')).toBe('qwen');
    expect(resolveDialectIdForModel('', 'hermes-3')).toBe('hermes');
    expect(resolveDialectIdForModel('openai', 'gpt-5')).toBe('yuan');
  });
});

describe('llama/phi 参数化解码与编码（复用通用链路）', () => {
  it('llama 标签 JSON 调用解析', () => {
    const text = '<tool_call>{"name":"read_file","arguments":{"path":"a.ts"}}</tool_call>';
    const result = parseToolCalls(text, 'llama');
    expect(result.calls).toEqual([
      { name: 'read_file', args: { path: 'a.ts' }, valid: true },
    ]);
    expect(result.text).toBe('');
  });

  it('phi 跨 chunk 安全：半截开始标记不提前输出', () => {
    const decoder = createIncrementalToolCallDecoder('phi');
    const first = decoder.push('前<tool_ca');
    expect(first.text).toBe('前');
    const second = decoder.push(
      'll>{"name":"echo","arguments":{"x":1}}</tool_call>后',
    );
    expect(second.calls).toEqual([{ name: 'echo', args: { x: 1 }, valid: true }]);
    expect(second.text).toBe('后');
  });

  it('encodeToolCall 按标签形状编码（与 qwen 同构）', () => {
    const call = { name: 'read', args: { p: 'a' }, valid: true };
    expect(encodeToolCall(call, 'llama')).toBe(
      '<tool_call>{"name":"read","arguments":{"p":"a"}}\n</tool_call>',
    );
    expect(encodeToolCall(call, 'phi')).toBe(
      '<tool_call>{"name":"read","arguments":{"p":"a"}}\n</tool_call>',
    );
  });

  it('llama/phi 提示词示例含标签形态', () => {
    expect(buildDialectSystemSection([{ name: 'read' }], 'llama')).toContain(
      '<tool_call>\n{"name":"工具名","arguments":{"参数":"值"}}\n</tool_call>',
    );
    expect(buildDialectSystemSection([{ name: 'read' }], 'phi')).toContain('<tool_call>');
  });

  it('异构方言回落默认协议：解析走 attribute-xml 形状', () => {
    const text = '<tool_call name="read">\n{"path":"a.ts"}\n</tool_call>';
    expect(parseToolCalls(text, 'mistral').calls).toEqual([
      { name: 'read', args: { path: 'a.ts' }, valid: true },
    ]);
  });
});

describe('第二阶段异构方言原生标记泄漏修复', () => {
  it('mistral 原生数组前缀块整段修复', () => {
    expect(repairLeaks('[TOOL_CALLS][{"name":"a","arguments":{}}]').text).toBe('');
    expect(findLeaks('[TOOL_CALLS][{"name":"a"}]')).toHaveLength(1);
  });

  it('gemma 令牌块整段修复且正文保留', () => {
    expect(repairLeaks('前<|tool_call>call:a{}<tool_call|>后').text).toBe('前后');
  });

  it('cohere 原生 JSON 字典块整段修复', () => {
    expect(
      repairLeaks('前{"tool_calls":[{"name":"a","parameters":{}}]}后').text,
    ).toBe('前后');
  });
});

