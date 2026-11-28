/**
 * @jest-environment node
 */
// 目录物化策略隔离 / 失败不覆盖成功 / 冷启动单飞与失败重试

import { IDE_YUNA_SETTINGS_GLOBAL_KEY } from '../../../../aiRuntime/ide/chat/ideYunaSettingsStore';
import {
  readCatalogDomainFromStore,
  resetProviderModelCatalogStorageForTest,
  writeCatalogDomainToStore,
} from '../providerModelCatalogStorage';
import {
  discoverProviderModelCatalog,
  getProviderModelDiscoveryFailure,
  readProviderModelCatalog,
  recordProviderModelDiscoveryFailure,
  recordProviderModelDiscoveryForPolicy,
  resetProviderModelDiscoveryCoordinatorForTest,
  resetProviderModelCatalogHydrationForTest,
  retryProviderModelDiscovery,
  shouldRetryProviderModelDiscovery,
} from '../providerModelCatalogStore';
import {
  MODEL_MATERIALIZATION_POLICY_ENV,
  resolveModelMaterializationPolicy,
} from '../providerModelCatalogCore';
import { clearDiscoveredModelRegistry } from '../discoveredModelRegistry';
import { clearDiscoveredPricingRegistry } from '../../../../aiRuntime/ide/stats/discoveredPricingRegistry';

/** 重置存储与内存索引 */
function resetAll(): void {
  delete (globalThis as Record<string, unknown>)[IDE_YUNA_SETTINGS_GLOBAL_KEY];
  resetProviderModelCatalogStorageForTest();
  resetProviderModelCatalogHydrationForTest();
  resetProviderModelDiscoveryCoordinatorForTest();
  clearDiscoveredModelRegistry();
  clearDiscoveredPricingRegistry();
}

/** 读取原始目录域 */
function readDomain(): Record<string, unknown> {
  return readCatalogDomainFromStore();
}

/** 手动写入目录域（模拟旧版直存形状） */
function writeDomain(domain: Record<string, unknown>): void {
  writeCatalogDomainToStore(domain);
}

/** 延迟控制 */
function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

beforeEach(() => {
  resetAll();
  delete process.env[MODEL_MATERIALIZATION_POLICY_ENV];
});

describe('物化策略键', () => {
  it('同一 provider 不同策略互不覆盖', () => {
    recordProviderModelDiscoveryForPolicy({
      providerId: 'prov-1',
      materializationPolicy: 'policy-a',
      fresh: [{ id: 'm-a', name: 'A' }],
      now: 1000,
    });
    recordProviderModelDiscoveryForPolicy({
      providerId: 'prov-1',
      materializationPolicy: 'policy-b',
      fresh: [{ id: 'm-b', name: 'B' }],
      now: 2000,
    });

    expect(readProviderModelCatalog('prov-1', 'policy-a')?.models.map((m) => m.id)).toEqual(['m-a']);
    expect(readProviderModelCatalog('prov-1', 'policy-b')?.models.map((m) => m.id)).toEqual(['m-b']);
    // 写 B 后 A 仍在
    recordProviderModelDiscoveryForPolicy({
      providerId: 'prov-1',
      materializationPolicy: 'policy-b',
      fresh: [{ id: 'm-b', name: 'B2' }],
      now: 3000,
    });
    expect(readProviderModelCatalog('prov-1', 'policy-a')?.models.map((m) => m.id)).toEqual(['m-a']);
  });

  it('旧版 provider 直存目录按缺省策略读取，写入新策略不丢旧行', () => {
    writeDomain({
      'prov-legacy': {
        models: [{ id: 'm-old', lastSeenAt: 1, missCount: 0 }],
        updatedAt: 1,
      },
    });
    expect(readProviderModelCatalog('prov-legacy')?.models.map((m) => m.id)).toEqual(['m-old']);

    recordProviderModelDiscoveryForPolicy({
      providerId: 'prov-legacy',
      materializationPolicy: 'policy-new',
      fresh: [{ id: 'm-new' }],
      now: 2,
    });
    expect(readProviderModelCatalog('prov-legacy')?.models.map((m) => m.id)).toEqual(['m-old']);
    expect(
      readProviderModelCatalog('prov-legacy', 'policy-new')?.models.map((m) => m.id),
    ).toEqual(['m-new']);
    const domain = readDomain()['prov-legacy'] as Record<string, unknown>;
    expect(Object.keys(domain).sort()).toEqual(['default', 'policy-new']);
  });

  it('策略解析按协议/端点/版本区分并支持环境覆盖', () => {
    const first = resolveModelMaterializationPolicy({
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.example.com/v1/',
      buildVersion: '1.0.0',
    });
    const second = resolveModelMaterializationPolicy({
      apiProtocol: 'anthropic-messages',
      baseUrl: 'https://api.example.com/v1/',
      buildVersion: '1.0.0',
    });
    expect(first).not.toBe(second);
    // info 端点与构建版本同样参与身份键，任一维度变化都切换到独立缓存行
    const otherBaseUrl = resolveModelMaterializationPolicy({
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.example.com/v2/',
      buildVersion: '1.0.0',
    });
    const otherVersion = resolveModelMaterializationPolicy({
      apiProtocol: 'openai-completions',
      baseUrl: 'https://api.example.com/v1/',
      buildVersion: '1.1.0',
    });
    expect(otherBaseUrl).not.toBe(first);
    expect(otherVersion).not.toBe(first);
    process.env[MODEL_MATERIALIZATION_POLICY_ENV] = 'forced-policy';
    expect(
      resolveModelMaterializationPolicy({ apiProtocol: 'openai-completions' }),
    ).toBe('forced-policy');
  });
});

