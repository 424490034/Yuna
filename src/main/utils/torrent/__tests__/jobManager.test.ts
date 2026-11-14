/** @jest-environment node */
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  cancelTorrentJob,
  queryTorrentJob,
  startTorrentJob,
} from '../jobManager';
import type { TorrentJobSnapshot } from '../types';

/**
 * 等待作业结束
 * @param id 作业标识
 * @returns 最终快照
 */
const waitForJob = async (id: string): Promise<TorrentJobSnapshot> => {
  for (let index = 0; index < 200; index += 1) {
    const snapshot = queryTorrentJob(id);
    if (snapshot && snapshot.state !== 'hashing') {
      return snapshot;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('等待作业超时');
};

describe('种子创建作业', () => {
  // 作业完成后返回结果与完整进度
  it('完成作业并返回结果摘要', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-job-'));
    try {
      await writeFile(path.join(root, 'a.txt'), 'hello');
      const { id } = startTorrentJob({
        source: { path: root, kind: 'directory' },
        options: { pieceLength: 16 * 1024 },
      });
      const snapshot = await waitForJob(id);
      expect(snapshot.state).toBe('ready');
      if (snapshot.state !== 'ready') {
        return;
      }
      expect(snapshot.result.fileCount).toBe(1);
      expect(snapshot.result.totalSize).toBe(5);
      expect(snapshot.progress.processed).toBe(5);
      expect(snapshot.progress.total).toBe(5);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 取消作业后状态为 cancelled
  it('取消进行中的作业', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-job-'));
    try {
      await writeFile(path.join(root, 'a.txt'), 'hello');
      const { id } = startTorrentJob({
        source: { path: root, kind: 'directory' },
      });
      expect(cancelTorrentJob(id).cancelled).toBe(true);
      expect(queryTorrentJob(id)?.state).toBe('cancelled');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  // 来源不存在时记录失败原因
  it('记录失败原因', async () => {
    const { id } = startTorrentJob({
      source: { path: path.join(tmpdir(), 'yuna-missing-source'), kind: 'file' },
    });
    const snapshot = await waitForJob(id);
    expect(snapshot.state).toBe('failed');
    if (snapshot.state === 'failed') {
      expect(snapshot.error.length).toBeGreaterThan(0);
    }
  });

  // 查询未知作业返回空
  it('未知作业返回空', () => {
    expect(queryTorrentJob('missing-job')).toBeNull();
  });
});
