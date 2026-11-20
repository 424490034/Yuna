/**
 * @jest-environment node
 */
import { Aria2DownloadCore } from '../core/downloadCore';
import {
  createDefaultSettings,
  type ServerSettings,
  type SettingsPersistence,
} from '../core/settings';
import { DEFAULT_TUNING_SETTINGS } from '../core/tuning';
import {
  createQueueEngine,
  type QueueEngineStatus,
  type QueueEngineTask,
} from './helpers/queueEngine';

/** 创建内存设置存储 */
const createMemoryStore = (
  initial: ServerSettings = createDefaultSettings(),
) => {
  let current = initial;
  const read = jest.fn(async () => current);
  const write = jest.fn(async (next: ServerSettings) => {
    current = next;
  });
  const store: SettingsPersistence = { read, write };
  return { store, write, current: () => current };
};

/** 创建可手动完成的 Promise */
const createDeferred = <T>() => {
  /** 完成回调 */
  let resolve!: (value: T | PromiseLike<T>) => void;
  /** 失败回调 */
  let reject!: (reason?: unknown) => void;
  /** 待完成 Promise */
  const promise = new Promise<T>((innerResolve, innerReject) => {
    resolve = innerResolve;
    reject = innerReject;
  });
  return { promise, resolve, reject };
};

/** 等待微任务与定时器队列刷新 */
const flush = async (): Promise<void> => {
  await Promise.resolve();
  await new Promise<void>((resolve) => {
    setImmediate(resolve);
  });
};

/** 创建使用假队列引擎的下载核心 */
const createCore = (
  engine: ReturnType<typeof createQueueEngine>,
  settingsStore?: SettingsPersistence,
): Aria2DownloadCore =>
  new Aria2DownloadCore({
    rpc: engine.rpc,
    policy: { defaultDir: '/downloads', allowedDirs: ['/downloads'] },
    allowedSchemes: ['http', 'https', 'magnet'],
    maxTasksPerAdd: 10,
    settingsStore,
  });

/** 构造指定状态的队列任务 */
const task = (
  gid: string,
  status: QueueEngineStatus = 'waiting',
): QueueEngineTask => ({ gid, status });

