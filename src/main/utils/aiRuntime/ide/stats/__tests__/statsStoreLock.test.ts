/**
 * @jest-environment node
 */
// info 统计存储锁：独占写入、锁超时、陈旧锁回收、并发串行与读取不被写锁阻塞

import * as fs from 'node:fs';
import * as fsp from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  StatsStoreLockTimeoutError,
  acquireStatsStoreLock,
  isStatsStoreLocked,
  lockFileOf,
  readStatsStoreFileLockFree,
  withStatsStoreLock,
} from '../statsStoreLock';

/** 临时目标文件与锁文件 */
let tempDir: string;
let targetFile: string;

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-stats-lock-'));
  targetFile = path.join(tempDir, 'usage-stats.json');
});

afterEach(async () => {
  await fsp.rm(tempDir, { recursive: true, force: true });
});

describe('statsStoreLock 文件锁', () => {
  it('获取锁后创建锁文件，释放后移除且可再次获取', async () => {
    const handle = await acquireStatsStoreLock(targetFile);
    expect(isStatsStoreLocked(targetFile)).toBe(true);
    expect(fs.existsSync(lockFileOf(targetFile))).toBe(true);
    await handle.release();
    expect(isStatsStoreLocked(targetFile)).toBe(false);
    const again = await acquireStatsStoreLock(targetFile);
    await again.release();
  });

  it('锁被占用时按超时抛错并带错误码', async () => {
    const held = await acquireStatsStoreLock(targetFile);
    try {
      await expect(
        acquireStatsStoreLock(targetFile, { timeoutMs: 30, pollMs: 5 }),
      ).rejects.toMatchObject({
        name: 'StatsStoreLockTimeoutError',
        code: 'STATS_STORE_LOCKED',
      });
      await expect(
        acquireStatsStoreLock(targetFile, { timeoutMs: 30, pollMs: 5 }),
      ).rejects.toBeInstanceOf(StatsStoreLockTimeoutError);
    } finally {
      await held.release();
    }
  });

  it('陈旧锁超过阈值后可被回收并获取', async () => {
    const lockFile = lockFileOf(targetFile);
    fs.writeFileSync(lockFile, JSON.stringify({ pid: 1, token: 'stale' }), 'utf8');
    // info 把锁文件修改时间改为 10 秒前，模拟持有者崩溃后遗留的锁
    const past = new Date(Date.now() - 10_000);
    fs.utimesSync(lockFile, past, past);
    const handle = await acquireStatsStoreLock(targetFile, {
      timeoutMs: 200,
      staleMs: 5_000,
      pollMs: 5,
    });
    expect(isStatsStoreLocked(targetFile)).toBe(true);
    await handle.release();
    expect(isStatsStoreLocked(targetFile)).toBe(false);
  });

  it('并发写入按获取顺序串行，不会重叠执行', async () => {
    /** 执行顺序记录 */
    const order: string[] = [];
    /** 首个任务等待释放的闸门 */
    let releaseFirst: () => void = () => undefined;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const first = withStatsStoreLock(targetFile, async () => {
      order.push('first-start');
      await firstGate;
      order.push('first-end');
    });
    // info 等首个任务真正拿到锁后，再发起第二个任务，确保断言的是等待语义
    for (let attempt = 0; attempt < 50 && !isStatsStoreLocked(targetFile); attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(isStatsStoreLocked(targetFile)).toBe(true);
    const second = withStatsStoreLock(targetFile, async () => {
      order.push('second-start');
      order.push('second-end');
    });
    // info 留出第二个任务尝试获取锁的时间，确认其未与首个任务重叠
    await new Promise((resolve) => setTimeout(resolve, 40));
    expect(order).toEqual(['first-start']);
    releaseFirst();
    await Promise.all([first, second]);
    expect(order).toEqual(['first-start', 'first-end', 'second-start', 'second-end']);
  }, 15_000);

  it('任务抛错时释放锁，异常继续上抛', async () => {
    await expect(
      withStatsStoreLock(targetFile, async () => {
        throw new Error('task-boom');
      }),
    ).rejects.toThrow('task-boom');
    expect(isStatsStoreLocked(targetFile)).toBe(false);
  });

  it('持锁期间读取已提交文件不被阻塞', async () => {
    await fsp.writeFile(targetFile, '{"tokenEvents":[]}', 'utf8');
    const held = await acquireStatsStoreLock(targetFile);
    try {
      // info 读取路径不等待写锁：直接读到最后一次提交内容
      await expect(readStatsStoreFileLockFree(targetFile)).resolves.toBe('{"tokenEvents":[]}');
    } finally {
      await held.release();
    }
    await expect(readStatsStoreFileLockFree(path.join(tempDir, 'missing.json'))).resolves.toBeNull();
  });
});
