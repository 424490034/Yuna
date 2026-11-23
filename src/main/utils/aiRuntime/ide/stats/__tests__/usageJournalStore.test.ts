/**
 * usageJournalStore 测试：追加/读取往返、并发追加、损坏行、空数据与半截行恢复
 */

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { serializeUsageJournalRecord } from '../usageJournalCore';
import {
  createUsageJournalStore,
  getUsageJournalStore,
  resetUsageJournalStoresForTest,
} from '../usageJournalStore';
import { StatsStoreLockTimeoutError, acquireStatsStoreLock } from '../statsStoreLock';

/** 每个用例独立的临时目录与账本文件 */
let tempDir: string;
let journalFile: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-usage-journal-'));
  journalFile = path.join(tempDir, 'usage-journal.jsonl');
});

afterEach(async () => {
  resetUsageJournalStoresForTest();
  await fsp.rm(tempDir, { recursive: true, force: true });
});

describe('usageJournalStore', () => {
  it('追加后可逐条读回', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    expect(await store.append({ at: 1, modelId: 'a', input: 10, output: 2 })).toBe(true);
    expect(await store.append({ at: 2, modelId: 'b', purpose: 'title' })).toBe(true);
    const result = await store.read();
    expect(result.fileExists).toBe(true);
    expect(result.corruptLines).toBe(0);
    expect(result.records).toEqual([
      { at: 1, modelId: 'a', input: 10, output: 2 },
      { at: 2, modelId: 'b', purpose: 'title' },
    ]);
  });

  it('并发追加全部落盘且顺序可读', async () => {
    const store = getUsageJournalStore(journalFile);
    const bulk = Array.from({ length: 60 }, (_, index) => ({
      at: 1000 + index,
      modelId: `model-${index % 3}`,
      input: index,
    }));
    await Promise.all(bulk.map((record) => store.append(record)));
    const result = await store.read();
    expect(result.records).toHaveLength(bulk.length);
    expect(result.records.map((record) => record.at)).toEqual(bulk.map((record) => record.at));
  });

  it('批量追加一次写入并返回条数', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    const written = await store.appendMany([
      { at: 1, modelId: 'a' },
      { at: 2, modelId: 'b' },
      { at: 3, modelId: 'c' },
    ]);
    expect(written).toBe(3);
    expect((await store.read()).records).toHaveLength(3);
    expect(await store.appendMany([])).toBe(0);
  });

  it('文件缺失按空数据处理', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    const result = await store.read();
    expect(result).toEqual({ records: [], corruptLines: 0, fileExists: false });
  });

  it('损坏行跳过并计数，正常行仍可读', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    await store.append({ at: 1, modelId: 'a' });
    await fsp.appendFile(journalFile, '{broken\n', 'utf8');
    await store.append({ at: 2, modelId: 'b' });
    const result = await store.read();
    expect(result.records.map((record) => record.at)).toEqual([1, 2]);
    expect(result.corruptLines).toBe(1);
  });

  it('半截行无换行结尾时追加前补齐换行', async () => {
    const existing = serializeUsageJournalRecord({ at: 1, modelId: 'first' });
    await fsp.writeFile(journalFile, existing, 'utf8');
    const store = createUsageJournalStore({ file: journalFile });
    await store.append({ at: 2, modelId: 'second' });
    const result = await store.read();
    expect(result.records).toEqual([
      { at: 1, modelId: 'first' },
      { at: 2, modelId: 'second' },
    ]);
    expect(result.corruptLines).toBe(0);
  });

  it('清空后读取为空且可继续追加', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    await store.append({ at: 1, modelId: 'a' });
    await store.clear();
    expect((await store.read()).fileExists).toBe(false);
    await store.append({ at: 2, modelId: 'b' });
    const result = await store.read();
    expect(result.records).toEqual([{ at: 2, modelId: 'b' }]);
  });

  it('flush 等待在途追加完成', async () => {
    const store = createUsageJournalStore({ file: journalFile });
    void store.append({ at: 1, modelId: 'a' });
    void store.append({ at: 2, modelId: 'b' });
    await store.flush();
    expect((await store.read()).records).toHaveLength(2);
  });

  it('两个独立存储实例并发追加由文件锁串行，记录不丢失', async () => {
    const left = createUsageJournalStore({ file: journalFile });
    const right = createUsageJournalStore({ file: journalFile });
    const bulkLeft = Array.from({ length: 20 }, (_, index) => ({
      at: 1000 + index,
      modelId: 'left',
    }));
    const bulkRight = Array.from({ length: 20 }, (_, index) => ({
      at: 2000 + index,
      modelId: 'right',
    }));
    await Promise.all([left.appendMany(bulkLeft), right.appendMany(bulkRight)]);
    const result = await left.read();
    expect(result.records).toHaveLength(40);
    expect(result.records.filter((record) => record.modelId === 'left')).toHaveLength(20);
    expect(result.records.filter((record) => record.modelId === 'right')).toHaveLength(20);
    expect(result.corruptLines).toBe(0);
  });

  it('写锁被占用时追加按超时失败，读取仍返回已提交内容', async () => {
    const store = createUsageJournalStore({
      file: journalFile,
      lockTimeoutMs: 30,
      lockPollMs: 5,
    });
    await store.append({ at: 1, modelId: 'committed' });
    const held = await acquireStatsStoreLock(journalFile);
    try {
      const pending = store.append({ at: 2, modelId: 'blocked' });
      // info 读取路径不等待写锁：仍能读到上一次提交的记录
      const readable = await store.read();
      expect(readable.records.map((record) => record.modelId)).toEqual(['committed']);
      await expect(pending).rejects.toBeInstanceOf(StatsStoreLockTimeoutError);
    } finally {
      await held.release();
    }
  });
});