describe('并发上限与全局暂停恢复边界', () => {
  it('并发上限即时下发且服务重启后重新应用持久化值', async () => {
    const memory = createMemoryStore();
    const engine = createQueueEngine({ tasks: [] });
    const core = createCore(engine, memory.store);

    await core.updateSettings({
      tuning: { ...DEFAULT_TUNING_SETTINGS, maxConcurrentDownloads: 2 },
    });
    /** 读取最近一次全局选项 */
    const readLastOptions = (): Record<string, string> => {
      const calls = engine.fake.changeGlobalOption.mock.calls;
      return calls[calls.length - 1][0];
    };
    expect(readLastOptions()['max-concurrent-downloads']).toBe('2');

    const restarted = createCore(engine, memory.store);
    const saved = await restarted.getSettings();
    expect(saved.tuning.maxConcurrentDownloads).toBe(2);
    await restarted.updateSettings(saved);
    expect(readLastOptions()['max-concurrent-downloads']).toBe('2');
  });

  it('暂停全部只影响活动与等待任务，恢复全部只恢复暂停任务', async () => {
    const engine = createQueueEngine({
      tasks: [
        task('a1', 'active'),
        task('a2', 'active'),
        task('w1'),
        task('w2'),
        task('p1', 'paused'),
        task('c1', 'complete'),
        task('e1', 'error'),
      ],
    });
    const core = createCore(engine);

    await core.pauseAll();
    expect(engine.statusOf('a1')).toBe('paused');
    expect(engine.statusOf('a2')).toBe('paused');
    expect(engine.statusOf('w1')).toBe('paused');
    expect(engine.statusOf('w2')).toBe('paused');
    expect(engine.statusOf('p1')).toBe('paused');
    expect(engine.statusOf('c1')).toBe('complete');
    expect(engine.statusOf('e1')).toBe('error');

    const pausedSnapshot = engine.statuses();
    await core.pauseAll();
    expect(engine.statuses()).toEqual(pausedSnapshot);
    expect(engine.statusOf('c1')).toBe('complete');
    expect(engine.statusOf('e1')).toBe('error');

    await core.resumeAll();
    expect(engine.statusOf('a1')).toBe('waiting');
    expect(engine.statusOf('a2')).toBe('waiting');
    expect(engine.statusOf('w1')).toBe('waiting');
    expect(engine.statusOf('w2')).toBe('waiting');
    expect(engine.statusOf('p1')).toBe('waiting');
    expect(engine.statusOf('c1')).toBe('complete');
    expect(engine.statusOf('e1')).toBe('error');

    const resumedSnapshot = engine.statuses();
    await core.resumeAll();
    expect(engine.statuses()).toEqual(resumedSnapshot);
    expect(engine.queue()).toEqual(['a1', 'a2', 'w1', 'w2', 'p1']);

    expect(engine.fake.pauseAll).toHaveBeenCalledTimes(2);
    expect(engine.fake.unpauseAll).toHaveBeenCalledTimes(2);
    expect(engine.fake.forcePause).not.toHaveBeenCalled();
    expect(engine.fake.unpause).not.toHaveBeenCalled();
  });

  it('单任务暂停与恢复重复执行幂等且不改变已停止任务', async () => {
    const engine = createQueueEngine({
      tasks: [
        task('a', 'active'),
        task('p', 'paused'),
        task('c', 'complete'),
        task('e', 'error'),
      ],
    });
    const core = createCore(engine);

    await core.pauseTask('a');
    await core.pauseTask('a');
    expect(engine.statusOf('a')).toBe('paused');

    await core.resumeTask('a');
    await core.resumeTask('a');
    expect(engine.statusOf('a')).toBe('waiting');

    await core.pauseTask('p');
    expect(engine.statusOf('p')).toBe('paused');

    await expect(core.pauseTask('c')).rejects.toMatchObject({
      statusCode: 502,
      code: 'ARIA2_PAUSE_FAILED',
    });
    await expect(core.resumeTask('e')).rejects.toMatchObject({
      statusCode: 502,
      code: 'ARIA2_RESUME_FAILED',
    });
    expect(engine.statusOf('c')).toBe('complete');
    expect(engine.statusOf('e')).toBe('error');
  });

  it('批量暂停与恢复不改变已停止或错误任务状态', async () => {
    const engine = createQueueEngine({
      tasks: [
        task('w1'),
        task('p1', 'paused'),
        task('c1', 'complete'),
        task('e1', 'error'),
      ],
    });
    const core = createCore(engine);

    const paused = await core.batchPause(['w1', 'p1', 'c1', 'e1']);
    expect(paused.failedCount).toBe(2);
    expect(engine.statusOf('w1')).toBe('paused');
    expect(engine.statusOf('p1')).toBe('paused');
    expect(engine.statusOf('c1')).toBe('complete');
    expect(engine.statusOf('e1')).toBe('error');

    const resumed =     await core.batchResume(['w1', 'p1', 'c1', 'e1']);
    expect(resumed.failedCount).toBe(2);
    expect(engine.statusOf('w1')).toBe('waiting');
    expect(engine.statusOf('p1')).toBe('waiting');
    expect(engine.statusOf('c1')).toBe('complete');
    expect(engine.statusOf('e1')).toBe('error');
  });

  it('全局暂停等待在途任务操作，多核心实例保持顺序', async () => {
    const engine = createQueueEngine({
      tasks: [task('a', 'active'), task('b', 'active')],
    });
    const firstCore = createCore(engine);
    const secondCore = createCore(engine);
    const started = createDeferred<void>();
    const release = createDeferred<void>();
    const original = engine.fake.forcePause.getMockImplementation();
    if (!original) {
      throw new Error('缺少 forcePause 实现');
    }
    engine.fake.forcePause.mockImplementationOnce(async (gid: string) => {
      started.resolve();
      await release.promise;
      return original(gid);
    });

    const pause = firstCore.pauseTask('a');
    await started.promise;
    const pauseAll = secondCore.pauseAll();
    await flush();
    expect(engine.fake.pauseAll).not.toHaveBeenCalled();

    release.resolve();
    await Promise.all([pause, pauseAll]);
    expect(engine.fake.pauseAll).toHaveBeenCalledTimes(1);
    expect(engine.statusOf('a')).toBe('paused');
    expect(engine.statusOf('b')).toBe('paused');
  });

  it('长批次移动期间单任务暂停可完成且不改变移动顺序', async () => {
    const engine = createQueueEngine({
      tasks: ['a', 'b', 'c', 'd', 'p'].map((gid) => task(gid)),
    });
    const core = createCore(engine);
    const started = createDeferred<void>();
    const release = createDeferred<void>();
    const original = engine.fake.changePosition.getMockImplementation();
    if (!original) {
      throw new Error('缺少 changePosition 实现');
    }
    engine.fake.changePosition.mockImplementationOnce(
      async (gid: string, pos: number, how: string) => {
        started.resolve();
        await release.promise;
        return original(gid, pos, how);
      },
    );

    const move = core.moveTasks({ gids: ['c', 'd'], direction: 'top' });
    await started.promise;

    await core.pauseTask('p');
    expect(engine.statusOf('p')).toBe('paused');
    expect(engine.queue()).toEqual(['a', 'b', 'c', 'd', 'p']);

    release.resolve();
    const result = await move;
    expect(result.moved).toEqual(['c', 'd']);
    expect(engine.queue()).toEqual(['c', 'd', 'a', 'b', 'p']);
  });

  it('不同任务的操作按任务键并行执行', async () => {
    const engine = createQueueEngine({
      tasks: [task('a', 'active'), task('b', 'active')],
    });
    const core = createCore(engine);
    const started = createDeferred<void>();
    const release = createDeferred<void>();
    const original = engine.fake.forcePause.getMockImplementation();
    if (!original) {
      throw new Error('缺少 forcePause 实现');
    }
    engine.fake.forcePause.mockImplementationOnce(async (gid: string) => {
      started.resolve();
      await release.promise;
      return original(gid);
    });

    const pauseA = core.pauseTask('a');
    await started.promise;
    await core.pauseTask('b');
    expect(engine.statusOf('b')).toBe('paused');

    release.resolve();
    await pauseA;
    expect(engine.statusOf('a')).toBe('paused');
  });
});
