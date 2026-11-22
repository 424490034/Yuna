/**
 * usageStatsService 用量账本范围测试 — 区间过滤与设置状态原因。
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  readUsageJournalAggregateRange,
  usageJournalFileOf,
} from '../../stats/usageJournalService';
import { getUsageJournalStore, resetUsageJournalStoresForTest } from '../../stats/usageJournalStore';
import {
  overrideUsageSettingReaderForTest,
  readIdeUsageJournalRange,
} from '../usageStatsService';

/** 每个用例独立的临时目录 */
let tempDir: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-usage-range-'));
});

afterEach(async () => {
  overrideUsageSettingReaderForTest(null);
  resetUsageJournalStoresForTest();
  await fsp.rm(tempDir, { recursive: true, force: true });
});

describe('readUsageJournalAggregateRange', () => {
  it('仅聚合同区间内的调用记录', async () => {
    const file = path.join(tempDir, 'usage-journal.jsonl');
    const store = getUsageJournalStore(file);
    await store.append({ at: 10, modelId: 'a', input: 100, output: 10 });
    await store.append({ at: 20, modelId: 'a', input: 50, output: 5 });
    await store.append({ at: 30, modelId: 'b', input: 1, output: 1 });

    const aggregate = await readUsageJournalAggregateRange(file, 15, 25);

    expect(aggregate.total.requests).toBe(1);
    expect(aggregate.total.inputTokens).toBe(50);
    expect(aggregate.byModel.map((row) => row.modelId)).toEqual(['a']);
  });
});

describe('readIdeUsageJournalRange', () => {
  it('统计开启且存在数据目录时返回区间聚合', async () => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: tempDir }));
    const file = usageJournalFileOf(path.join(tempDir, 'usage-stats.json'));
    const store = getUsageJournalStore(file);
    await store.append({ at: 10, modelId: 'a', input: 10 });
    await store.append({ at: 20, modelId: 'a', input: 20 });

    const result = await readIdeUsageJournalRange(15, 25);

    expect(result.available).toBe(true);
    if (result.available) {
      expect(result.aggregate.total.requests).toBe(1);
      expect(result.aggregate.total.inputTokens).toBe(20);
    }
  });

  it('统计关闭时返回 disabled 原因', async () => {
    overrideUsageSettingReaderForTest(() => ({ enabled: false, dataDir: tempDir }));
    await expect(readIdeUsageJournalRange(0, 1)).resolves.toEqual({
      available: false,
      reason: 'disabled',
    });
  });

  it('缺少数据目录时返回 no-directory 原因', async () => {
    overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: '' }));
    await expect(readIdeUsageJournalRange(0, 1)).resolves.toEqual({
      available: false,
      reason: 'no-directory',
    });
  });
});
