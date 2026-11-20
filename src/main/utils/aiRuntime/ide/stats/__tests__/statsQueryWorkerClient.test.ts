/**
 * @jest-environment node
 */
// info 统计查询客户端接线：缓存命中、显式刷新、停止作用域与执行器回退

import {
  disposeCostDashboardQueries,
  overrideCostDashboardExecutorForTest,
  queryCostDashboard,
  stopCostDashboardQuery,
} from '../statsQueryWorkerClient';
import { buildCostDashboard } from '../costDashboardCore';
import type { CostDashboardInput, CostDashboardResult } from '../costDashboardTypes';

/** 空输入的统计结果（作为执行器返回值） */
function emptyResult(input: CostDashboardInput): CostDashboardResult {
  return buildCostDashboard(input);
}

/** 构造查询输入 */
function makeInput(): CostDashboardInput {
  return {
    events: [],
    fromMs: 0,
    toMs: 1,
    pricing: [],
    ctx: {
      mode: 'off',
      globalMultiplier: 1,
      globalHours: [],
      holidays: [],
      workdays: [],
      currency: 'USD',
      usdToCny: 7,
    },
  };
}

describe('statsQueryWorkerClient 查询接线', () => {
  afterEach(() => {
    overrideCostDashboardExecutorForTest(null);
    disposeCostDashboardQueries();
  });

  it('执行器结果写入缓存，重复查询直接命中', async () => {
    const executor = jest.fn(async (input: CostDashboardInput) => emptyResult(input));
    overrideCostDashboardExecutorForTest(executor);
    const input = makeInput();
    const first = await queryCostDashboard(input, { key: 'k', scope: 's' });
    const second = await queryCostDashboard(input, { key: 'k', scope: 's' });
    expect(first).toMatchObject({ status: 'fresh', result: { currency: 'USD' } });
    expect(second.status).toBe('cached');
    expect(executor).toHaveBeenCalledTimes(1);
  });

  it('refresh 强制重算，stopScope 立即终止在途查询', async () => {
    const executor = jest.fn(async (input: CostDashboardInput) => emptyResult(input));
    overrideCostDashboardExecutorForTest(executor);
    const input = makeInput();
    await queryCostDashboard(input, { key: 'k', scope: 's' });
    await queryCostDashboard(input, { key: 'k', scope: 's', refresh: true });
    expect(executor).toHaveBeenCalledTimes(2);

    // info 切换为不结束的执行体，验证停止立即结算
    overrideCostDashboardExecutorForTest(() => new Promise<CostDashboardResult>(() => undefined));
    const pending = queryCostDashboard(input, {
      key: 'slow',
      scope: 'closing',
      refresh: true,
    });
    stopCostDashboardQuery('closing');
    await expect(pending).resolves.toMatchObject({ status: 'stopped' });
  });
});
