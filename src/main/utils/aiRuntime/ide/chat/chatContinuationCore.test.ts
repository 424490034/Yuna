/**
 * chatContinuationCore 单测 — 截断续写与断流续写的消息构造
 */

import {
  buildContinuationMessages,
  buildMalformedFunctionCallInstruction,
  buildStreamDropContinueInstruction,
  buildStreamDropContinueMessages,
  CONTINUATION_INSTRUCTION,
  isMalformedFunctionCallError,
  MALFORMED_FUNCTION_CALL_INSTRUCTION,
  MALFORMED_FUNCTION_CALL_MAX_RETRIES,
  resolveContinuationDelta,
  STREAM_DROP_CONTINUE_INSTRUCTION,
} from './chatContinuationCore';

describe('chatContinuationCore', () => {
  const history = [
    { role: 'user', content: '你好' },
    { role: 'assistant', content: '你好！' },
  ] as const;

  it('buildContinuationMessages：历史 + 截断产出 + 继续指令', () => {
    const result = buildContinuationMessages([...history], '前半段内容');
    expect(result).toHaveLength(4);
    expect(result[2]).toEqual({ role: 'assistant', content: '前半段内容' });
    expect(result[3]).toEqual({ role: 'user', content: CONTINUATION_INSTRUCTION });
  });

  it('buildContinuationMessages：增量为空白时不追加空 assistant 消息', () => {
    const result = buildContinuationMessages([...history], '   ');
    expect(result).toHaveLength(3);
    expect(result[2].role).toBe('user');
  });

  it('buildStreamDropContinueInstruction：含尝试次数与不重复约束', () => {
    const instruction = buildStreamDropContinueInstruction(2, 3);
    expect(instruction).toContain(STREAM_DROP_CONTINUE_INSTRUCTION);
    expect(instruction).toContain('2/3');
  });

  it('buildStreamDropContinueMessages：接入本步半截文本与续写指令', () => {
    const result = buildStreamDropContinueMessages(
      [...history],
      [],
      '半句中断的回',
      buildStreamDropContinueInstruction(1, 3),
    );
    expect(result).toHaveLength(4);
    expect(result[2]).toEqual({ role: 'assistant', content: '半句中断的回' });
    expect(result[3].role).toBe('user');
    expect(String(result[3].content)).toContain('第 1/3 次续接');
  });

  it('buildStreamDropContinueMessages：半截文本为空时不追加空 assistant 消息', () => {
    const result = buildStreamDropContinueMessages([...history], [], '   ', '继续');
    expect(result).toHaveLength(3);
    expect(result[2]).toEqual({ role: 'user', content: '继续' });
  });

  it('buildStreamDropContinueMessages：已完成步骤产出接在历史之后', () => {
    const prior = [{ role: 'assistant', content: '已完成步骤文本' }] as const;
    const result = buildStreamDropContinueMessages([...history], [...prior], '本步半截', '继续');
    expect(result).toHaveLength(5);
    expect(result[2]).toEqual({ role: 'assistant', content: '已完成步骤文本' });
    expect(result[3]).toEqual({ role: 'assistant', content: '本步半截' });
  });
});


describe('畸形工具调用纠正续跑（畸形调用纠正语义）', () => {
  it('识别模型服务拒绝文本化调用的错误文本', () => {
    expect(isMalformedFunctionCallError('MALFORMED_FUNCTION_CALL: ...')).toBe(true);
    expect(isMalformedFunctionCallError('error: malformed function call')).toBe(true);
    expect(isMalformedFunctionCallError('malformed-function-call')).toBe(true);
    expect(isMalformedFunctionCallError('premature close')).toBe(false);
    expect(isMalformedFunctionCallError('unauthorized')).toBe(false);
  });

  it('纠正指令含原生调用约束与尝试次数阶梯', () => {
    expect(MALFORMED_FUNCTION_CALL_MAX_RETRIES).toBe(3);
    const instruction = buildMalformedFunctionCallInstruction(2, MALFORMED_FUNCTION_CALL_MAX_RETRIES);
    expect(instruction).toContain(MALFORMED_FUNCTION_CALL_INSTRUCTION);
    expect(instruction).toContain('2/3');
    expect(instruction).toContain('function-calling');
  });
});

describe('续写增量切分（防重复投喂）', () => {
  it('首轮续写投喂全部累计正文', () => {
    expect(resolveContinuationDelta('前半段', 0)).toEqual({ text: '前半段', sentChars: 3 });
  });

  it('后续续写只投喂新增部分：已投喂前段不重复进入请求', () => {
    const delta = resolveContinuationDelta('前半段后半段', 3);
    expect(delta).toEqual({ text: '后半段', sentChars: 6 });
  });

  it('无新增产出时投喂空串（不重投已有正文）', () => {
    expect(resolveContinuationDelta('前半段', 3)).toEqual({ text: '', sentChars: 3 });
  });

  it('游标越界（历史回退）按从头投喂兜底，保证不漏内容', () => {
    expect(resolveContinuationDelta('短文本', 99)).toEqual({ text: '短文本', sentChars: 3 });
  });

  it('连续两轮续写累计投喂等于完整正文（拼接无重复、无丢失）', () => {
    const first = resolveContinuationDelta('AAAA', 0);
    const second = resolveContinuationDelta('AAAABBBB', first.sentChars);
    expect(first.text + second.text).toBe('AAAABBBB');
  });
});
