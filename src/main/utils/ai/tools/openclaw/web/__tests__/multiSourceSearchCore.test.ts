/**
 * multiSourceSearchCore 测试 — 多源候选筛选、扇出合并与 url 去重
 */
import {
  dedupeByNormalUrl,
  mergeSearchSettled,
  selectMultiSourceCandidates,
  type MultiSourceProviderResult,
} from '../multiSourceSearchCore';

describe('selectMultiSourceCandidates', () => {
  it('仅保留已配置凭证的源并保持顺序', () => {
    const providers = [
      { id: 'a', apiKeys: ['k1'] },
      { id: 'b', apiKeys: [] },
      { id: 'c', apiKeys: ['k2', 'k3'] },
    ];
    expect(selectMultiSourceCandidates(providers).map((p) => p.id)).toEqual(['a', 'c']);
  });

  it('全部未配置 → 空数组（调用方回退单默认源）', () => {
    expect(selectMultiSourceCandidates([{ id: 'a', apiKeys: [] }])).toEqual([]);
  });
});

describe('mergeSearchSettled', () => {
  const r = (url: string) => ({ url });
  const ok = (providerId: string, urls: string[]): PromiseSettledResult<MultiSourceProviderResult<{ url: string }>> => ({
    status: 'fulfilled',
    value: { providerId, results: urls.map(r) },
  });
  const fail = (message: string): PromiseSettledResult<MultiSourceProviderResult<{ url: string }>> => ({
    status: 'rejected',
    reason: new Error(message),
  });

  it('成功源收集结果与 id，失败源归集错误', () => {
    const merged = mergeSearchSettled([ok('a', ['u1']), fail('boom'), ok('b', ['u2', 'u1'])]);
    expect(merged.results.map((x) => x.url)).toEqual(['u1', 'u2', 'u1']);
    expect(merged.providerIds).toEqual(['a', 'b']);
    expect(merged.errors).toEqual(['boom']);
  });

  it('成功但零结果的源不进入 providerIds', () => {
    const merged = mergeSearchSettled([ok('a', []), ok('b', ['u1'])]);
    expect(merged.providerIds).toEqual(['b']);
    expect(merged.results).toHaveLength(1);
  });

  it('全失败 → 结果为空且错误全量归集', () => {
    const merged = mergeSearchSettled([fail('e1'), fail('e2')]);
    expect(merged.results).toHaveLength(0);
    expect(merged.providerIds).toEqual([]);
    expect(merged.errors).toEqual(['e1', 'e2']);
  });
});

describe('dedupeByNormalUrl', () => {
  it('按小写 url 去重保留首个', () => {
    const deduped = dedupeByNormalUrl([
      { url: 'https://a.com/x' },
      { url: 'https://A.com/x' },
      { url: 'https://b.com/y' },
    ]);
    expect(deduped.map((x) => x.url)).toEqual(['https://a.com/x', 'https://b.com/y']);
  });
});
