/**
 * 写作历史快照测试：时间戳、稀疏保留与快照读写。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  compareStamps,
  listSnapshots,
  readSnapshot,
  stampOf,
  stampTime,
  takeSnapshot,
  thinSnapshots,
} from '../writingHistory';

describe('writingHistory', () => {
  it('解析时间戳并稀疏保留', () => {
    const now = new Date('2026-11-22T12:00:00Z');
    const recent = stampOf(new Date(now.getTime() - 10 * 60_000));
    const dayOld = stampOf(new Date(now.getTime() - 26 * 60 * 60_000));
    expect(stampTime(recent)).not.toBeNull();
    expect(compareStamps('20261122T101500', '20261122T101500-2')).toBeLessThan(0);
    const kept = thinSnapshots([recent, dayOld], now);
    expect(kept).toContain(recent);
    expect(kept).toContain(dayOld);
  });

  it('写入、列出与读取快照，相同内容不重复写入', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'writing-history-'));
    try {
      const now = new Date('2026-11-22T10:15:00Z');
      const first = await takeSnapshot(root, 'scene-1', 'first text', now);
      expect(first).toBe('20261122T101500');
      const same = await takeSnapshot(root, 'scene-1', 'first text', new Date(now.getTime() + 1000));
      expect(same).toBeNull();
      const second = await takeSnapshot(root, 'scene-1', 'second text', new Date(now.getTime() + 5000));
      expect(second).not.toBeNull();
      const items = await listSnapshots(root, 'scene-1');
      expect(items).toHaveLength(2);
      expect(items[0].stamp).toBe(second);
      expect(await readSnapshot(root, items[0].snapshot)).toBe('second text');
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
