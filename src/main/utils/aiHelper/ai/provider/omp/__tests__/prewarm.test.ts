/**
 * 连接预热单测：HEAD 建连 / 同 origin 节流 / 不支持或失败时 skipped
 *
 * @jest-environment node
 */
import {
  prewarmOmpProviderConnection,
  resetOmpPrewarmForTesting,
  type OmpPrewarmFetch,
} from '../prewarm';
import { getOmpProviderDefinition } from '../registry';
import type { OmpProviderDefinition } from '../types';

/** 读取定义（测试内缺失直接失败） */
function requireDefinition(id: string): OmpProviderDefinition {
  const definition = getOmpProviderDefinition(id);
  if (!definition) {
    throw new Error(`missing definition: ${id}`);
  }
  return definition;
}

/** 记录 HEAD 请求的 fetch 替身 */
function captureFetch(
  result: { throw?: boolean; status?: number } = {},
): {
  calls: Array<{ url: string; method: string }>;
  fetchImpl: OmpPrewarmFetch;
} {
  const calls: Array<{ url: string; method: string }> = [];
  const fetchImpl: OmpPrewarmFetch = async (input, init) => {
    calls.push({
      url: typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
      method: init?.method ?? 'GET',
    });
    if (result.throw) {
      throw new Error('connection refused');
    }
    return new Response(null, { status: result.status ?? 405 });
  };
  return { calls, fetchImpl };
}

afterEach(() => resetOmpPrewarmForTesting());

describe('prewarmOmpProviderConnection', () => {
  it('对端点 origin 发送 HEAD 并回传 prewarmed', async () => {
    const { calls, fetchImpl } = captureFetch();
    const result = await prewarmOmpProviderConnection({
      definition: requireDefinition('modal'),
      baseUrl: 'https://inference.example.modal.direct/v1',
      now: 1_000,
      fetchImpl,
    });
    expect(result).toEqual({
      status: 'prewarmed',
      origin: 'https://inference.example.modal.direct',
    });
    expect(calls).toEqual([
      { url: 'https://inference.example.modal.direct', method: 'HEAD' },
    ]);
  });

  it('同 origin 30s 内节流', async () => {
    const { calls, fetchImpl } = captureFetch();
    const definition = requireDefinition('bifrost');
    const baseUrl = 'http://127.0.0.1:8080/v1';
    await prewarmOmpProviderConnection({
      definition,
      baseUrl,
      now: 1_000,
      fetchImpl,
    });
    const second = await prewarmOmpProviderConnection({
      definition,
      baseUrl,
      now: 2_000,
      fetchImpl,
    });
    expect(second).toMatchObject({ status: 'skipped', reason: 'throttled' });
    expect(calls).toHaveLength(1);
  });

  it('不支持预热 / 缺端点 / 预热失败均返回 skipped', async () => {
    const noPrewarm: OmpProviderDefinition = {
      ...requireDefinition('modal'),
      supportsConnectionPrewarm: false,
    };
    expect(
      await prewarmOmpProviderConnection({
        definition: noPrewarm,
        baseUrl: 'https://example.test/v1',
      }),
    ).toEqual({ status: 'skipped', reason: 'prewarm_not_supported' });

    expect(
      await prewarmOmpProviderConnection({
        definition: requireDefinition('kiro'),
        env: {},
      }),
    ).toEqual({ status: 'skipped', reason: 'missing_base_url' });

    const failing = captureFetch({ throw: true });
    const failed = await prewarmOmpProviderConnection({
      definition: requireDefinition('bifrost'),
      baseUrl: 'http://127.0.0.1:8080/v1',
      now: 5_000,
      fetchImpl: failing.fetchImpl,
    });
    expect(failed).toMatchObject({ status: 'skipped', reason: 'prewarm_failed' });
  });
});
