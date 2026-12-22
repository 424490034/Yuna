/**
 * 用量账本接入测试：文件存储模式下 recordUsageEvent 逐条落账本，
 * 标题/预热等用途进入 side channel 聚合，且可跨天读取。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearIdeUsageStore,
  flushIdeUsageJournal,
  flushIdeUsageStore,
  overrideUsageSettingReaderForTest,
  readIdeUsageJournalAggregate,
  readUsageStatsRange,
  recordUsageEvent,
} from '../usageStatsService';
import {
  USAGE_JOURNAL_FILE_NAME,
  clearUsageJournal,
} from '../../stats/usageJournalService';
import { acquireStatsStoreLock } from '../../stats/statsStoreLock';
import { formatLocalDayKey } from '../../../../../../shared/ide/usagePeriod';

/** 临时数据目录 */
let tempDir: string;
/** 账本文件 */
let journalFile: string;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-usage-wiring-'));
  journalFile = path.join(tempDir, USAGE_JOURNAL_FILE_NAME);
  overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: tempDir }));
});

beforeEach(async () => {
  clearIdeUsageStore();
  await clearUsageJournal(journalFile);
});

afterAll(async () => {
  clearIdeUsageStore();
  await clearUsageJournal(journalFile);
  overrideUsageSettingReaderForTest(null);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('用量账本接入', () => {
  it('主轮、标题与预热事件均落账本并正确聚合', async () => {
    // info 使用「今天本地上午」与次日，保证落在保留窗口内且跨两个本地日
    const today = new Date();
    today.setHours(10, 0, 0, 0);
    const day1 = today.getTime();
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    const day2 = tomorrow.getTime();
    recordUsageEvent({
      at: day1,
      modelId: 'main-model',
      providerId: 'provider-a',
      input: 100,
      output: 20,
      purpose: 'turn',
    });
    recordUsageEvent({
      at: day1 + 1000,
      modelId: 'tiny-model',
      input: 30,
      output: 5,
      purpose: 'title',
      usageKey: 'title:abc',
    });
    recordUsageEvent({
      at: day2,
      modelId: 'tiny-model',
      input: 10,
      output: 2,
      purpose: 'cache-warm',
    });
    await flushIdeUsageJournal();
    const aggregate = await readIdeUsageJournalAggregate();
    expect(aggregate).not.toBeNull();
    expect(aggregate?.total).toMatchObject({
      requests: 3,
      inputTokens: 140,
      outputTokens: 27,
    });
    expect(aggregate?.byModel).toHaveLength(2);
    expect(aggregate?.bySideChannel.map((row) => row.category)).toEqual(['cache', 'title']);
    expect(aggregate?.bySideChannel.find((row) => row.category === 'title')).toMatchObject({
      requests: 1,
      inputTokens: 30,
    });
    expect(aggregate?.byDay.map((row) => row.day)).toEqual([
      formatLocalDayKey(today),
      formatLocalDayKey(tomorrow),
    ]);
  });

  it('失败/中止轮（purpose=turn-error）在账本与小时 rollup 中均计入 failed', async () => {
    const at = Date.now();
    recordUsageEvent({ at, modelId: 'm', purpose: 'turn-error', input: 10, output: 2 });
    await flushIdeUsageJournal();
    const aggregate = await readIdeUsageJournalAggregate();
    expect(aggregate?.total.failed).toBe(1);
    flushIdeUsageStore();
    const range = readUsageStatsRange(at, at);
    expect(range.facts.failed).toBe(1);
    expect(range.facts.requests).toBe(1);
  });

  it('未配置文件目录时聚合查询返回 null（沿用既有存储）', async () => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    await expect(readIdeUsageJournalAggregate()).resolves.toBeNull();
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: tempDir }));
  });

  it('账本写入锁被占用时，范围与账本读取仍返回已提交数据', async () => {
    const at = Date.now();
    recordUsageEvent({ at, modelId: 'tiny-model', input: 12, purpose: 'title' });
    await flushIdeUsageJournal();
    flushIdeUsageStore();
    const held = await acquireStatsStoreLock(journalFile);
    try {
      // info 读路径不取写锁：范围事实与 side channel 仍可读出已提交记录
      const range = readUsageStatsRange(at, at);
      expect(range.facts.requests).toBe(1);
      expect(range.sideChannels.map((row) => row.category)).toEqual(['title']);
      const aggregate = await readIdeUsageJournalAggregate();
      expect(aggregate?.total.requests).toBe(1);
    } finally {
      await held.release();
    }
  });
});