describe('失败不覆盖成功', () => {
  it('发现失败只记录状态，保留既有成功目录', () => {
    recordProviderModelDiscoveryForPolicy({
      providerId: 'prov-fail',
      fresh: [{ id: 'm-ok' }],
      now: 1000,
    });
    const failure = recordProviderModelDiscoveryFailure({
      providerId: 'prov-fail',
      message: 'boom',
      now: 2000,
    });
    expect(failure.message).toBe('boom');
    expect(getProviderModelDiscoveryFailure({ providerId: 'prov-fail' })?.message).toBe('boom');
    expect(readProviderModelCatalog('prov-fail')?.models.map((m) => m.id)).toEqual(['m-ok']);
  });
});

describe('冷启动发现单飞与失败重试', () => {
  it('同一 provider + 策略并发发现只请求一次', async () => {
    const gate = deferred<string[]>();
    let calls = 0;
    const discover = () => {
      calls += 1;
      return gate.promise.then((ids) => ids.map((id) => ({ id })));
    };

    const first = discoverProviderModelCatalog({ providerId: 'prov-sf', discover, now: 1000 });
    const second = discoverProviderModelCatalog({ providerId: 'prov-sf', discover, now: 1000 });
    expect(calls).toBe(1);
    gate.resolve(['m-1']);
    const [catalogA, catalogB] = await Promise.all([first, second]);
    expect(catalogA).toBe(catalogB);
    expect(catalogA.models.map((m) => m.id)).toEqual(['m-1']);
  });

  it('不同策略并发不合并', async () => {
    let calls = 0;
    const discover = async () => {
      calls += 1;
      return [{ id: `m-${calls}` }];
    };
    const [a, b] = await Promise.all([
      discoverProviderModelCatalog({
        providerId: 'prov-multi',
        materializationPolicy: 'p-a',
        discover,
      }),
      discoverProviderModelCatalog({
        providerId: 'prov-multi',
        materializationPolicy: 'p-b',
        discover,
      }),
    ]);
    expect(calls).toBe(2);
    expect(a.materializationPolicy).toBe('p-a');
    expect(b.materializationPolicy).toBe('p-b');
  });

  it('失败后未到间隔不重试，到期后重试成功并清除失败状态', async () => {
    await expect(
      discoverProviderModelCatalog({
        providerId: 'prov-retry',
        now: 1000,
        discover: async () => {
          throw new Error('offline');
        },
      }),
    ).rejects.toThrow('offline');

    expect(shouldRetryProviderModelDiscovery({ providerId: 'prov-retry', now: 60_999 })).toBe(false);
    let calls = 0;
    const notDue = retryProviderModelDiscovery({
      providerId: 'prov-retry',
      now: 60_999,
      discover: async () => {
        calls += 1;
        return [{ id: 'm-late' }];
      },
    });
    expect(notDue).toBeUndefined();
    expect(calls).toBe(0);

    const due = retryProviderModelDiscovery({
      providerId: 'prov-retry',
      now: 61_000,
      discover: async () => {
        calls += 1;
        return [{ id: 'm-late' }];
      },
    });
    await expect(due).resolves.toMatchObject({ models: [{ id: 'm-late' }] });
    expect(calls).toBe(1);
    expect(getProviderModelDiscoveryFailure({ providerId: 'prov-retry' })).toBeUndefined();
    expect(readProviderModelCatalog('prov-retry')?.models.map((m) => m.id)).toEqual(['m-late']);
  });
});
