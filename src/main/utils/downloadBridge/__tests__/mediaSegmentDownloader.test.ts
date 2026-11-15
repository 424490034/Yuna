import type { MediaTrackPlan } from '../../mediaDownload/types';
import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentEngineStatus,
  SegmentPollScheduler,
} from '../mediaSegmentEngine';
import {
  SegmentDownloader,
  type SegmentDownloadProgress,
} from '../mediaSegmentDownloader';

/** 假任务 */
interface FakeTask {
  /** 状态 */
  status: SegmentEngineStatus;
  /** 已完成字节 */
  completed: number;
  /** 总字节 */
  total: number;
}

/** 假分片引擎 */
class FakeEngine implements MediaSegmentEngine {
  /** 任务表 */
  tasks = new Map<string, FakeTask>();
  /** gid 序号 */
  seq = 0;
  /** 提交记录 */
  submitted: SegmentAddParams[] = [];

  /** 模拟每秒完成字节 */
  setStatus(gid: string, status: SegmentEngineStatus): void {
    const task = this.tasks.get(gid);
    if (task) {
      task.status = status;
    }
  }

  addUri(params: SegmentAddParams): Promise<string> {
    this.seq += 1;
    const gid = `g${this.seq}`;
    this.tasks.set(gid, { status: 'active', completed: 0, total: 100 });
    this.submitted.push(params);
    return Promise.resolve(gid);
  }

  tellStatus(gid: string): Promise<SegmentEngineSnapshot | null> {
    const task = this.tasks.get(gid);
    return Promise.resolve(
      task
        ? {
            status: task.status,
            completedLength: task.completed,
            totalLength: task.total,
          }
        : null,
    );
  }

  pause(gid: string): Promise<void> {
    this.setStatus(gid, 'paused');
    return Promise.resolve();
  }

  resume(gid: string): Promise<void> {
    this.setStatus(gid, 'active');
    return Promise.resolve();
  }

  remove(gid: string): Promise<void> {
    this.tasks.delete(gid);
    return Promise.resolve();
  }

  /** 当前活动 gid */
  activeGids(): string[] {
    return [...this.tasks.entries()]
      .filter(([, task]) => task.status === 'active')
      .map(([gid]) => gid);
  }
}

/** 轨道计划 */
const createTrack = (count: number): MediaTrackPlan => ({
  role: 'video',
  container: 'mpegts',
  segments: Array.from({ length: count }, (_item, index) => ({
    url: `https://cdn.example.com/${index}.ts`,
    sequence: index,
    durationMs: 1000,
  })),
});

/**
 * 等待微任务清空
 */
const flush = async (): Promise<void> => {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
  }
};

/**
 * 创建测试环境
 * @param count 分片数
 * @param concurrency 并发
 * @param retries 重试次数
 */
const createHarness = (
  count: number,
  concurrency = 2,
  retries = 1,
): {
  engine: FakeEngine;
  downloader: SegmentDownloader;
  progress: SegmentDownloadProgress[];
  tick: () => Promise<void>;
} => {
  const engine = new FakeEngine();
  const progress: SegmentDownloadProgress[] = [];
  const control: { poll: (() => void | Promise<void>) | null } = {
    poll: null,
  };
  const pollScheduler: SegmentPollScheduler = (callback) => {
    control.poll = callback;
    return () => {
      control.poll = null;
    };
  };
  const downloader = new SegmentDownloader({
    engine,
    dir: 'C:/tmp/segments',
    concurrency,
    retries,
    headers: { referer: 'https://example.com' },
    pollScheduler,
    extension: '.ts',
    onProgress: (value) => progress.push(value),
  });
  return {
    engine,
    downloader,
    progress,
    tick: async () => {
      const callback = control.poll;
      if (callback) {
        await callback();
      }
      await flush();
    },
  };
};

describe('分段下载器', () => {
  it('按并发上限提交并统计字节进度', async () => {
    const harness = createHarness(3, 2);
    const resultPromise = harness.downloader.run(createTrack(3));
    await flush();
    expect(harness.engine.submitted).toHaveLength(2);

    const [first, second] = harness.engine.activeGids();
    harness.engine.tasks.get(first)!.completed = 100;
    harness.engine.setStatus(first, 'complete');
    harness.engine.tasks.get(second)!.completed = 50;
    await harness.tick();

    expect(harness.engine.submitted).toHaveLength(3);
    const latest = harness.progress[harness.progress.length - 1];
    expect(latest.downloadedBytes).toBe(150);
    expect(latest.completedParts).toBe(1);

    harness.engine.activeGids().forEach((gid) => {
      harness.engine.tasks.get(gid)!.completed = 100;
      harness.engine.setStatus(gid, 'complete');
    });
    await harness.tick();
    const result = await resultPromise;
    expect(result.partPaths).toHaveLength(3);
    expect(result.partPaths[0]).toContain('000000.ts');
    expect(result.partPaths[2]).toContain('000002.ts');
  });

  it('暂停全部 gid 并在恢复后继续调度', async () => {
    const harness = createHarness(3, 2);
    const resultPromise = harness.downloader.run(createTrack(3));
    await flush();
    const pausedGids = harness.engine.activeGids();
    expect(await harness.downloader.pause()).toBe(true);
    expect(harness.engine.activeGids()).toHaveLength(0);
    expect(harness.engine.submitted).toHaveLength(2);

    expect(await harness.downloader.resume()).toBe(true);
    expect(harness.engine.activeGids().sort()).toEqual(pausedGids.sort());

    harness.engine.activeGids().forEach((gid) => {
      harness.engine.tasks.get(gid)!.completed = 100;
      harness.engine.setStatus(gid, 'complete');
    });
    await harness.tick();
    harness.engine.activeGids().forEach((gid) => {
      harness.engine.tasks.get(gid)!.completed = 100;
      harness.engine.setStatus(gid, 'complete');
    });
    await harness.tick();
    await expect(resultPromise).resolves.toBeTruthy();
  });

  it('取消后移除全部分片并拒绝运行', async () => {
    const harness = createHarness(4, 2);
    const resultPromise = harness.downloader.run(createTrack(4));
    await flush();
    const gids = harness.engine.activeGids();
    await harness.downloader.cancel();
    await expect(resultPromise).rejects.toThrow('取消');
    expect(gids.every((gid) => !harness.engine.tasks.has(gid))).toBe(true);
    expect(harness.downloader.getActiveGids()).toHaveLength(0);
  });

  it('分片失败后重试，超过重试次数后报错', async () => {
    const harness = createHarness(1, 1, 1);
    const resultPromise = harness.downloader.run(createTrack(1));
    await flush();
    const first = harness.engine.activeGids()[0];
    harness.engine.setStatus(first, 'error');
    await harness.tick();
    expect(harness.engine.submitted).toHaveLength(2);

    const retried = harness.engine.activeGids()[0];
    harness.engine.setStatus(retried, 'error');
    await harness.tick();
    await expect(resultPromise).rejects.toThrow('分片');
  });
});
