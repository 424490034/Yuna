/**
 * @jest-environment node
 */
// info 会话删除清理 Service 层：事件移除、rollup 标脏重建、无命中不打扰

import {
  clearIdeUsageStore,
  flushIdeUsageStore,
  overrideUsageSettingReaderForTest,
  purgeThreadUsage,
  readIdeUsageEvents,
  readUsageStatsRange,
  recordUsageEvent,
} from './usageStatsService';
import { hourBucketOf } from '../stats/usageRollupCore';

describe('purgeThreadUsage 会话删除统计清理', () => {
  beforeEach(() => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    clearIdeUsageStore();
  });

  afterAll(() => {
    overrideUsageSettingReaderForTest(null);
    clearIdeUsageStore();
  });

  it('移除目标线程事件并保留其他线程', () => {
    const at = Date.now();
    recordUsageEvent({ at, threadId: 't-del', modelId: 'm', input: 10, output: 5 });
    recordUsageEvent({ at, threadId: 't-keep', modelId: 'm', input: 20, output: 8 });
    recordUsageEvent({ at, threadId: 't-del', purpose: 'subagent', modelId: 'm', input: 30 });
    flushIdeUsageStore();

    expect(purgeThreadUsage('t-del')).toBe(2);
    const events = readIdeUsageEvents();
    expect(events.map((item) => item.threadId)).toEqual(['t-keep']);
    expect(events[0].input).toBe(20);
  });

  it('受影响小时 rollup 在清理后按剩余事件重建', () => {
    const at = Date.now();
    const bucket = hourBucketOf(at);
    recordUsageEvent({ at, threadId: 't-del', modelId: 'm', input: 100, output: 40 });
    recordUsageEvent({ at: at + 1, threadId: 't-keep', modelId: 'm', input: 7, output: 3 });
    flushIdeUsageStore();

    const before = readUsageStatsRange(bucket, bucket + 60 * 60 * 1000 - 1);
    expect(before.facts.requests).toBe(2);
    expect(before.facts.inputTokens).toBe(107);

    purgeThreadUsage('t-del');

    const after = readUsageStatsRange(bucket, bucket + 60 * 60 * 1000 - 1);
    expect(after.facts.requests).toBe(1);
    expect(after.facts.inputTokens).toBe(7);
    expect(after.facts.outputTokens).toBe(3);
  });

  it('无命中线程不写盘也不产生脏小时', () => {
    const at = Date.now();
    recordUsageEvent({ at, threadId: 't-keep', modelId: 'm', input: 1, output: 1 });
    flushIdeUsageStore();
    const bucket = hourBucketOf(at);
    const before = readUsageStatsRange(bucket, bucket + 60 * 60 * 1000 - 1);

    expect(purgeThreadUsage('t-none')).toBe(0);

    const after = readUsageStatsRange(bucket, bucket + 60 * 60 * 1000 - 1);
    expect(after.facts).toEqual(before.facts);
    expect(after.dirtyHoursInRange).toEqual([]);
  });

  it('统计关闭时不清理（保持全链短路）', () => {
    const at = Date.now();
    recordUsageEvent({ at, threadId: 't-del', modelId: 'm', input: 5 });
    flushIdeUsageStore();
    overrideUsageSettingReaderForTest(() => ({ enabled: false, dataDir: '' }));
    expect(purgeThreadUsage('t-del')).toBe(0);
  });
});
