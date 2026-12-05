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

  test('auto 模式默认跳过未信任来源并记录 blocked', async () => {
    const trusted = makeRow('trusted');
    trusted.marketplaceName = 'trusted-market';
    const untrusted = makeRow('untrusted');
    untrusted.marketplaceName = 'unregistered-market';
    const isTrustedSource = jest.fn((row: MarketplaceUpdateRow) => row.marketplaceName === 'trusted-market');
    const deps = makeDeps({
      listUpdates: jest.fn().mockResolvedValue([trusted, untrusted]),
      isTrustedSource,
    });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.upgraded).toEqual([trusted]);
    expect(result.blocked).toEqual([{ row: untrusted, reason: 'untrusted-marketplace-source' }]);
    expect(deps.upgrade).toHaveBeenCalledTimes(1);
  });

  test('显式开启后允许升级未信任来源', async () => {
    const untrusted = makeRow('untrusted');
    untrusted.marketplaceName = 'unregistered-market';
    const deps = makeDeps({
      listUpdates: jest.fn().mockResolvedValue([untrusted]),
      isTrustedSource: jest.fn().mockReturnValue(false),
    });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps, allowUntrustedSources: true });
    expect(result.upgraded).toEqual([untrusted]);
    expect(result.blocked).toEqual([]);
  });

  test('notify 模式仍报告未信任来源的可用更新', async () => {
    const untrusted = makeRow('untrusted');
    untrusted.marketplaceName = 'unregistered-market';
    const deps = makeDeps({
      listUpdates: jest.fn().mockResolvedValue([untrusted]),
      isTrustedSource: jest.fn().mockReturnValue(false),
    });
    const result = await runMarketplaceAutoUpdate({ mode: 'notify', deps });
    expect(result.updates).toEqual([untrusted]);
    expect(result.upgraded).toEqual([]);
    expect(result.blocked).toEqual([]);
    expect(result.versionSkipped).toEqual([]);
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  test('auto 模式拒绝降级、同版本与非法版本并回传可读原因', async () => {
    const downgrade = makeRow('downgrade');
    downgrade.from = '2.0.0';
    downgrade.to = '1.0.0';
    const same = makeRow('same');
    same.from = '1.0.0';
    same.to = '1.0.0';
    const invalid = makeRow('invalid');
    invalid.from = '1.0.0';
    invalid.to = 'latest';
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([downgrade, same, invalid]) });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.upgraded).toEqual([]);
    expect(result.versionSkipped).toEqual([
      { row: downgrade, reason: 'downgrade-not-allowed' },
      { row: same, reason: 'already-up-to-date' },
      { row: invalid, reason: 'invalid-semver' },
    ]);
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  test('auto 模式仍升级合法语义化升级行', async () => {
    const row = makeRow('demo');
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([row]) });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.upgraded).toEqual([row]);
    expect(result.versionSkipped).toEqual([]);
  });

  test('auto 模式对缺失当前版本或目标版本的行跳过并说明', async () => {
    const missingFrom = makeRow('missing-from');
    missingFrom.from = '';
    const missingTo = makeRow('missing-to');
    missingTo.to = '   ';
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([missingFrom, missingTo]) });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.versionSkipped).toEqual([
      { row: missingFrom, reason: 'missing-current-version' },
      { row: missingTo, reason: 'missing-target-version' },
    ]);
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  test('未信任来源阻断优先于版本守卫，不能借版本判定绕过', async () => {
    const untrusted = makeRow('untrusted');
    untrusted.marketplaceName = 'unregistered-market';
    untrusted.from = '2.0.0';
    untrusted.to = '1.0.0';
    const deps = makeDeps({
      listUpdates: jest.fn().mockResolvedValue([untrusted]),
      isTrustedSource: jest.fn().mockReturnValue(false),
    });
    const result = await runMarketplaceAutoUpdate({ mode: 'auto', deps });
    expect(result.blocked).toEqual([{ row: untrusted, reason: 'untrusted-marketplace-source' }]);
    expect(result.versionSkipped).toEqual([]);
    expect(deps.upgrade).not.toHaveBeenCalled();
  });

  test('notify 模式对非升级行也只报告不执行', async () => {
    const downgrade = makeRow('downgrade');
    downgrade.from = '2.0.0';
    downgrade.to = '1.0.0';
    const deps = makeDeps({ listUpdates: jest.fn().mockResolvedValue([downgrade]) });
    const result = await runMarketplaceAutoUpdate({ mode: 'notify', deps });
    expect(result.updates).toEqual([downgrade]);
    expect(result.upgraded).toEqual([]);
    expect(deps.upgrade).not.toHaveBeenCalled();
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
