/** 原生 token 适配层测试：模型映射、编码探测与回退 */
import { countTokens, countTokensWithFallback, isEncodingAvailable, mapModelToEncoding } from '../nativeTokenCore';
import { PiNativesError } from '../nativeTypes';
import { resetNativeAddonForTests, setNativeAddonForTests } from '../nativeAddonLoader';
import { makeLoadedNative, makeNativeApi } from './helpers/nativeTestApi';

/** 每个用例后清理注入 */
afterEach(() => {
  resetNativeAddonForTests();
});

describe('nativeTokenCore 模型映射', () => {
  it('OpenAI 新旧模型映射到 o200k/cl100k', () => {
    expect(mapModelToEncoding('gpt-4o-mini')).toBe('O200kBase');
    expect(mapModelToEncoding('gpt-5')).toBe('O200kBase');
    expect(mapModelToEncoding('o3-mini')).toBe('O200kBase');
    expect(mapModelToEncoding('gpt-4-turbo')).toBe('Cl100kBase');
    expect(mapModelToEncoding('gpt-3.5-turbo')).toBe('Cl100kBase');
  });

  it('国产与 Claude 族映射到对应编码', () => {
    expect(mapModelToEncoding('qwen3-32b')).toBe('Qwen3');
    expect(mapModelToEncoding('deepseek-chat')).toBe('DeepSeekV3');
    expect(mapModelToEncoding('kimi-k2')).toBe('KimiK2');
    expect(mapModelToEncoding('glm-4.5')).toBe('Glm5');
    expect(mapModelToEncoding('claude-3-opus')).toBe('ClaudeV3');
  });

  it('未知模型返回 null', () => {
    expect(mapModelToEncoding('unknown-model')).toBeNull();
  });
});

describe('nativeTokenCore 计数', () => {
  it('可用编码透传原生计数', () => {
    setNativeAddonForTests(
      makeLoadedNative(
        makeNativeApi({
          Encoding: { O200kBase: 'O200kBase', Cl100kBase: 'Cl100kBase' },
          countTokens: () => 7,
        }),
      ),
    );
    expect(isEncodingAvailable('O200kBase')).toBe(true);
    expect(countTokens('hello', 'O200kBase')).toBe(7);
  });

  it('缺失编码抛 EncodingUnavailable', () => {
    setNativeAddonForTests(
      makeLoadedNative(makeNativeApi({ Encoding: { O200kBase: 'O200kBase' } })),
    );
    expect(() => countTokens('hello', 'Qwen2')).toThrow(PiNativesError);
    try {
      countTokens('hello', 'Qwen2');
    } catch (error) {
      expect((error as PiNativesError).code).toBe('EncodingUnavailable');
    }
  });

  it('回退函数按数组元素求和', () => {
    setNativeAddonForTests(
      makeLoadedNative(makeNativeApi({ Encoding: { O200kBase: 'O200kBase' } })),
    );
    let calls = 0;
    const total = countTokensWithFallback(['a', 'bb'], 'Qwen2', (text) => {
      calls += 1;
      return text.length;
    });
    expect(total).toBe(3);
    expect(calls).toBe(2);
  });
});
