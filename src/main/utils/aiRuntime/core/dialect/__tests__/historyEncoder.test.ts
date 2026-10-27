/**
 * in-band 历史编码单测。
 *
 * 口径：
 * - 历史工具调用以方言文本回放（替代原生 tool_calls），与实时流 teaching 同形状；
 * - assistant 侧：区段包装（deepseek/kimi）+ 单调用形状（复用 encodeToolCall）；
 * - tool 侧：按方言结果形状渲染，连续结果合并为一个可见块；
 * - 未声明专用结果形状的方言统一走 tool_response 通用形状。
 */

import { encodeHistoryToolCalls, encodeHistoryToolResults } from '../historyEncoder';

/** 一次典型调用（供各形状断言复用） */
const CALL = { name: 'read_file', args: { path: 'a.ts' }, valid: true };

describe('assistant 侧历史调用编码', () => {
  it('deepseek：单调用也包区段包装', () => {
    expect(encodeHistoryToolCalls([CALL], 'deepseek')).toBe(
      '<｜tool▁calls▁begin｜><｜tool▁call▁begin｜>read_file<｜tool▁sep｜>{"path":"a.ts"}<｜tool▁call▁end｜><｜tool▁calls▁end｜>',
    );
  });

  it('deepseek：多次调用共享一个区段', () => {
    const text = encodeHistoryToolCalls(
      [CALL, { name: 'grep', args: { q: 'x' }, valid: true }],
      'deepseek',
    );
    expect(text.startsWith('<｜tool▁calls▁begin｜>')).toBe(true);
    expect(text.endsWith('<｜tool▁calls▁end｜>')).toBe(true);
    expect(text).toContain('grep<｜tool▁sep｜>{"q":"x"}');
  });

  it('kimi：区段包装 + functions.id 形态', () => {
    expect(encodeHistoryToolCalls([CALL], 'kimi')).toBe(
      '<|tool_calls_section_begin|><|tool_call_begin|>functions.read_file:0<|tool_call_argument_begin|>{"path":"a.ts"}<|tool_call_end|><|tool_calls_section_end|>',
    );
  });

  it('glm：键值对形状按换行连接（无区段包装）', () => {
    const text = encodeHistoryToolCalls([CALL], 'glm');
    expect(text).toBe('<tool_call>read_file\n<arg_key>path</arg_key><arg_value>"a.ts"</arg_value></tool_call>');
  });

  it('llama/phi：标签 JSON 形状按换行连接', () => {
    expect(encodeHistoryToolCalls([CALL], 'llama')).toBe(
      '<tool_call>{"name":"read_file","arguments":{"path":"a.ts"}}\n</tool_call>',
    );
  });

  it('异构回落方言（mistral）：按默认协议形状编码', () => {
    expect(encodeHistoryToolCalls([CALL], 'mistral')).toBe(
      '<tool_call name="read_file">\n{"path":"a.ts"}\n</tool_call>',
    );
  });

  it('空调用列表返回空串', () => {
    expect(encodeHistoryToolCalls([], 'deepseek')).toBe('');
  });
});

describe('tool 侧历史结果编码', () => {
  it('deepseek：tool output 令牌包裹', () => {
    expect(
      encodeHistoryToolResults([{ name: 'read_file', text: '文件内容', index: 0 }], 'deepseek'),
    ).toBe('<｜tool▁output▁begin｜>文件内容<｜tool▁output▁end｜>');
  });

  it('deepseek：多条结果按换行连接', () => {
    const text = encodeHistoryToolResults(
      [
        { name: 'a', text: '一', index: 0 },
        { name: 'b', text: '二', index: 1 },
      ],
      'deepseek',
    );
    expect(text).toBe(
      '<｜tool▁output▁begin｜>一<｜tool▁output▁end｜>\n<｜tool▁output▁begin｜>二<｜tool▁output▁end｜>',
    );
  });

  it('kimi：Return of functions.id 形态', () => {
    expect(
      encodeHistoryToolResults([{ name: 'read_file', text: '内容', index: 0 }], 'kimi'),
    ).toBe('## Return of functions.read_file:0\n内容');
  });

  it('glm：observation 包裹 tool_response 形态', () => {
    expect(
      encodeHistoryToolResults([{ name: 'read_file', text: '内容', index: 0 }], 'glm'),
    ).toBe('<observation>\n<tool_response>\n内容\n</tool_response>\n</observation>');
  });

  it('llama/phi：通用 tool_response 形状', () => {
    expect(
      encodeHistoryToolResults([{ name: 'read_file', text: '内容', index: 0 }], 'llama'),
    ).toBe('<tool_response>\n内容\n</tool_response>');
  });

  it('异构回落方言（aly）：通用 tool_response 形状', () => {
    expect(
      encodeHistoryToolResults([{ name: 'read_file', text: '内容', index: 0 }], 'aly'),
    ).toBe('<tool_response>\n内容\n</tool_response>');
  });

  it('空结果列表返回空串', () => {
    expect(encodeHistoryToolResults([], 'deepseek')).toBe('');
  });
});
