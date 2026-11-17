/**
 * accountPoolCore 单测：设置解析与校验、继承解析、健康度选择、上限（并发/分钟/会话）、
 * 回退池、未配置零变化、运行时统计。
 */

import {
  createAccountPoolRuntime,
  parseAccountPoolsSettings,
  resolveSubagentAccountPool,
  type AccountPoolDefinition,
  type AccountPoolsSettings,
} from './accountPoolCore';

/** 池定义构造 */
function pool(
  id: string,
  accounts: string[],
  limits?: Partial<AccountPoolDefinition['limits']>,
): AccountPoolDefinition {
  return {
    id,
    label: id,
    accounts,
    limits: { maxConcurrent: 0, maxPerMinute: 0, maxPerSession: 0, ...limits },
  };
}

/** 设置构造 */
function settings(pools: AccountPoolDefinition[], extra?: Partial<AccountPoolsSettings>): AccountPoolsSettings {
  return {
    pools: Object.fromEntries(pools.map((item) => [item.id, item])),
    subagentPools: {},
    ...extra,
  };
}

describe('parseAccountPoolsSettings', () => {
  it('未配置：空池且无错误（零变化）', () => {
    expect(parseAccountPoolsSettings(undefined)).toEqual({
      ok: true,
      settings: { pools: {}, subagentPools: {} },
      warnings: [],
    });
  });

  it('合法配置：池/上限/子代理映射归一', () => {
    const result = parseAccountPoolsSettings({
      pools: {
        default: { accounts: ['a1', 'a2'], limits: { maxConcurrent: 2, maxPerMinute: 60, maxPerSession: 5 } },
      },
      defaultPoolId: 'default',
      subagentPools: { Explore: 'default', Reviewer: 'inherit' },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.settings.pools.default).toMatchObject({
      id: 'default',
      label: 'default',
      accounts: ['a1', 'a2'],
      limits: { maxConcurrent: 2, maxPerMinute: 60, maxPerSession: 5 },
    });
    expect(result.settings.defaultPoolId).toBe('default');
    expect(result.settings.subagentPools).toEqual({ Explore: 'default', Reviewer: 'inherit' });
  });

  it('未知池（子代理映射/defaultPoolId）拒绝', () => {
    const mapped = parseAccountPoolsSettings({
      pools: { default: { accounts: ['a1'] } },
      subagentPools: { explore: 'missing' },
    });
    expect(mapped.ok).toBe(false);
    if (!mapped.ok) {
      expect(mapped.errors.join()).toContain('未知账户池: missing');
    }
    const fallback = parseAccountPoolsSettings({
      pools: { default: { accounts: ['a1'] } },
      defaultPoolId: 'missing',
    });
    expect(fallback.ok).toBe(false);
  });

  it('子代理映射按归一键去重（保留首个原值展示）', () => {
    const result = parseAccountPoolsSettings({
      pools: { default: { accounts: ['a1'] } },
      subagentPools: { Explore: 'default', ' explore ': 'default' },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join()).toContain('子代理映射重复');
    }
    const kept = parseAccountPoolsSettings({
      pools: { default: { accounts: ['a1'] } },
      subagentPools: { Explore: 'default' },
    });
    expect(kept.ok).toBe(true);
    if (kept.ok) {
      expect(kept.settings.subagentPools).toEqual({ Explore: 'default' });
    }
  });

  it('未知账户拒绝（提供已知集合时）', () => {
    const result = parseAccountPoolsSettings(
      { pools: { default: { accounts: ['a1', 'ghost'] } } },
      { knownAccountIds: new Set(['a1']) },
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.errors.join()).toContain('未知账户: ghost');
    }
  });

  it('空账户池与非法结构拒绝', () => {
    expect(parseAccountPoolsSettings({ pools: { empty: { accounts: [] } } }).ok).toBe(false);
    expect(parseAccountPoolsSettings({ pools: [] }).ok).toBe(false);
    expect(parseAccountPoolsSettings({ subagentPools: [] }).ok).toBe(false);
  });
});

