import { resolveIdeSendMaxOutputTokens } from '../ideOutputBudgetCore';

// info 估算口径（contextCompressor.estimateTokens）：英文/符号 0.3 token/字符，role 计 1 token，
// info 全量本地计数再上浮 1/10（tokenizer 误差边距）。
// info 1000 个 ASCII 字符 → 300 + 1（role）= 301 → 上浮 → 332。
const MESSAGES = [{ role: 'user' as const, content: 'A'.repeat(1000) }];

describe('resolveIdeSendMaxOutputTokens', () => {
  it('未超窗时原样返回请求的输出上限', () => {
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 10000,
      requestedMaxOutputTokens: 4000,
      messages: MESSAGES,
    });
    expect(result).toBe(4000);
  });

  it('超窗时压到「窗口 − prompt 估算 − 64 头寸」', () => {
    // info room = 2000 − 332 − 64 = 1604，小于请求的 1800 且高于下限 1024
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 2000,
      requestedMaxOutputTokens: 1800,
      messages: MESSAGES,
    });
    expect(result).toBe(1604);
  });

  it('剩余空间不足时收敛到下限 1024', () => {
    // info room = 1000 − 332 − 64 = 604 < 1024
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 1000,
      requestedMaxOutputTokens: 4000,
      messages: MESSAGES,
    });
    expect(result).toBe(1024);
  });

  it('系统提示词与工具定义计入 prompt 量', () => {
    // info system 300 + 工具 name/description 计入 → 窗口内可容纳的输出上限被进一步压低
    const withSystem = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 2000,
      requestedMaxOutputTokens: 1800,
      systemPrompt: 'A'.repeat(1000),
      messages: MESSAGES,
    });
    const withoutSystem = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 2000,
      requestedMaxOutputTokens: 1800,
      messages: MESSAGES,
    });
    expect(withSystem).toBeLessThan(withoutSystem as number);
    // info room = 2000 − (300 + 301) × 1.1（上浮） − 64 = 2000 − 662 − 64 = 1274
    expect(withSystem).toBe(1274);
  });

  it('窗口未知（<= 0）时不做拟合', () => {
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 0,
      requestedMaxOutputTokens: 4000,
      messages: MESSAGES,
    });
    expect(result).toBe(4000);
  });

  it('未给出输出上限时保持省略（返回 undefined）', () => {
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 10000,
      messages: MESSAGES,
    });
    expect(result).toBeUndefined();
  });

  it('思考约束存在时原样返回约束值，不参与窗口拟合', () => {
    // info Anthropic thinking 要求 max_tokens > budget_tokens，拟合压破约束会触发 400
    const result = resolveIdeSendMaxOutputTokens({
      contextWindowTokens: 1000,
      requestedMaxOutputTokens: 4000,
      thinkingConstraintMaxOutputTokens: 8000,
      messages: MESSAGES,
    });
    expect(result).toBe(8000);
  });
});
