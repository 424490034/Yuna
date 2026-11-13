/**
 * 新增搜索源接入测试：注册表、候选链与显式选用
 * @jest-environment node
 */
import { KeenableProvider, SofyaProvider } from '../apiSourcesExtra';
import { isRegisteredProviderId, loadProvider } from '../registry';
import { planCandidateIds, runEngineSearch } from '../../engine';
import { KEENABLE_RESULTS, makeConfig, makeFetch } from './helpers/extraSources';

describe('新增搜索源接入注册表与引擎', () => {
  it('注册表包含两个新源并可加载', async () => {
    expect(isRegisteredProviderId('sofya')).toBe(true);
    expect(isRegisteredProviderId('keenable')).toBe(true);
    await expect(loadProvider('sofya')).resolves.toBeInstanceOf(SofyaProvider);
    await expect(loadProvider('keenable')).resolves.toBeInstanceOf(KeenableProvider);
  });

  it('配置 Key 后自动进入候选链', () => {
    const plan = planCandidateIds(undefined, makeConfig({ keysByProvider: { sofya: 'k', keenable: 'k' } }));
    expect(plan.slice(0, 2)).toEqual(['sofya', 'keenable']);
  });

  it('无 Key 时可显式选用 Keenable 公共端点', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = makeFetch([], KEENABLE_RESULTS);
    try {
      const outcome = await runEngineSearch({
        query: 'bun',
        providerId: 'keenable',
        count: 1,
        config: makeConfig(),
      });
      expect(outcome.providerId).toBe('keenable');
      expect(outcome.results).toHaveLength(1);
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('Sofya 无 Key 时显式选用给出缺失 Key 详情', async () => {
    const outcome = await runEngineSearch({
      query: 'bun',
      providerId: 'sofya',
      count: 1,
      config: makeConfig(),
    });
    expect(outcome.providerId).toBe('');
    expect(outcome.failures[0]).toMatchObject({ providerId: 'sofya', message: '未配置 API Key' });
  });
});
