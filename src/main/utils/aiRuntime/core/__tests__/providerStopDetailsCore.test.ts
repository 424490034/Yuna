// info providerStopDetailsCore 单测：结束明细归一化读取与推理抽取分类
import {
  isReasoningExtractionStop,
  readProviderStopDetails,
} from '../providerStopDetailsCore';

describe('readProviderStopDetails', () => {
  it('读取嵌套 stopDetails 的 type/category/explanation', () => {
    expect(
      readProviderStopDetails({
        stopDetails: {
          type: 'refusal',
          category: 'reasoning_extraction',
          explanation: 'reasoning leaked',
        },
      }),
    ).toEqual({
      type: 'refusal',
      category: 'reasoning_extraction',
      explanation: 'reasoning leaked',
    });
  });

  it('兼容 stop_details 与 providerMetadata.anthropic 嵌套', () => {
    expect(
      readProviderStopDetails({ stop_details: { category: 'reasoning_extraction' } }),
    ).toEqual({ category: 'reasoning_extraction' });
    expect(
      readProviderStopDetails({
        providerMetadata: { anthropic: { stop_details: { type: 'sensitive' } } },
      }),
    ).toEqual({ type: 'sensitive' });
  });

  it('读取顶层 stopType / stopReason / category', () => {
    expect(
      readProviderStopDetails({ stopType: 'refusal', stopReason: 'refusal', category: 'x' }),
    ).toEqual({ type: 'refusal', category: 'x', stopReason: 'refusal' });
  });

  it('无任何字段或非对象返回 undefined', () => {
    expect(readProviderStopDetails(undefined)).toBeUndefined();
    expect(readProviderStopDetails('plain text')).toBeUndefined();
    expect(readProviderStopDetails({})).toBeUndefined();
  });

  it('沿 cause 链读取底层错误携带的结束明细', () => {
    expect(
      readProviderStopDetails({
        message: 'wrapped',
        cause: {
          message: 'inner',
          cause: { stopDetails: { category: 'reasoning_extraction' } },
        },
      }),
    ).toEqual({ category: 'reasoning_extraction' });
  });
});

describe('isReasoningExtractionStop', () => {
  it('仅 category=reasoning_extraction 命中', () => {
    expect(isReasoningExtractionStop({ category: 'reasoning_extraction' })).toBe(true);
    expect(isReasoningExtractionStop({ category: ' reasoning_extraction ' })).toBe(true);
    expect(isReasoningExtractionStop({ category: 'refusal' })).toBe(false);
    expect(isReasoningExtractionStop(undefined)).toBe(false);
  });
});
