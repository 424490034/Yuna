import {
  countCjkChars,
  computeReserveTokens,
  DEFAULT_IDE_CONTEXT_WINDOW_TOKENS,
  DEFAULT_RESERVE_TOKENS,
  estimateIdeaTextTokens,
  MAX_IDE_CONTEXT_WINDOW_TOKENS,
  heuristicContextWindowTokens,
  resolveBudgetReserve,
} from '../ideContextWindow';

describe('heuristicContextWindowTokens 模型家族上下文窗口启发式', () => {
  it('deepseek-v4 系列（含带后缀版本号）为 1M', () => {
    expect(heuristicContextWindowTokens('deepseek-v4-flash')).toBe(1_048_576);
    expect(heuristicContextWindowTokens('deepseek-v4.1-flash')).toBe(1_048_576);
    expect(heuristicContextWindowTokens('deepseek-v4.2')).toBe(1_048_576);
  });

  it('deepseek 其余系列为 128k', () => {
    expect(heuristicContextWindowTokens('deepseek-v3.2-flash')).toBe(128_000);
    expect(heuristicContextWindowTokens('deepseek-r1')).toBe(128_000);
    expect(heuristicContextWindowTokens('deepseek-chat')).toBe(128_000);
  });

  it('glm 5.2+ 为 1M，其余 glm 为 128k', () => {
    expect(heuristicContextWindowTokens('glm-5.3-flash')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('glm-5.3')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('glm-5.2')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('glm-5')).toBe(128_000);
    expect(heuristicContextWindowTokens('glm-4-plus')).toBe(128_000);
    expect(heuristicContextWindowTokens('glm-4.5-flash')).toBe(128_000);
  });

  it('claude 全系为 200k', () => {
    expect(heuristicContextWindowTokens('claude-sonnet-4-7')).toBe(200_000);
    expect(heuristicContextWindowTokens('claude-opus-4-7')).toBe(200_000);
    expect(heuristicContextWindowTokens('claude-haiku-4-5')).toBe(200_000);
    expect(heuristicContextWindowTokens('claude-3-5-sonnet')).toBe(200_000);
    expect(heuristicContextWindowTokens('claude-sonnet-4')).toBe(200_000);
  });

  it('gpt / o 系列分代窗口', () => {
    expect(heuristicContextWindowTokens('gpt-4.1')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('gpt-4.5-preview')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('gpt-5')).toBe(272_000);
    expect(heuristicContextWindowTokens('gpt-4o')).toBe(128_000);
    expect(heuristicContextWindowTokens('gpt-3.5-turbo')).toBe(16_000);
    expect(heuristicContextWindowTokens('o1')).toBe(200_000);
    expect(heuristicContextWindowTokens('o3-mini')).toBe(200_000);
    expect(heuristicContextWindowTokens('o4-mini')).toBe(200_000);
  });

  it('gemini 全系为 1M', () => {
    expect(heuristicContextWindowTokens('gemini-3-pro')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('gemini-2.5-flash')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('gemini-1.5-pro')).toBe(1_000_000);
  });

  it('qwen / mistral / minimax / kimi 家族窗口', () => {
    expect(heuristicContextWindowTokens('qwen3-max')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('qwen2.5-coder')).toBe(128_000);
    expect(heuristicContextWindowTokens('qwen-turbo')).toBe(128_000);
    expect(heuristicContextWindowTokens('mistral-large-latest')).toBe(256_000);
    expect(heuristicContextWindowTokens('mistral-small-latest')).toBe(128_000);
    expect(heuristicContextWindowTokens('mistral-medium')).toBe(128_000);
    expect(heuristicContextWindowTokens('minimax-m1')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('minimax-m2-flash')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('minimax-text')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('kimi-k2')).toBe(128_000);
    expect(heuristicContextWindowTokens('kimi-latest')).toBe(128_000);
  });

  it('大小写不敏感', () => {
    expect(heuristicContextWindowTokens('DeepSeek-V4-Flash')).toBe(1_048_576);
    expect(heuristicContextWindowTokens('GLM-4-PLUS')).toBe(128_000);
  });

  it('未知模型返回 undefined', () => {
    expect(heuristicContextWindowTokens('unknown-model-xyz')).toBeUndefined();
    expect(heuristicContextWindowTokens('')).toBeUndefined();
  });

  it('带 provider 前缀的请求名取尾段匹配（本地 provider 路径口径一致）', () => {
    expect(heuristicContextWindowTokens('custom-abc/deepseek-v4.1-flash')).toBe(1_048_576);
    expect(heuristicContextWindowTokens('ocp-account-1/deepseek-v3.2-flash')).toBe(128_000);
    expect(heuristicContextWindowTokens('custom-abc/glm-5.3-flash')).toBe(1_000_000);
    expect(heuristicContextWindowTokens('custom-abc/gemini-2.5-pro')).toBe(1_000_000);
    // info 尾段本身未知仍回退 undefined（不误命中）
    expect(heuristicContextWindowTokens('custom-abc/unknown-xyz')).toBeUndefined();
  });

  it('常量默认值与 1M 上限', () => {
    expect(DEFAULT_IDE_CONTEXT_WINDOW_TOKENS).toBe(200_000);
    expect(MAX_IDE_CONTEXT_WINDOW_TOKENS).toBe(1_000_000);
  });

  it('CJK 文本 token 估算（1 字 ≈ 1 token，其余 chars/4；与主进程压缩估算同口径）', () => {
    expect(countCjkChars('你好世界')).toBe(4);
    expect(countCjkChars('abc')).toBe(0);
    // 纯 ASCII：chars/4
    expect(estimateIdeaTextTokens('abcd')).toBe(1);
    // CJK：逐字 1 token
    expect(estimateIdeaTextTokens('你好世界')).toBe(4);
    // 混合：CJK 计 1/字，其余 chars/4
    expect(estimateIdeaTextTokens('你好ab')).toBe(2 + 1);
    expect(estimateIdeaTextTokens('')).toBe(0);
  });
});

describe('resolveBudgetReserve 预留 provenance', () => {
  it('比例胜出时 source=ratio', () => {
    const result = resolveBudgetReserve(200_000);
    expect(result.reserveTokens).toBe(30_000);
    expect(result.source).toBe('ratio');
  });

  it('配置值胜出时 source=configured', () => {
    const result = resolveBudgetReserve(200_000, 40_000);
    expect(result.reserveTokens).toBe(40_000);
    expect(result.source).toBe('configured');
  });

  it('小窗口回退比例预留并标记 ratio', () => {
    const result = resolveBudgetReserve(4_000);
    expect(result.source).toBe('ratio');
    expect(result.reserveTokens).toBeLessThanOrEqual(4_000);
  });

  it('computeReserveTokens 与 provenance 数值一致', () => {
    expect(computeReserveTokens(60_000)).toBe(DEFAULT_RESERVE_TOKENS);
    expect(computeReserveTokens(60_000)).toBe(resolveBudgetReserve(60_000).reserveTokens);
  });
});
