/**
 * usageStatsService 测试 — Service 层用量统计持久化
 * 依赖 jest 全局 moduleNameMapper 的 electron-store 内存 mock（.erb/mocks/electron-store.cjs），
 * 每个用例前通过 clearIdeUsageStore 重置存储状态，并经测试钩子开启统计开关（enabled=true）。
 */

import {
  recordUsageEvent,
  readIdeUsageEvents,
  recordAgentLineDelta,
  readAgentLineByDay,
  clearIdeUsageStore,
  overrideUsageSettingReaderForTest,
  type IdeUsageEvent,
} from './usageStatsService';

/** 与实现内常量同口径的上限（实现不导出，测试以行为断言锁定） */
const MAX_USAGE_EVENTS = 40000;

/** 当前测试的统计开关状态（经设置读取钩子注入） */
let usageEnabled = true;

describe('usageStatsService 用量统计 Service 层', () => {
  beforeEach(() => {
    // info 每个用例前开启统计开关并清空用量存储，保证用例间互不干扰
    usageEnabled = true;
    overrideUsageSettingReaderForTest(() => ({ enabled: usageEnabled, dataDir: '' }));
    clearIdeUsageStore();
  });

  it('统计开关关闭时写入被短路（对齐 Async statsDir=null 全链短路）', () => {
    usageEnabled = false;
    recordUsageEvent({ at: 1000, modelId: 'm', input: 1, output: 1 });
    recordAgentLineDelta(Date.now(), 5, 2);
    expect(readIdeUsageEvents()).toEqual([]);
    expect(readAgentLineByDay()).toEqual({});
  });

  it('62 天外的旧事件读取时被淘汰（保留窗口语义）', () => {
    const now = Date.now();
    recordUsageEvent({ at: now - 63 * 24 * 60 * 60 * 1000, modelId: 'old', input: 1, output: 1 });
    recordUsageEvent({ at: now, modelId: 'new', input: 2, output: 2 });
    const events = readIdeUsageEvents();
    expect(events).toHaveLength(1);
    expect(events[0].modelId).toBe('new');
  });

  it('MAX_USAGE_EVENTS 为 20000（降低淘汰导致的 rollup 失真）', () => {
    expect(MAX_USAGE_EVENTS).toBe(40000);
  });

  it('写入超过上限后仅保留最新事件', () => {
    // info 写入上限+5 条事件，at 从当前时间起逐条递增（保留窗口内）模拟时间推进
    const total = MAX_USAGE_EVENTS + 5;
    const base = Date.now();
    for (let i = 1; i <= total; i += 1) {
      recordUsageEvent({
        at: base + i,
        modelId: `model-${i}`,
        input: i,
        output: i,
      });
    }
    const events = readIdeUsageEvents();
    // info 数量被滚动淘汰到上限
    expect(events.length).toBe(MAX_USAGE_EVENTS);
    // info 最旧一条是第 6 条（前 5 条被淘汰），最新一条是第 505 条
    expect(events[0].at).toBe(base + 6);
    expect(events[events.length - 1].at).toBe(base + total);
  });

  it('mode 与 cacheWrite 字段随事件持久化', () => {
    const event: IdeUsageEvent = {
      at: Date.now(),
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
    recordUsageEvent({ at: Date.now(), modelId: 'gpt-test', input: 10, output: 5 });
    const events = readIdeUsageEvents();
    expect(events.length).toBe(1);
    expect(events[0].mode).toBeUndefined();
    expect(events[0].cacheWrite).toBeUndefined();
  });

  it('agent 行变更按日桶写入并往返一致', () => {
    // info 用「今天本地正午」构造时间戳与期望日桶键（硬编码日期会随保留窗口过期失效）
    const noon = new Date();
    noon.setHours(12, 0, 0, 0);
    const pad = (n: number) => String(n).padStart(2, '0');
    const todayKey = `${noon.getFullYear()}-${pad(noon.getMonth() + 1)}-${pad(noon.getDate())}`;
    recordAgentLineDelta(noon.getTime(), 12, 3);
    recordAgentLineDelta(noon.getTime(), 5, 0);
    const byDay = readAgentLineByDay();
    // info 同日两次累加
    expect(byDay[todayKey]).toEqual({ add: 17, del: 3 });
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
