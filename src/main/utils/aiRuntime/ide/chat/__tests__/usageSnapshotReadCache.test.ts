/**
 * 用量快照读放大回归测试
 *
 * 覆盖：落盘后继续写入复用内存快照（不再整文件重读），清空后重新从磁盘加载一次。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearIdeUsageStore,
  flushIdeUsageStore,
  getUsageSnapshotDiskReadCountForTest,
  overrideUsageSettingReaderForTest,
  readIdeUsageEvents,
  recordUsageEvent,
} from '../usageStatsService';

/** 临时数据目录 */
let tempDir = '';

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-usage-cache-'));
  overrideUsageSettingReaderForTest(() => ({ enabled: true, dataDir: tempDir }));
});

beforeEach(() => {
  clearIdeUsageStore();
});

afterAll(() => {
  clearIdeUsageStore();
  overrideUsageSettingReaderForTest(null);
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('用量快照读取缓存', () => {
  it('落盘后继续写入不再整文件重读，事件仍完整保留', () => {
    const base = Date.now();
    recordUsageEvent({ at: base, modelId: 'model-a' });
    flushIdeUsageStore();

    const before = getUsageSnapshotDiskReadCountForTest();
    recordUsageEvent({ at: base + 1, modelId: 'model-b' });
    flushIdeUsageStore();

    // info 同一存储目标内复用缓存，第二次写入不应触发磁盘读取
    expect(getUsageSnapshotDiskReadCountForTest() - before).toBe(0);
    expect(readIdeUsageEvents().map((event) => event.modelId)).toEqual(['model-a', 'model-b']);
  });

  it('清空后缓存失效，下一次写入重新读取一次磁盘', () => {
    recordUsageEvent({ at: Date.now(), modelId: 'model-a' });
    flushIdeUsageStore();
    clearIdeUsageStore();

    const before = getUsageSnapshotDiskReadCountForTest();
    recordUsageEvent({ at: Date.now() + 1, modelId: 'model-b' });

    expect(getUsageSnapshotDiskReadCountForTest() - before).toBe(1);
    expect(readIdeUsageEvents().map((event) => event.modelId)).toEqual(['model-b']);
  });
});
