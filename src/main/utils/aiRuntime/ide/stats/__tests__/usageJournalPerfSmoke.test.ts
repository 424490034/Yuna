/**
 * @jest-environment node
 */
/**
 * 用量账本周转性能冒烟（一周逐分钟记录）
 *
 * 覆盖：真实 JSONL 账本批量追加、逐行读取与分模型/用途/本地日/小时聚合，
 * 校验记录数、损坏行与聚合合计一致，不做任何模块替身。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import { formatLocalDayKey } from '../../../../../../shared/ide/usagePeriod';
import {
  assertPerfBudget,
  evaluatePerfBudget,
  measurePerfAsync,
} from '../../../perf/perfBudgetCore';
import { aggregateUsageJournal } from '../usageJournalAggregate';
import type { UsageJournalRecord } from '../usageJournalCore';
import { createUsageJournalStore } from '../usageJournalStore';

/** 单用例超时上限（真实写盘 + 聚合） */
jest.setTimeout(60_000);

/** 一周天数 */
const WEEK_DAYS = 7;

/** 每天记录数（逐分钟） */
const RECORDS_PER_DAY = 1_440;

/** 批量追加预算（毫秒） */
const APPEND_BUDGET_MS = 5_000;

/** 读取预算（毫秒） */
const READ_BUDGET_MS = 3_000;

/** 聚合预算（毫秒） */
const AGGREGATE_BUDGET_MS = 3_000;

/** 本地基准日（取正午，避开日界） */
const BASE_DAY = new Date(2026, 0, 5, 12, 0, 0, 0);

/**
 * 构造一周逐分钟账本记录
 *
 * @returns 账本记录
 */
function buildWeekRecords(): UsageJournalRecord[] {
  const records: UsageJournalRecord[] = [];
  for (let day = 0; day < WEEK_DAYS; day += 1) {
    // info 逐日取正午起点，避免夏令时切换影响本地日归属
    const dayStart = new Date(
      BASE_DAY.getFullYear(),
      BASE_DAY.getMonth(),
      BASE_DAY.getDate() + day,
      12,
      0,
      0,
      0,
    ).getTime();
    for (let minute = 0; minute < RECORDS_PER_DAY; minute += 1) {
      const index = day * RECORDS_PER_DAY + minute;
      records.push({
        at: dayStart + minute * 60_000,
        modelId: `model-${index % 3}`,
        providerId: `provider-${index % 2}`,
        purpose: index % 5 === 0 ? 'title' : 'turn',
        input: 1_000 + (index % 97),
        output: 200 + (index % 31),
        cacheRead: index % 7 === 0 ? 128 : 0,
        costTotal: (index % 100) / 10_000,
        durationMs: 500 + (index % 200),
      });
    }
  }
  return records;
}

describe('用量账本周转性能冒烟', () => {
  let tempDir = '';
  let journalFile = '';

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-journal-perf-'));
    journalFile = path.join(tempDir, 'usage-journal.jsonl');
  });

  afterEach(() => {
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('一周账本追加、读取与聚合在预算内且合计一致', async () => {
    const records = buildWeekRecords();
    const store = createUsageJournalStore({ file: journalFile });

    const appended = await measurePerfAsync(() => store.appendMany(records));
    expect(appended.result).toBe(records.length);
    assertPerfBudget(
      evaluatePerfBudget({
        label: `账本批量追加 ${records.length} 条`,
        durationMs: appended.durationMs,
        budgetMs: APPEND_BUDGET_MS,
      }),
    );

    const read = await measurePerfAsync(() => store.read());
    expect(read.result.fileExists).toBe(true);
    expect(read.result.corruptLines).toBe(0);
    expect(read.result.records).toHaveLength(records.length);
    assertPerfBudget(
      evaluatePerfBudget({
        label: '账本逐行读取',
        durationMs: read.durationMs,
        budgetMs: READ_BUDGET_MS,
      }),
    );

    const aggregate = await measurePerfAsync(async () => aggregateUsageJournal(read.result.records));
    const result = aggregate.result;
    expect(result.total.requests).toBe(records.length);
    // info 分模型键为 modelId + providerId：3 模型 × 2 provider = 6 组
    expect(result.byModel).toHaveLength(6);
    expect(new Set(result.byModel.map((row) => row.modelId))).toEqual(
      new Set(['model-0', 'model-1', 'model-2']),
    );
    expect(result.byPurpose.map((row) => row.purpose).sort()).toEqual(['title', 'turn']);
    // info 本地日与小时分桶必须覆盖全部记录，防止聚合静默丢行
    const expectedDays = [...new Set(records.map((record) => formatLocalDayKey(new Date(record.at))))].sort();
    expect(result.byDay.map((row) => row.day)).toEqual(expectedDays);
    const byDayRequests = result.byDay.reduce((sum, row) => sum + row.requests, 0);
    expect(byDayRequests).toBe(records.length);
    const hourlyRequests = result.hourly.reduce((sum, row) => sum + row.facts.requests, 0);
    expect(hourlyRequests).toBe(records.length);
    assertPerfBudget(
      evaluatePerfBudget({
        label: '账本分模型/用途/本地日聚合',
        durationMs: aggregate.durationMs,
        budgetMs: AGGREGATE_BUDGET_MS,
      }),
    );
  });
});
