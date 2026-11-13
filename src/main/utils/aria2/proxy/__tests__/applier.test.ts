import { AppliedProxyPolicy } from '../appliedProxyPolicy';
import { ProxyApplier } from '../applier';
import { normalizeProxySettings } from '../settings';
import type { ProxyBridgeManager } from '../bridgeManager';
import type { ProxySettings } from '../types';

/**
 * 创建代理设置
 * @param patch 覆盖字段
 * @returns 设置
 */
const createSettings = (patch: Partial<ProxySettings> = {}): ProxySettings =>
  normalizeProxySettings({
    enabled: true,
    protocol: 'http',
    host: '127.0.0.1',
    port: 8080,
    scopes: {
      download: true,
      updateApp: false,
      updateTrackers: false,
      plugins: false,
    },
    ...patch,
  });

/**
 * 创建桥接 mock
 * @returns 桥接
 */
const createBridge = () =>
  ({
    reconcile: jest.fn().mockResolvedValue(undefined),
    resolveForDownload: jest
      .fn()
      .mockResolvedValue({ allProxy: 'http://127.0.0.1:8080', noProxy: '' }),
    resolveForFetch: jest.fn().mockResolvedValue(null),
  }) as unknown as ProxyBridgeManager;

describe('ProxyApplier', () => {
  it('仅在作用域变化时应用对应代理', async () => {
    const bridge = createBridge();
    const applyDownloadProxy = jest.fn().mockResolvedValue(true);
    const invalidateTrackerProxy = jest.fn();
    const applyUpdateAppProxy = jest.fn().mockResolvedValue(undefined);
    const applier = new ProxyApplier({
      bridge,
      applyDownloadProxy,
      invalidateTrackerProxy,
      applyUpdateAppProxy,
    });

    const previous = createSettings({
      scopes: {
        download: true,
        updateApp: false,
        updateTrackers: false,
        plugins: false,
      },
    });
    const next = createSettings({
      scopes: {
        download: true,
        updateApp: true,
        updateTrackers: false,
        plugins: false,
      },
    });
    const report = await applier.apply(previous, next);
    expect(report.result.downloadProxy).toBe('unchanged');
    expect(applyDownloadProxy).not.toHaveBeenCalled();
    expect(applyUpdateAppProxy).toHaveBeenCalled();
  });

  it('下载代理不可用时返回 unavailable', async () => {
    const applier = new ProxyApplier({
      bridge: createBridge(),
      applyDownloadProxy: jest.fn().mockResolvedValue(false),
      invalidateTrackerProxy: jest.fn(),
    });
    const report = await applier.applyAll(createSettings());
    expect(report.result).toEqual({ downloadProxy: 'unavailable' });
  });
});

describe('AppliedProxyPolicy', () => {
  it('应用失败后关闭代理路由', async () => {
    const policy = new AppliedProxyPolicy();
    policy.commit({
      downloadProxy: 'http://old',
      downloadNoProxy: '',
      updateAppProxy: null,
      updateTrackersProxy: null,
      appliedAt: Date.now(),
      generation: 0,
    });
    await expect(
      policy.applyTransition(async () => {
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    expect(policy.isAvailable()).toBe(false);
    expect(policy.snapshot()).toBeNull();
  });
});
