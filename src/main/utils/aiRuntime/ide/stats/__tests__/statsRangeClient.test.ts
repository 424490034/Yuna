/**
 * @jest-environment node
 */
// info 范围查询客户端：范围边界校验、缓存/刷新/单飞、停止、超时与失败回退

import { EMPTY_USAGE_FACTS } from '../usageRollupCore';
import {
  UsageRangeQueryError,
  disposeUsageStatsRangeQueries,
  overrideUsageRangeReaderForTest,
  queryUsageStatsRange,
  stopUsageStatsRange,
} from '../statsRangeClient';
import type { UsageStatsRangeRead } from '../../chat/usageStatsService';

/** 构造最小范围结果 */
function rangeRead(requests = 1): UsageStatsRangeRead {
  return {
    facts: { ...EMPTY_USAGE_FACTS, requests },
    metrics: {
      tokensPerSecond: null,
      cacheRate: null,
      cacheSavings: null,
      errorRate: null,
      avgLatencyMs: null,
      avgTtftMs: null,
    },
    exact: true,
    dirtyHoursInRange: [],
    sideChannels: [],
  };
}

/** 永不自行结束的读取体（由外部信号中止） */
function neverReader(signal: AbortSignal): Promise<UsageStatsRangeRead> {
  return new Promise<UsageStatsRangeRead>((_resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'));
      return;
    }
    signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  });
}

beforeEach(() => {
  overrideUsageRangeReaderForTest(null);
  disposeUsageStatsRangeQueries();
});

afterEach(() => {
  overrideUsageRangeReaderForTest(null);
  disposeUsageStatsRangeQueries();
});

describe('statsRangeClient 范围查询', () => {
  it('拒绝非法范围：非有限值与起点大于终点', async () => {
    const reader = jest.fn(() => rangeRead());
    const cases = [
      { fromMs: Number.NaN, toMs: 1 },
      { fromMs: 1, toMs: Number.POSITIVE_INFINITY },
      { fromMs: 10, toMs: 9 },
    ];
    for (const input of cases) {
      const outcome = await queryUsageStatsRange(input, reader);
      expect(outcome.status).toBe('error');
      expect(outcome.result).toBeNull();
      expect(outcome.error).toBeInstanceOf(UsageRangeQueryError);
      expect((outcome.error as UsageRangeQueryError).code).toBe('invalid-range');
    }
    expect(reader).not.toHaveBeenCalled();
  });

  it('起点等于终点是合法边界，只读取该时刻', async () => {
    const reader = jest.fn(() => rangeRead(3));
    const outcome = await queryUsageStatsRange({ fromMs: 500, toMs: 500 }, reader);
    expect(outcome).toMatchObject({ status: 'fresh', result: { facts: { requests: 3 } } });
    expect(reader).toHaveBeenCalledWith(500, 500, expect.anything());
  });

  it('同键命中缓存，refresh 绕过缓存重算', async () => {
    let requests = 1;
    const reader = jest.fn(() => rangeRead(requests));
    const first = await queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, reader);
    requests = 2;
    const second = await queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, reader);
    const refreshed = await queryUsageStatsRange({ fromMs: 0, toMs: 1000, refresh: true }, reader);
    expect(first.status).toBe('fresh');
    expect(second).toMatchObject({ status: 'cached', result: { facts: { requests: 1 } } });
    expect(refreshed).toMatchObject({ status: 'fresh', result: { facts: { requests: 2 } } });
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it('数据版本变化使缓存键失效', async () => {
    const reader = jest.fn(() => rangeRead());
    await queryUsageStatsRange({ fromMs: 0, toMs: 1000, version: 1 }, reader);
    await queryUsageStatsRange({ fromMs: 0, toMs: 1000, version: 2 }, reader);
    expect(reader).toHaveBeenCalledTimes(2);
  });

  it('同作用域同键并发请求合并为一次读取', async () => {
    let release: (value: UsageStatsRangeRead) => void = () => undefined;
    const reader = jest.fn(
      () =>
        new Promise<UsageStatsRangeRead>((resolve) => {
          release = resolve;
        }),
    );
    const first = queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, reader);
    const second = queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, reader);
    release(rangeRead(8));
    const outcomes = await Promise.all([first, second]);
    expect(outcomes.map((item) => item.status)).toEqual(['fresh', 'fresh']);
    expect(reader).toHaveBeenCalledTimes(1);
  });

  it('停止作用域立即结算为 stopped', async () => {
    const pending = queryUsageStatsRange(
      { fromMs: 0, toMs: 1000, scope: 'panel-stop' },
      (_from, _to, signal) => neverReader(signal),
    );
    stopUsageStatsRange('panel-stop');
    await expect(pending).resolves.toMatchObject({ status: 'stopped', result: null });
  });

  it('超时无缓存返回 timeout，有缓存回退 stale', async () => {
    await queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, () => rangeRead(4));
    const stale = await queryUsageStatsRange(
      { fromMs: 0, toMs: 1000, refresh: true, timeoutMs: 20 },
      (_from, _to, signal) => neverReader(signal),
    );
    expect(stale).toMatchObject({ status: 'stale', result: { facts: { requests: 4 } } });
    const timedOut = await queryUsageStatsRange(
      { fromMs: 1000, toMs: 2000, timeoutMs: 20 },
      (_from, _to, signal) => neverReader(signal),
    );
    expect(timedOut).toMatchObject({ status: 'timeout', result: null });
  });

  it('读取失败无缓存返回 error，有缓存回退 stale', async () => {
    await queryUsageStatsRange({ fromMs: 0, toMs: 1000 }, () => rangeRead(5));
    const stale = await queryUsageStatsRange(
      { fromMs: 0, toMs: 1000, refresh: true },
      async () => {
        throw new Error('read-boom');
      },
    );
    expect(stale.status).toBe('stale');
    expect((stale.error as Error).message).toBe('read-boom');
    const failed = await queryUsageStatsRange({ fromMs: 2000, toMs: 3000 }, () => {
      throw new Error('cold-boom');
    });
    expect(failed).toMatchObject({ status: 'error', result: null });
  });
});