describe('resolveSubagentAccountPool', () => {
  const base = settings([pool('low', ['a1']), pool('high', ['a2'])], {
    defaultPoolId: 'low',
    subagentPools: { explore: 'high', reviewer: 'inherit' },
  });

  it('显式池优先于映射与缺省', () => {
    expect(
      resolveSubagentAccountPool({ subagentName: 'explore', explicitPoolId: 'low', settings: base }),
    ).toMatchObject({ mode: 'explicit', poolId: 'low' });
  });

  it('子代理映射命中', () => {
    expect(resolveSubagentAccountPool({ subagentName: 'Explore', settings: base })).toMatchObject({
      mode: 'explicit',
      poolId: 'high',
    });
  });

  it('映射键按 trim/大小写/NFC 归一后命中（不要求用户改配置原值）', () => {
    const normalized = settings([pool('low', ['a1']), pool('high', ['a2'])], {
      subagentPools: { ' Explore ': 'high', 'Cafe\u0301': 'low' },
    });
    expect(
      resolveSubagentAccountPool({ subagentName: 'explore', settings: normalized }),
    ).toMatchObject({ mode: 'explicit', poolId: 'high' });
    expect(
      resolveSubagentAccountPool({ subagentName: 'Café', settings: normalized }),
    ).toMatchObject({ mode: 'explicit', poolId: 'low' });
  });

  it('显式 inherit 可达且优先于映射：继承主会话池，未提供时回落缺省池', () => {
    const normalized = settings([pool('low', ['a1']), pool('high', ['a2'])], {
      defaultPoolId: 'low',
      subagentPools: { task: 'low' },
    });
    expect(
      resolveSubagentAccountPool({
        subagentName: 'task',
        explicitPoolId: 'inherit',
        inheritedPoolId: 'high',
        settings: normalized,
      }),
    ).toMatchObject({ mode: 'inherit', poolId: 'high' });
    expect(
      resolveSubagentAccountPool({
        subagentName: 'task',
        explicitPoolId: 'inherit',
        settings: normalized,
      }),
    ).toMatchObject({ mode: 'default', poolId: 'low' });
  });

  it('映射为 inherit 时继承主会话池，未提供主会话池回落缺省池', () => {
    expect(
      resolveSubagentAccountPool({
        subagentName: 'reviewer',
        inheritedPoolId: 'high',
        settings: base,
      }),
    ).toMatchObject({ mode: 'inherit', poolId: 'high' });
    expect(resolveSubagentAccountPool({ subagentName: 'reviewer', settings: base })).toMatchObject({
      mode: 'default',
      poolId: 'low',
    });
  });

  it('显式引用未知池返回 unknown（调用方拒绝）', () => {
    expect(
      resolveSubagentAccountPool({ subagentName: 'task', explicitPoolId: 'ghost', settings: base }),
    ).toMatchObject({ mode: 'unknown', poolId: 'ghost' });
  });

  it('未配置任何池：mode=none（零变化）', () => {
    expect(
      resolveSubagentAccountPool({
        subagentName: 'task',
        explicitPoolId: 'x',
        settings: { pools: {}, subagentPools: {} },
      }),
    ).toMatchObject({ mode: 'unknown' });
    expect(
      resolveSubagentAccountPool({ subagentName: 'task', settings: { pools: {}, subagentPools: {} } }),
    ).toMatchObject({ mode: 'none' });
  });
});

describe('账户池原型键防护', () => {
  it('子代理映射与 defaultPoolId 引用继承键时按未知池拒绝', () => {
    const pools = { default: { accounts: ['a1'] } };
    for (const key of ['toString', 'valueOf', 'constructor']) {
      const mapped = parseAccountPoolsSettings({ pools, subagentPools: { explore: key } });
      expect(mapped.ok).toBe(false);
      if (!mapped.ok) {
        expect(mapped.errors.join()).toContain(`未知账户池: ${key}`);
      }
      const fallback = parseAccountPoolsSettings({ pools, defaultPoolId: key });
      expect(fallback.ok).toBe(false);
      if (!fallback.ok) {
        expect(fallback.errors.join()).toContain(`未知账户池: ${key}`);
      }
    }
  });

  it('resolve 显式引用继承键时返回 unknown 且不抛错', () => {
    const base = settings([pool('low', ['a1'])]);
    for (const key of ['toString', 'valueOf', 'constructor']) {
      expect(
        resolveSubagentAccountPool({ subagentName: 'task', explicitPoolId: key, settings: base }),
      ).toMatchObject({ mode: 'unknown', poolId: key });
    }
  });

  it('__proto__/constructor/prototype 池 id 被明确拒绝且不污染原型', () => {
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      const raw = JSON.parse(`{"pools":{"${key}":{"accounts":["a1"]}}}`);
      const result = parseAccountPoolsSettings(raw);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.join()).toContain(`保留键: ${key}`);
      }
    }
    expect(Object.getPrototypeOf({})).toBe(Object.prototype);
    expect(({} as Record<string, unknown>).accounts).toBeUndefined();
  });

  it('非法池定义安全回退并给出可读错误', () => {
    const pools = Object.fromEntries([['broken', {}]]) as Record<string, AccountPoolDefinition>;
    const settingsWithBrokenPool: AccountPoolsSettings = { pools, subagentPools: {} };
    const resolved = resolveSubagentAccountPool({
      subagentName: 'task',
      explicitPoolId: 'broken',
      settings: settingsWithBrokenPool,
    });
    expect(resolved).toMatchObject({ mode: 'unknown', poolId: 'broken' });
    expect(resolved.error).toContain('账户池定义非法');
    const runtime = createAccountPoolRuntime();
    expect(
      runtime.select({
        poolId: 'broken',
        definition: {} as AccountPoolDefinition,
        candidates: [{ id: 'a1' }],
      }),
    ).toMatchObject({ status: 'unavailable', reason: 'no-accounts' });
  });
});

