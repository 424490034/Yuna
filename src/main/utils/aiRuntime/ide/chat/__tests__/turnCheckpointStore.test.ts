/**
 * 轮检查点存储测试（W5.4）
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  clearTurnCheckpoint,
  readTurnCheckpoints,
  TURN_CHECKPOINT_DIR_ENV,
  writeTurnCheckpoint,
} from '../turnCheckpointStore';

describe('turnCheckpointStore', () => {
  let dir: string;
  const originalEnv = process.env[TURN_CHECKPOINT_DIR_ENV];

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'turn-checkpoints-'));
    process.env[TURN_CHECKPOINT_DIR_ENV] = dir;
  });

  afterEach(() => {
    if (originalEnv === undefined) {
      delete process.env[TURN_CHECKPOINT_DIR_ENV];
    } else {
      process.env[TURN_CHECKPOINT_DIR_ENV] = originalEnv;
    }
    rmSync(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('写入后可读取，清理后消失', async () => {
    await writeTurnCheckpoint({ threadId: 't1', updatedAt: 100, text: 'partial' });
    expect(await readTurnCheckpoints()).toEqual([
      { threadId: 't1', updatedAt: 100, text: 'partial' },
    ]);
    await clearTurnCheckpoint('t1');
    expect(await readTurnCheckpoints()).toEqual([]);
  });

  it('损坏文件被跳过', async () => {
    const fs = await import('node:fs/promises');
    await fs.writeFile(path.join(dir, 'broken.json'), '{not-json', 'utf8');
    await writeTurnCheckpoint({ threadId: 't2', updatedAt: 200, text: 'ok' });
    const checkpoints = await readTurnCheckpoints();
    expect(checkpoints.map((item) => item.threadId)).toEqual(['t2']);
  });
});
