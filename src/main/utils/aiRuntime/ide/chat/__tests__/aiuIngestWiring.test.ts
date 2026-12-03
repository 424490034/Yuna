/**
 * @jest-environment node
 */
// info aiu 端到端：IdeUsageEvent → 账本 ingest → 聚合 → 看板均携带 aiuNano，NULL≠0

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearIdeUsageStore,
  flushIdeUsageJournal,
  overrideUsageSettingReaderForTest,
  readIdeUsageEvents,
  readIdeUsageJournalAggregate,
  recordToolApprovalUsageFragment,
  recordUsageEvent,
} from '../usageStatsService';
import {
  USAGE_JOURNAL_FILE_NAME,
  clearUsageJournal,
} from '../../stats/usageJournalService';
import { buildCostDashboard } from '../../stats/costDashboardCore';
import type { PeakPricingContext } from '../../../../petDesktop/petUsageCost';

/** 全局币种上下文 */
const ctx: PeakPricingContext = {
  mode: 'off',
  globalMultiplier: 1,
  globalHours: [],
  holidays: [],
  workdays: [],
  currency: 'USD',
  usdToCny: 7,
};

/** 临时数据目录 */
let tempDir: string;
/** 账本文件 */
let journalFile: string;

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-aiu-wiring-'));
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

describe('aiu 端到端', () => {
  it('usage 事件携带 aiuNano，账本聚合与看板同口径（显式 0 有效）', async () => {
    const at = Date.now();
    recordUsageEvent({
      at,
      modelId: 'credits-model',
      providerId: 'provider-a',
      purpose: 'turn',
      input: 100,
      output: 20,
      aiuNano: 436_590_000,
    });
    recordUsageEvent({
      at: at + 1,
      modelId: 'credits-model',
      providerId: 'provider-a',
      purpose: 'turn',
      input: 10,
      output: 2,
      aiuNano: 0,
    });
    recordUsageEvent({
      at: at + 2,
      modelId: 'unknown-credits-model',
      providerId: 'provider-a',
      purpose: 'turn',
      input: 5,
      output: 1,
    });

    await flushIdeUsageJournal();
    const aggregate = await readIdeUsageJournalAggregate();
    expect(aggregate).not.toBeNull();
    expect(aggregate?.total.aiuNano).toBe(436_590_000);
    expect(aggregate?.byModel[0]?.aiuNano).toBe(436_590_000);

    const events = readIdeUsageEvents();
    expect(events.map((event) => event.aiuNano)).toEqual([436_590_000, 0, undefined]);

    const dashboard = buildCostDashboard({
      events,
      fromMs: at - 1,
      toMs: at + 3,
      pricing: [],
      ctx,
    });
    expect(dashboard.totals.aiuNano).toBe(436_590_000);
    expect(dashboard.details.find((row) => row.at === at)?.aiuNano).toBe(436_590_000);
    expect(dashboard.details.find((row) => row.at === at + 1)?.aiuNano).toBe(0);
    expect(dashboard.details.find((row) => row.at === at + 2)?.aiuNano).toBeNull();
  });

  it('审批片段落账本并由聚合合并，不增加用量请求数', async () => {
    const at = Date.now();
    recordToolApprovalUsageFragment({
      at,
      record: {
        toolCallId: 'call-1',
        sessionFile: 's.jsonl',
        folder: 's',
        toolName: 'run_command',
        requestedAt: at,
      },
    });
    recordToolApprovalUsageFragment({
      at: at + 1,
      record: {
        toolCallId: 'call-1',
        sessionFile: 's.jsonl',
        folder: 's',
        toolName: 'run_command',
        approved: false,
        resolvedAt: at + 1,
      },
    });

    await flushIdeUsageJournal();
    const aggregate = await readIdeUsageJournalAggregate();
    expect(aggregate?.total.requests).toBe(0);
    expect(aggregate?.approvals).toHaveLength(1);
    expect(aggregate?.approvals[0]).toMatchObject({
      toolCallId: 'call-1',
      requestedAt: at,
      resolvedAt: at + 1,
      approved: false,
    });
  });
});
