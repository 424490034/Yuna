/**
 * usageStatsService 测试 — Service 层用量统计持久化
 * 依赖 jest 全局 moduleNameMapper 的 electron-store 内存 mock（.erb/mocks/electron-store.cjs），
 * 每个用例前通过 clearIdeUsageStore 重置存储状态。
 */

import {
  recordUsageEvent,
  readIdeUsageEvents,
  recordAgentLineDelta,
  readAgentLineByDay,
  clearIdeUsageStore,
  MAX_USAGE_EVENTS,
  type IdeUsageEvent,
} from './usageStatsService';

describe('usageStatsService 用量统计 Service 层', () => {
  beforeEach(() => {
    // info 每个用例前清空用量存储，保证用例间互不干扰
    clearIdeUsageStore();
  });

  it('MAX_USAGE_EVENTS 为 500（与面板文案一致）', () => {
    expect(MAX_USAGE_EVENTS).toBe(500);
  });

  it('写入超过 500 条后仅保留最近 500 条且保留的是最新的', () => {
    // info 写入 505 条事件，at 逐条递增模拟时间推进
    const total = MAX_USAGE_EVENTS + 5;
    for (let i = 1; i <= total; i += 1) {
      recordUsageEvent({
        at: i,
        modelId: `model-${i}`,
        input: i,
        output: i,
      });
    }
    const events = readIdeUsageEvents();
    // info 数量被滚动淘汰到上限
    expect(events.length).toBe(MAX_USAGE_EVENTS);
    // info 最旧一条是第 6 条（前 5 条被淘汰），最新一条是第 505 条
    expect(events[0].at).toBe(6);
    expect(events[events.length - 1].at).toBe(total);
  });

  it('mode 与 cacheWrite 字段随事件持久化', () => {
    const event: IdeUsageEvent = {
      at: 1000,
      modelId: 'claude-test',
      input: 120,
      output: 45,
      cacheRead: 2000,
      cacheWrite: 1500,
      mode: 'plan',
    };
    recordUsageEvent(event);
    const events = readIdeUsageEvents();
    expect(events.length).toBe(1);
    // info 全字段往返一致（含 mode 与 cacheWrite）
    expect(events[0]).toEqual(event);
  });

  it('mode 缺省事件可正常持久化（向后兼容旧形状）', () => {
    recordUsageEvent({ at: 2000, modelId: 'gpt-test', input: 10, output: 5 });
    const events = readIdeUsageEvents();
    expect(events.length).toBe(1);
    expect(events[0].mode).toBeUndefined();
    expect(events[0].cacheWrite).toBeUndefined();
  });

  it('agent 行变更按日桶写入并往返一致', () => {
    const at = new Date(2026, 8, 9, 12, 0).getTime();
    recordAgentLineDelta(at, 12, 3);
    recordAgentLineDelta(at, 5, 0);
    const byDay = readAgentLineByDay();
    // info 同日两次累加（2026-09-09）
    expect(byDay['2026-09-09']).toEqual({ add: 17, del: 3 });
  });

  it('clearIdeUsageStore 清空后读回为空', () => {
    recordUsageEvent({ at: 3000, modelId: 'm', input: 1, output: 1 });
    recordAgentLineDelta(new Date(2026, 8, 9).getTime(), 4, 0);
    clearIdeUsageStore();
    // info 清空后 token 事件与按日桶均回到空基线
    expect(readIdeUsageEvents()).toEqual([]);
    expect(readAgentLineByDay()).toEqual({});
  });
});
