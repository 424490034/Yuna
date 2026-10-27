/**
 * 内置模型定价目录单测（首批登记放行 / 查询命中回落 / 计数可观测）
 *
 * @jest-environment node
 */

import {
  readPricingCatalogEntryCount,
  readPricingCatalogLookupStats,
  queryModelPricingCard,
  resetPricingCatalogLookupStatsForTest,
} from '../pricingCatalog';

describe('内置定价目录', () => {
  beforeEach(() => {
    resetPricingCatalogLookupStatsForTest();
  });

  it('首批登记条目全部经校验放行', () => {
    // info 非法条目会在构建时告警跳过；放行数即内置目录条目数
    expect(readPricingCatalogEntryCount()).toBe(7);
  });

  it('本仓在用的 GLM 模型已登记单价', () => {
    expect(queryModelPricingCard('glm-4.7', 0)).toMatchObject({
      inputPerMillion: 0.6,
      outputPerMillion: 2.2,
      cacheReadPerMillion: 0.11,
    });
    expect(queryModelPricingCard('glm-5', 0)).toMatchObject({
      inputPerMillion: 1,
      outputPerMillion: 3.2,
    });
    expect(queryModelPricingCard('glm-4.7-flashx', 0)).toMatchObject({
      inputPerMillion: 0.07,
      outputPerMillion: 0.4,
    });
  });

  it('DeepSeek 与 Kimi 模型已登记单价（含缓存写腿）', () => {
    expect(queryModelPricingCard('deepseek-v4-pro', 0)).toMatchObject({
      inputPerMillion: 1.32,
      outputPerMillion: 3.96,
      cacheReadPerMillion: 0.044,
    });
    expect(queryModelPricingCard('deepseek-flash', 0)).toMatchObject({
      inputPerMillion: 0.3,
      outputPerMillion: 1.2,
    });
    expect(queryModelPricingCard('deepseek-v4-flash', 0)).toMatchObject({
      inputPerMillion: 0.3,
      outputPerMillion: 1.2,
    });
    // info Kimi 缓存写按官方 5 分钟 TTL 率计价
    expect(queryModelPricingCard('kimi-k3', 0)).toMatchObject({
      inputPerMillion: 3,
      outputPerMillion: 15,
      cacheWritePerMillion: 3,
    });
  });

  it('未登记模型返回 null（宁可缺也不错）', () => {
    expect(queryModelPricingCard('not-registered-model', 0)).toBeNull();
  });

  it('查询计数如实记录命中与回落', () => {
    queryModelPricingCard('glm-4.7', 0);
    queryModelPricingCard('glm-4.7', 0);
    queryModelPricingCard('not-registered-model', 0);
    expect(readPricingCatalogLookupStats()).toEqual({ hits: 2, misses: 1 });
  });
});
