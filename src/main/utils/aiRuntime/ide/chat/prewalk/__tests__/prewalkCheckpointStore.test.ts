/**
 * prewalk 检查点存储测试
 *
 * 覆盖：写入 / 回读 / 覆盖写 / 损坏文件容错 / threadId 清洗
 */
import { mkdtempSync, rmSync, writeFile } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  PREWALK_CHECKPOINT_DIR_ENV,
  readThreadPrewalkCheckpoint,
  writePrewalkCheckpoint,
} from '../prewalkCheckpointStore';
import type { PrewalkRunCheckpoint } from '../prewalkTypes';

const writeFileAsync = promisify(writeFile);

/** 构造一次运行检查点（最小形态） */
function buildCheckpoint(threadId: string): PrewalkRunCheckpoint {
  return {
    threadId,
    modelId: 'model-a',
    startedAt: 1000,
    finishedAt: 1010,
    steps: [
      {
        id: 'ledger-consistency',
        name: '账本一致性预检',
        status: 'ok',
        durationMs: 3,
        issues: [],
      },
    ],
  };
}

describe('prewalkCheckpointStore', () => {
  let dir: string;
  const originalEnv = process.env[PREWALK_CHECKPOINT_DIR_ENV];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'prewalk-checkpoints-'));
    process.env[PREWALK_CHECKPOINT_DIR_ENV] = dir;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env[PREWALK_CHECKPOINT_DIR_ENV];
    } else {
      process.env[PREWALK_CHECKPOINT_DIR_ENV] = originalEnv;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('写入后可按线程回读', async () => {
    await writePrewalkCheckpoint(buildCheckpoint('t1'));
    const stored = await readThreadPrewalkCheckpoint('t1');
    expect(stored?.threadId).toBe('t1');
    expect(stored?.modelId).toBe('model-a');
    expect(stored?.steps).toHaveLength(1);
  });

  it('重复写入覆盖同线程旧检查点', async () => {
    await writePrewalkCheckpoint(buildCheckpoint('t1'));
    const next = { ...buildCheckpoint('t1'), finishedAt: 2000 };
    await writePrewalkCheckpoint(next);
    const stored = await readThreadPrewalkCheckpoint('t1');
    expect(stored?.finishedAt).toBe(2000);
  });

  it('未写入的线程回读为 null', async () => {
    expect(await readThreadPrewalkCheckpoint('missing')).toBeNull();
  });

  it('损坏文件回读为 null 不抛异常', async () => {
    await writeFileAsync(path.join(dir, 'broken.json'), '{not-json', 'utf8');
    expect(await readThreadPrewalkCheckpoint('broken')).toBeNull();
  });

  it('threadId 含非法字符时清洗为安全文件名', async () => {
    await writePrewalkCheckpoint(buildCheckpoint('a/b\\c:d'));
    const stored = await readThreadPrewalkCheckpoint('a/b\\c:d');
    expect(stored?.threadId).toBe('a/b\\c:d');
  });
});