describe('createAccountPoolRuntime', () => {
  it('健康度过滤：冷却账户不选', () => {
    const runtime = createAccountPoolRuntime({ now: () => 1_000 });
    const definition = pool('default', ['a1', 'a2']);
    const selection = runtime.select({
      poolId: 'default',
      definition,
      candidates: [{ id: 'a1' }, { id: 'a2' }],
      healthOf: (id) => ({ failures: 1, cooldownUntil: id === 'a1' ? 10_000 : 0 }),
    });
    expect(selection).toMatchObject({ status: 'selected', accountId: 'a2', degraded: false });
  });

  it('全部冷却：降级选最早解冻账户', () => {
    const runtime = createAccountPoolRuntime({ now: () => 1_000 });
    const selection = runtime.select({
      poolId: 'default',
      definition: pool('default', ['a1', 'a2']),
      candidates: [{ id: 'a1' }, { id: 'a2' }],
      healthOf: (id) => ({ failures: 1, cooldownUntil: id === 'a1' ? 5_000 : 9_000 }),
    });
    expect(selection).toMatchObject({ status: 'selected', accountId: 'a1', degraded: true });
  });

  it('并发上限：达到上限后排队，释放后可再占用', () => {
    const runtime = createAccountPoolRuntime();
    const definition = pool('default', ['a1'], { maxConcurrent: 1 });
    const first = runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] });
    expect(first.status).toBe('selected');
    const second = runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] });
    expect(second).toMatchObject({ status: 'queued', reason: 'concurrent' });
    runtime.release({ poolId: 'default', accountId: 'a1' });
    const third = runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] });
    expect(third.status).toBe('selected');
  });

  it('每分钟上限：滑窗内达到上限后排队并给出等待时间', () => {
    let now = 1_000;
    const runtime = createAccountPoolRuntime({ now: () => now });
    const definition = pool('default', ['a1'], { maxPerMinute: 2 });
    expect(runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] }).status).toBe(
      'selected',
    );
    now = 2_000;
    expect(runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] }).status).toBe(
      'selected',
    );
    now = 3_000;
    const queued = runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] });
    expect(queued).toMatchObject({ status: 'queued', reason: 'per-minute' });
    expect(queued.retryAfterMs).toBe(58_000);
    // info 61 秒后旧时间戳出窗，可再次占用
    now = 61_500;
    expect(runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }] }).status).toBe(
      'selected',
    );
  });

  it('每会话上限：同一会话达到上限后拒绝排队，其他会话不受影响', () => {
    const runtime = createAccountPoolRuntime();
    const definition = pool('default', ['a1'], { maxPerSession: 1 });
    const base = { poolId: 'default', definition, candidates: [{ id: 'a1' }] };
    expect(runtime.acquire({ ...base, sessionId: 's1' }).status).toBe('selected');
    expect(runtime.acquire({ ...base, sessionId: 's1' })).toMatchObject({
      status: 'queued',
      reason: 'per-session',
    });
    expect(runtime.acquire({ ...base, sessionId: 's2' }).status).toBe('selected');
  });

  it('回退池：目标池并发满时回退缺省池', () => {
    const runtime = createAccountPoolRuntime();
    const primary = pool('primary', ['a1'], { maxConcurrent: 1 });
    const fallback = pool('fallback', ['a2']);
    runtime.acquire({ poolId: 'primary', definition: primary, candidates: [{ id: 'a1' }] });
    const selection = runtime.acquire({
      poolId: 'primary',
      definition: primary,
      candidates: [{ id: 'a1' }, { id: 'a2' }],
      fallbackPoolId: 'fallback',
      fallbackDefinition: fallback,
    });
    expect(selection).toMatchObject({ status: 'fallback', poolId: 'fallback', accountId: 'a2' });
  });

  it('候选不在池内：无可用账户', () => {
    const runtime = createAccountPoolRuntime();
    const selection = runtime.select({
      poolId: 'default',
      definition: pool('default', ['a1']),
      candidates: [{ id: 'other' }],
    });
    expect(selection).toMatchObject({ status: 'unavailable', reason: 'no-accounts' });
  });

  it('统计：并发占用、分钟用量、会话数与账户明细', () => {
    const runtime = createAccountPoolRuntime();
    const definition = pool('default', ['a1', 'a2']);
    runtime.acquire({ poolId: 'default', definition, candidates: [{ id: 'a1' }, { id: 'a2' }], sessionId: 's1' });
    runtime.release({ poolId: 'default', accountId: 'a1' });
    const stats = runtime.stats('default');
    expect(stats.active).toBe(0);
    expect(stats.usedThisMinute).toBe(1);
    expect(stats.sessions).toBe(1);
    expect(stats.accounts.find((item) => item.accountId === 'a1')).toMatchObject({ uses: 1, active: 0 });
  });
});
