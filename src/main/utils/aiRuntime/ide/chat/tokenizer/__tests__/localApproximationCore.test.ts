/**
 * 本地近似计量核心单测
 *
 * 覆盖字符级口径、离线词表计数、后端契约与词表缺失时的降级标记。
 */
import {
  APPROX_TOKENIZER_ERROR,
  APPROX_TOKENIZER_UNAVAILABLE,
  countApproxTokens,
  countApproxTokensDetailed,
  estimateApproxTokens,
  localApproximationCore,
} from '../localApproximationCore';
import type { TokenCountContext } from '../tokenizerTypes';

/** 计数上下文 */
const CONTEXT: TokenCountContext = { modelId: 'claude-sonnet-4-6', vendorId: 'anthropic' };

/** 对拍文本（中英混排） */
const MIXED_TEXT = 'The quick brown fox jumps over the lazy dog. 计量层按模型分桶校准。';

describe('estimateApproxTokens · 字符级口径', () => {
  it('空文本计数为 0', () => {
    expect(estimateApproxTokens('')).toBe(0);
  });

  it('CJK 表意字符按 1 token/字计', () => {
    expect(estimateApproxTokens('计量层')).toBe(3);
  });

  it('非 CJK 字符按 4 字符 1 token 折算并向上取整', () => {
    expect(estimateApproxTokens('abcd')).toBe(1);
    expect(estimateApproxTokens('abcde')).toBe(2);
  });

  it('中英混排按各自口径累加', () => {
    // 2 个 CJK 字 + 6 个非 CJK 字符
    expect(estimateApproxTokens('计量 hello')).toBe(4);
  });
});

describe('countApproxTokens · 离线词表计数', () => {
  it('多段文本计数为正数且不抛错', () => {
    const tokens = countApproxTokens(['hello world', '计量层']);
    expect(tokens).toBeGreaterThan(0);
  });

  it('空文本列表计数为 0', () => {
    expect(countApproxTokens([])).toBe(0);
  });

  it('与字符级口径处于同一量级', () => {
    const wordTableTokens = countApproxTokens([MIXED_TEXT]);
    const charTokens = estimateApproxTokens(MIXED_TEXT);
    expect(wordTableTokens).toBeGreaterThan(0);
    expect(charTokens).toBeGreaterThan(0);
    const ratio = wordTableTokens / charTokens;
    expect(ratio).toBeGreaterThan(0.2);
    expect(ratio).toBeLessThan(5);
  });

  it('词表可用时不标记降级', () => {
    const result = countApproxTokensDetailed([MIXED_TEXT]);
    expect(result.degraded).toBe(false);
    expect(result.degradeReason).toBeUndefined();
    expect(result.tokens).toBeGreaterThan(0);
  });
});

describe('localApproximationCore · 后端契约', () => {
  it('后端元信息与计量契约一致', () => {
    expect(localApproximationCore.id).toBe('bpe-lite');
    expect(localApproximationCore.families).toEqual(['anthropic']);
    expect(localApproximationCore.level).toBe('local-approx');
  });

  it('近似层恒为可用（末级兜底）', () => {
    expect(localApproximationCore.isAvailable()).toBe(true);
    expect(localApproximationCore.isAvailable(CONTEXT)).toBe(true);
  });

  it('count 返回正数 token 总量', () => {
    const tokens = localApproximationCore.count(['hello world'], CONTEXT);
    expect(tokens).toBeGreaterThan(0);
  });
});

describe('本地近似层 · 词表缺失时的降级', () => {
  it('词表模块缺失时回落字符级口径并标记降级', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('node:module', () => ({
        createRequire: () => () => {
          throw new Error('词表模块缺失');
        },
      }));
      const mod = await import('../localApproximationCore');
      const result = mod.countApproxTokensDetailed(['hello world 计量层']);
      expect(result.degraded).toBe(true);
      expect(result.degradeReason).toBe(APPROX_TOKENIZER_UNAVAILABLE);
      expect(result.tokens).toBeGreaterThan(0);
    });
    jest.dontMock('node:module');
    jest.resetModules();
  });

  it('词表运行异常时同样回落字符级口径', async () => {
    await jest.isolateModulesAsync(async () => {
      jest.doMock('node:module', () => ({
        createRequire: () => () => ({
          countTokens: () => {
            throw new Error('词表解析失败');
          },
        }),
      }));
      const mod = await import('../localApproximationCore');
      const result = mod.countApproxTokensDetailed(['hello world']);
      expect(result.degraded).toBe(true);
      expect(result.degradeReason).toBe(APPROX_TOKENIZER_ERROR);
      expect(result.tokens).toBeGreaterThan(0);
    });
    jest.dontMock('node:module');
    jest.resetModules();
  });
});
