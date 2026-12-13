/**
 * @jest-environment node
 */
// info tokenCounterCore 单测：native 编码映射 / 未知族 o200k 兜底 / 三模式永不低估 / 输出预算收敛
import {
  fitOutputTokensToContextWindow,
  resolveTokenCountMode,
  tokenizerEncodingForModel,
  countTextTokensApprox,
  TOKENIZER_FAMILY_ENCODINGS,
  type TokenCountMode,
} from '../../../core/tokenCounterCore';

describe('tokenizerEncodingForModel（native 编码映射）', () => {
  it('目录已知族映射到 native 编码标识', () => {
    expect(tokenizerEncodingForModel('claude-v3')).toBe('claude-v3');
    expect(tokenizerEncodingForModel('o200k')).toBe('o200k');
    expect(tokenizerEncodingForModel('deepseek-v3')).toBe('deepseek-v3');
  });

  it('未知族兜底 o200k（蓝本未知族一律 o200k_base）', () => {
    expect(tokenizerEncodingForModel('mystery-tokenizer')).toBe('o200k');
    expect(tokenizerEncodingForModel(undefined)).toBe('o200k');
    expect(tokenizerEncodingForModel(null)).toBe('o200k');
  });

  it('编码映射表锚定（已知族集合含新增近似族）', () => {
    expect(Object.keys(TOKENIZER_FAMILY_ENCODINGS).sort()).toEqual(
      [
        'claude-v3',
        'claude-v47',
        'claude-v5',
        'claude-v5-sonnet',
        'cl100k',
        'deepseek-v3',
        'gemini4',
        'gemma3',
        'gemma4',
        'glm5',
        'kimi-k2',
        'llama4',
        'minimax',
        'muse',
        'o200k',
        'qwen3',
      ].sort(),
    );
  });

  it('新增 tokenizer 族显式降级 o200k（无 native rank 表，按近似计量）', () => {
    for (const family of ['gemini4', 'gemma3', 'gemma4', 'llama4', 'muse']) {
      expect(tokenizerEncodingForModel(family)).toBe('o200k');
    }
  });

  it('MiniMax 映射到自身编码标识，不回退 o200k', () => {
    expect(tokenizerEncodingForModel('minimax')).toBe('minimax');
  });
});

describe('resolveTokenCountMode（三模式）', () => {
  it('strict/upperbound 落 addon 未识别时用原始字节长（永不低估）', () => {
    expect(resolveTokenCountMode({ mode: 'strict', addonRecognized: false, bytes: 100 })).toBe(100);
    expect(resolveTokenCountMode({ mode: 'upperbound', addonRecognized: false, bytes: 100 })).toBe(100);
  });

  it('approximate 落 bytes/4 估算', () => {
    expect(resolveTokenCountMode({ mode: 'approximate', addonRecognized: false, bytes: 100 })).toBe(25);
  });

  it('addon 已识别时不做兜底折算（返回 0 哨兵表示走 native 计数结果）', () => {
    expect(resolveTokenCountMode({ mode: 'strict', addonRecognized: true, bytes: 100 })).toBe(0);
  });

  it('TokenCountMode 类型三态锚定', () => {
    const modes: TokenCountMode[] = ['strict', 'approximate', 'upperbound'];
    expect(modes).toHaveLength(3);
  });
});

describe('countTextTokensApprox（近似计数）', () => {
  it('ASCII chars/4；CJK 每字 1 token（与项目 estimateTextTokens 同口径）', () => {
    expect(countTextTokensApprox('abcd')).toBe(1);
    expect(countTextTokensApprox('abcd'.repeat(10))).toBe(10);
    expect(countTextTokensApprox('中文文本')).toBe(4);
    // info 2 CJK + 4 ascii → 2 + ceil(4/4)=1 → 3
    expect(countTextTokensApprox('中文abcd')).toBe(3);
  });

  it('空串零 token', () => {
    expect(countTextTokensApprox('')).toBe(0);
  });
});

describe('fitOutputTokensToContextWindow（输出预算收敛）', () => {
  const base = { contextWindow: 100000, maxTokens: 32000 };

  it('窗口余量充足时请求 cap 原样返回', () => {
    expect(fitOutputTokensToContextWindow({ ...base, promptTokens: 10000 })).toBe(32000);
  });

  it('窗口紧张时收敛为余量减 headway；余量低于下限取下限 1024', () => {
    // info 余量 2000 - headway 64 = 1936
    expect(fitOutputTokensToContextWindow({ ...base, promptTokens: 98000 })).toBe(1936);
    // info 余量 0 → 下限 1024（窗口近满时轮次以 length 停而非 400 拒绝）
    expect(fitOutputTokensToContextWindow({ ...base, promptTokens: 100000 })).toBe(1024);
  });

  it('无窗口/无请求 cap/非正窗口时原样返回（不收敛）', () => {
    expect(
      fitOutputTokensToContextWindow({ contextWindow: undefined, maxTokens: 32000, promptTokens: 99000 }),
    ).toBe(32000);
    expect(fitOutputTokensToContextWindow({ ...base, maxTokens: undefined, promptTokens: 99000 })).toBeUndefined();
    expect(fitOutputTokensToContextWindow({ ...base, contextWindow: 0, promptTokens: 99000 })).toBe(32000);
  });
});
