/**
 * MiniMax tokenizer 族单测
 *
 * 覆盖：原生 MiniMax 编码可用时的本地精确计数、编码缺失时的降级、
 * 以及门面按 MiniMax 族路由而不再回退 OpenAI 后端。
 */
// info logger 在 electron 外不可用，测试内以空桩替换避免告警副作用
jest.mock('../../../../../logger', () => ({
  aiLogger: { warn: () => undefined },
}));

import { resetNativeAddonForTests, setNativeAddonForTests } from '../../../../native/nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from '../../../../native/__tests__/helpers/nativeTestApi';
import { minimaxTokenizerCounter } from '../minimaxTokenizerCounter';
import { countTokensSync } from '../tokenizerFacade';
import { invalidateFragmentTokens } from '../tokenizerFragmentCache';

/** 每段文本按 5 token 的桩计数（验证批量与逐段累加） */
function makeMiniMaxAddon(): void {
  setNativeAddonForTests(
    makeLoadedNative(
      makeNativeApi({
        Encoding: { MiniMax: 'MiniMax' },
        countTokens: (input) => (Array.isArray(input) ? input.length * 5 : 5),
      }),
    ),
  );
}

/** 每个用例后清空原生注入与分片缓存，避免跨用例污染 */
afterEach(() => {
  resetNativeAddonForTests();
  invalidateFragmentTokens();
});

describe('minimaxTokenizerCounter · 后端能力', () => {
  it('原生提供 MiniMax 编码时可用，并按批计数', () => {
    makeMiniMaxAddon();
    expect(minimaxTokenizerCounter.isAvailable()).toBe(true);
    expect(minimaxTokenizerCounter.count(['a', 'b'], { modelId: 'minimax-m3' })).toBe(10);
  });

  it('原生编码缺失时判定为不可用', () => {
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ Encoding: { O200kBase: 'O200kBase' } })));
    expect(minimaxTokenizerCounter.isAvailable()).toBe(false);
  });
});

describe('计量门面 · MiniMax 路由', () => {
  it('MiniMax 模型走 local-exact/native-minimax，不再回退 OpenAI 后端', () => {
    makeMiniMaxAddon();
    const outcome = countTokensSync({ modelId: 'minimax-m3', texts: ['alpha', 'beta'] });
    expect(outcome.level).toBe('local-exact');
    expect(outcome.exact).toBe(true);
    expect(outcome.source).toBe('native-minimax');
    expect(outcome.tokens).toBe(10);
    expect(outcome.degradeReason).toBeUndefined();
  });

  it('即使厂商标为 openai，MiniMax 模型仍按模型目录路由到原生后端', () => {
    makeMiniMaxAddon();
    const outcome = countTokensSync({ modelId: 'minimax-m3.1-flash', vendorId: 'openai', texts: ['gamma'] });
    expect(outcome.source).toBe('native-minimax');
    expect(outcome.level).toBe('local-exact');
  });

  it('原生编码缺失时降级到近似层并标注原因', () => {
    // info 显式注入不含 MiniMax 编码的原生桩，强制后端不可用，避免依赖宿主 addon 状态
    setNativeAddonForTests(makeLoadedNative(makeNativeApi({ Encoding: { O200kBase: 'O200kBase' } })));
    const outcome = countTokensSync({ modelId: 'minimax-m2.7', texts: ['delta probe text'] });
    expect(outcome.level).toBe('local-approx');
    expect(outcome.exact).toBe(false);
    expect(outcome.degradeReason).toBe('backend-unavailable');
  });
});
