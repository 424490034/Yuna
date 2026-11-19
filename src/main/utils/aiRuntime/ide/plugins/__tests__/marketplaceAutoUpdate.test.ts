/**
 * @jest-environment node
 */
// info 市场自动更新编排用例：off 不检查、notify 只报告、auto 自动升级、刷新失败不阻断
import {
  runMarketplaceAutoUpdate,
  selectStaleMarketplaceNames,
  type MarketplaceAutoUpdateDeps,
  type MarketplaceUpdateRow,
} from '../marketplaceAutoUpdate';

/** 构造一条升级行 */
function makeRow(pluginName: string): MarketplaceUpdateRow {
  return {
    marketplaceName: 'demo-market',
    pluginName,
    scope: 'user',
    from: '1.0.0',
    to: '2.0.0',
  };
}

/** 构造可控依赖 */
function makeDeps(overrides: Partial<MarketplaceAutoUpdateDeps> = {}): MarketplaceAutoUpdateDeps {
  return {
    refreshStale: jest.fn().mockResolvedValue(0),
    listUpdates: jest.fn().mockResolvedValue([]),
    upgrade: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe('runMarketplaceAutoUpdate', () => {
  test('off 模式不刷新不检查', async () => {
    const deps = makeDeps();
    const result = await runMarketplaceAutoUpdate({ mode: 'off', deps });
    expect(result).toMatchObject({ mode: 'off', skipped: 'disabled', updates: [], upgraded: [] });
    expect(deps.refreshStale).not.toHaveBeenCalled();
    expect(deps.listUpdates).not.toHaveBeenCalled();
  });

  test('notify 模式刷新后仅报告可用更新', async () => {
    const row = makeRow('demo');
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([row]) });
    const result = await runMarketplaceAutoUpdate({ mode: 'notify', deps });
    expect(deps.refreshStale).toHaveBeenCalledTimes(1);
    expect(deps.upgrade).not.toHaveBeenCalled();
    expect(result).toMatchObject({ mode: 'notify', updates: [row], upgraded: [] });
  });

  test('auto 模式逐条升级并汇总失败项', async () => {
    const first = makeRow('demo');
    const second = makeRow('broken');
    const upgrade = jest
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('integrity-failed'));
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([first, second]), upgrade });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.upgraded).toEqual([first]);
    expect(result.failed).toEqual([{ row: second, error: 'integrity-failed' }]);
  });

  test('刷新失败被吞掉，仍继续检查更新', async () => {
    const row = makeRow('demo');
    const deps = makeDeps({
      refreshStale: jest.fn().mockRejectedValue(new Error('offline')),
      listUpdates: jest.fn().mockResolvedValue([row]),
    });
    const result = await runMarketplaceAutoUpdate({ mode: 'notify', deps });
    expect(result).toMatchObject({ mode: 'notify', updates: [row] });
  });

  test('无可用更新时返回空结果且不升级', async () => {
    const deps = makeDeps();
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result).toMatchObject({ mode: 'auto', updates: [], upgraded: [], failed: [] });
    expect(deps.upgrade).not.toHaveBeenCalled();
  });
});

describe('selectStaleMarketplaceNames', () => {
  test('仅选出超过时效的条目', () => {
    const now = Date.parse('2026-11-18T00:00:00.000Z');
    const names = selectStaleMarketplaceNames(
      [
        { name: 'fresh', lastSyncedAt: '2026-11-17T23:00:00.000Z' },
        { name: 'stale', lastSyncedAt: '2026-11-16T00:00:00.000Z' },
        { name: 'invalid', lastSyncedAt: 'not-a-date' },
      ],
      { now, staleMs: 24 * 60 * 60 * 1000 },
    );
    expect(names).toEqual(['stale', 'invalid']);
  });
});
