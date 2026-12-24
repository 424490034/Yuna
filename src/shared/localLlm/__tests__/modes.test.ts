import { modeSamplingRequestFields } from '../modes';

describe('modeSamplingRequestFields 采样参数透传', () => {
  it('显式 seed 与高级采样字段优先，max_tokens 为 0 时不写上限', () => {
    const r = modeSamplingRequestFields({ seed: 42, top_k: 40, min_p: 0.05, repeat_penalty: 1.1, max_tokens: 0 }, { maxTokens: 1024, seed: 999 });
    expect(r.seed).toBe(42);
    expect(r.top_k).toBe(40);
    expect(r.min_p).toBe(0.05);
    expect(r.repeat_penalty).toBe(1.1);
    expect(r.max_tokens).toBeUndefined();
  });
  it('未配置时使用兜底默认上限与种子', () => {
    expect(modeSamplingRequestFields({}, { maxTokens: 1024, seed: 7 })).toMatchObject({ max_tokens: 1024, seed: 7 });
  });
});

import { modeSamplingRequestFields } from '../modes';
describe('modeSamplingRequestFields 采样参数透传', () => {
  it('显式 seed 与高级采样字段优先，max_tokens 为 0 时不写上限', () => {
    const r = modeSamplingRequestFields({ seed: 42, top_k: 40, min_p: 0.05, repeat_penalty: 1.1, max_tokens: 0 }, { maxTokens: 1024, seed: 999 });
    expect(r.seed).toBe(42);
    expect(r.top_k).toBe(40);
    expect(r.min_p).toBe(0.05);
    expect(r.repeat_penalty).toBe(1.1);
    expect(r.max_tokens).toBeUndefined();
  });
  it('未配置时使用兜底默认上限与种子', () => {
    expect(modeSamplingRequestFields({}, { maxTokens: 1024, seed: 7 })).toMatchObject({ max_tokens: 1024, seed: 7 });
  });
});
