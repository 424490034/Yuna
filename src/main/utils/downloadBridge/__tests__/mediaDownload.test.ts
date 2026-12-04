import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import {
  applyMediaProgress,
  buildMediaFfmpegArgs,
  createMediaDownloader,
  createMediaTaskStore,
  type MediaDownloadRequest,
  type MediaDownloadTask,
  type MediaDownloaderOptions,
  type MediaSpawn,
  type MediaTaskStore,
  type PersistedMediaDownloadTask,
} from '../mediaDownload';
import {
  MediaProbeError,
  type MediaProbeResult,
} from '../../mediaDownload/probe';

/** 媒体探查器 */
type MediaProbe = (
  request: MediaDownloadRequest,
  kind: 'hls' | 'dash',
) => Promise<MediaProbeResult>;

/** 可读流桩 */
type EmitterStream = EventEmitter & { setEncoding: jest.Mock };

/** 假子进程 */
interface FakeChild {
  /** 标准输出 */
  stdout: EmitterStream;
  /** 标准错误 */
  stderr: EmitterStream;
  /** 是否已结束 */
  killed: boolean;
  /** 结束进程 */
  kill: jest.Mock;
  /** 监听事件 */
  on(event: string, listener: (...args: never[]) => void): FakeChild;
  /** 触发事件 */
  emit(event: string, ...args: unknown[]): boolean;
}

/** 临时目录 */
let tempDir = '';

/** 创建假子进程 */
const createFakeChild = (partPath: string): FakeChild => {
  const stdout = Object.assign(new EventEmitter(), { setEncoding: jest.fn() });
  const stderr = Object.assign(new EventEmitter(), { setEncoding: jest.fn() });
  const child = Object.assign(new EventEmitter(), {
    stdout,
    stderr,
    killed: false,
    kill: jest.fn(() => {
      (child as unknown as { killed: boolean }).killed = true;
      return true;
    }),
  }) as unknown as FakeChild;
  fs.writeFileSync(partPath, 'media');
  return child;
};

/** 转成子进程类型 */
const asChildProcess = (child: FakeChild): ChildProcess =>
  child as unknown as ChildProcess;

/** 创建探查结果 */
const createProbeResult = (
  kind: 'hls' | 'dash',
  overrides: Partial<MediaProbeResult> = {},
): MediaProbeResult => ({
  kind,
  playlistType: 'media',
  segmentCount: 2,
  durationMs: 2000,
  encrypted: false,
  drm: false,
  live: false,
  variantCount: 0,
  variants: [],
  urls: [],
  finalUrl: 'https://cdn.example.com/master.m3u8',
  ...overrides,
});

/** 创建探查器 */
const createProbe = (overrides: Partial<MediaProbeResult> = {}): MediaProbe =>
  async (_request, kind) => createProbeResult(kind, overrides);

/** 创建下载器测试环境 */
const createHarness = (
  overrides: Partial<MediaDownloaderOptions> = {},
): {
  /** 下载器 */
  downloader: ReturnType<typeof createMediaDownloader>;
  /** 子进程列表 */
  spawned: FakeChild[];
  /** 子进程参数 */
  spawnArgs: string[][];
  /** 创建任务 */
  created: MediaDownloadTask[];
  /** 开始任务 */
  started: MediaDownloadTask[];
  /** 结束任务 */
  finished: MediaDownloadTask[];
} => {
  const spawned: FakeChild[] = [];
  const spawnArgs: string[][] = [];
  const created: MediaDownloadTask[] = [];
  const started: MediaDownloadTask[] = [];
  const finished: MediaDownloadTask[] = [];
  const { spawnProcess, ...rest } = overrides;
  const baseSpawn = (_command: string, args: string[]): ChildProcess => {
    spawnArgs.push(args);
    const child = createFakeChild(args[args.length - 1]);
    spawned.push(child);
    return asChildProcess(child);
  };
  const downloader = createMediaDownloader({
    spawnProcess: (spawnProcess ?? baseSpawn) as unknown as MediaSpawn,
    resolveFfmpeg: () => ({ ffmpegPath: 'ffmpeg', ffmpegEnv: process.env }),
    resolveHost: async () => ['93.184.216.34'],
    probeManifest: createProbe(),
    onCreated: (task) => created.push(task),
    onStarted: (task) => started.push(task),
    onFinished: (task) => finished.push(task),
    ...rest,
  });
  return { downloader, spawned, spawnArgs, created, started, finished };
};

/** 创建下载请求 */
const createRequest = (
  overrides: Partial<MediaDownloadRequest> = {},
): MediaDownloadRequest => ({
  url: 'https://cdn.example.com/master.m3u8',
  dir: tempDir,
  filename: 'video',
  ...overrides,
});

/** 构造任务 */
const createTask = (): MediaDownloadTask => ({
  id: 'media-1',
  url: 'https://cdn.example.com/master.m3u8',
  kind: 'hls',
  outputPath: path.join(tempDir, 'video.mp4'),
  filename: 'video.mp4',
  status: 'downloading',
  downloadedBytes: 0,
  speed: '',
  progress: '',
  progressPercent: null,
  durationMs: 0,
  processedMs: 0,
  error: '',
  sourcePage: '',
  createdAt: 1,
  finishedAt: 0,
});

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-media-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
  jest.useRealTimers();
});

describe('媒体下载参数', () => {
  it('构造复制封装参数并过滤不安全请求头', () => {
    const args = buildMediaFfmpegArgs(
      {
        url: 'https://cdn.example.com/master.m3u8',
        dir: tempDir,
        filename: 'video.mp4',
        referrer: 'https://example.com/watch',
        userAgent: 'Yuna/1.0',
        headers: {
          accept: '*/*',
          cookie: 'sid=secret',
          'x-bad': 'drop',
          'bad-header': 'line\r\ninjected',
        },
        media: { kind: 'hls' },
      },
      path.join(tempDir, 'video.mp4.part'),
      false,
      'hls',
    );
    expect(args).toContain('-bsf:a');
    expect(args).toContain('aac_adtstoasc');
    expect(args).toContain('-referer');
    expect(args).toContain('https://example.com/watch');
    expect(args).toContain('-user_agent');
    expect(args).toContain('Yuna/1.0');
    expect(args).toContain('-headers');
    expect(args.join('\n')).toContain('accept: */*');
    expect(args.join('\n')).toContain('cookie: sid=secret');
    expect(args.join('\n')).not.toContain('x-bad');
    expect(args).toContain('-c');
    expect(args).toContain('copy');
    expect(args).toContain('-f');
    expect(args).toContain('mp4');
    expect(args[args.length - 1]).toBe(
      path.join(tempDir, 'video.mp4.part'),
    );
  });

  it('音频回退参数改用 AAC 编码', () => {
    const args = buildMediaFfmpegArgs(
      { url: 'https://cdn.example.com/master.m3u8', dir: tempDir },
      path.join(tempDir, 'video.mp4.part'),
      true,
      'hls',
    );
    expect(args).toContain('-c:a');
    expect(args).toContain('aac');
    expect(args).toContain('-c:v');
    expect(args).not.toContain('-c');
    expect(args).not.toContain('aac_adtstoasc');
  });

  it('解析 FFmpeg 进度与百分比', () => {
    const task = { ...createTask(), durationMs: 2000 };
    applyMediaProgress(task, 'total_size=1024');
    applyMediaProgress(task, 'out_time_ms=1000000');
    applyMediaProgress(task, 'speed=1.25x');
    expect(task.downloadedBytes).toBe(1024);
    expect(task.processedMs).toBe(1000);
    expect(task.progressPercent).toBe(50);
    expect(task.speed).toBe('1.25x');
    applyMediaProgress(task, 'progress=end');
    expect(task.progress).toBe('100%');
    expect(task.progressPercent).toBe(100);
  });
});

describe('媒体下载器生命周期', () => {
  it('启动时依次触发创建与开始回调', async () => {
    const harness = createHarness();
    const task = await harness.downloader.start(createRequest());

    expect(harness.created).toHaveLength(1);
    expect(harness.created[0]).toMatchObject({
      id: task.id,
      status: 'queued',
    });
    expect(harness.started).toHaveLength(1);
    expect(harness.started[0]).toMatchObject({
      id: task.id,
      status: 'downloading',
    });
  });

  it('完成后重命名临时文件并回调通知', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    expect(started.status).toBe('downloading');
    expect(harness.spawned).toHaveLength(1);

    harness.spawned[0].stdout.emit('data', 'total_size=4096\n');
    harness.spawned[0].emit('close', 0);

    const done = harness.downloader.get(started.id);
    expect(done?.status).toBe('completed');
    expect(done?.progressPercent).toBe(100);
    expect(done && fs.existsSync(done.outputPath)).toBe(true);
    expect(fs.existsSync(`${started.outputPath}.part`)).toBe(false);
    expect(harness.finished).toHaveLength(1);
  });

  it('失败时记录错误并清理临时文件', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    const child = harness.spawned[0];
    child.stderr.emit('data', 'decoder failed');
    child.emit('close', 1);

    const failed = harness.downloader.get(started.id);
    expect(failed?.status).toBe('failed');
    expect(failed?.error).toContain('decoder failed');
    expect(fs.existsSync(`${started.outputPath}.part`)).toBe(false);
    expect(fs.existsSync(started.outputPath)).toBe(false);
  });

  it('复制失败且为音频编码问题时回退转码', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    harness.spawned[0].stderr.emit(
      'data',
      'Could not find tag for codec ac3 in stream',
    );
    harness.spawned[0].emit('close', 1);
    expect(harness.spawned).toHaveLength(2);
    expect(harness.spawnArgs[1]).toEqual(
      expect.arrayContaining(['-c:a', 'aac']),
    );

    harness.spawned[1].emit('close', 0);
    expect(harness.downloader.get(started.id)?.status).toBe('completed');
  });

  it('取消后清理并在子进程关闭时保持取消状态', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    expect(harness.downloader.cancel(started.id)).toBe(true);
    const cancelled = harness.downloader.get(started.id);
    expect(cancelled?.status).toBe('cancelled');
    expect(fs.existsSync(`${started.outputPath}.part`)).toBe(false);
    harness.spawned[0].emit('close', 0);
    expect(harness.downloader.get(started.id)?.status).toBe('cancelled');
    expect(harness.downloader.cancel('missing')).toBe(false);
  });

  it('retries failed tasks and refuses completed tasks', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    harness.downloader.cancel(started.id);

    const retried = harness.downloader.retry(started.id);

    expect(retried?.status).toBe('downloading');
    expect(harness.spawned).toHaveLength(2);
    expect(harness.downloader.retry('missing')).toBeNull();

    // 旧子进程的迟到关闭事件不能影响重试后的任务
    harness.spawned[0].emit('close', 0);
    expect(harness.downloader.get(started.id)?.status).toBe('downloading');

    harness.spawned[1].emit('close', 0);
    expect(harness.downloader.get(started.id)?.status).toBe('completed');
    expect(harness.downloader.retry(started.id)).toBeNull();
  });

  it('超过并发上限时排队并在结束后启动下一个', async () => {
    const harness = createHarness({ limits: { maxActiveTasks: 1 } });
    const first = await harness.downloader.start(createRequest());
    const second = await harness.downloader.start(createRequest());
    expect(harness.spawned).toHaveLength(1);
    expect(harness.downloader.get(second.id)?.status).toBe('queued');

    harness.spawned[0].emit('close', 0);
    expect(harness.spawned).toHaveLength(2);
    expect(harness.downloader.get(second.id)?.status).toBe('downloading');
    expect(harness.downloader.get(first.id)?.status).toBe('completed');
    harness.downloader.dispose();
  });

  it('排队任务在队首释放后才触发开始回调', async () => {
    const harness = createHarness({ limits: { maxActiveTasks: 1 } });
    const first = await harness.downloader.start(createRequest());
    const second = await harness.downloader.start(createRequest());
    expect(harness.started).toHaveLength(1);
    expect(harness.started[0].id).toBe(first.id);

    harness.spawned[0].emit('close', 0);
    expect(harness.started).toHaveLength(2);
    expect(harness.started[1].id).toBe(second.id);
    harness.downloader.dispose();
  });

  it('重试任务不会重复触发开始回调', async () => {
    const harness = createHarness();
    const started = await harness.downloader.start(createRequest());
    harness.downloader.cancel(started.id);

    const retried = harness.downloader.retry(started.id);
    expect(retried?.status).toBe('downloading');
    expect(harness.started).toHaveLength(1);
    expect(harness.started[0].id).toBe(started.id);
  });

  it('启动同步异常时任务置为失败且不向外冒泡', async () => {
    const harness = createHarness({
      spawnProcess: () => {
        throw new Error('spawn failed');
      },
    });
    const task = await harness.downloader.start(createRequest());
    expect(task.status).toBe('failed');
    expect(task.error).toContain('spawn failed');
    expect(harness.started).toHaveLength(0);
    expect(harness.finished).toHaveLength(1);
  });

  it('完成后按 TTL 清理任务', async () => {
    let clock = 1000;
    const harness = createHarness({
      now: () => clock,
      taskTtlMs: 5000,
    });
    const started = await harness.downloader.start(createRequest());
    harness.spawned[0].emit('close', 0);
    expect(harness.downloader.list()).toHaveLength(1);
    clock += 6000;
    expect(harness.downloader.list()).toHaveLength(0);
    expect(harness.downloader.get(started.id)).toBeUndefined();
  });

  it('重启后把运行中任务恢复为失败并保留请求', async () => {
    const store = createMediaTaskStore(path.join(tempDir, 'media-tasks.json'));
    const persisted: PersistedMediaDownloadTask = {
      ...createTask(),
      id: 'media-restart',
      status: 'downloading',
      request: createRequest(),
    };
    await store.save([persisted]);

    const harness = createHarness({ taskStore: store });
    const tasks = harness.downloader.list();
    expect(tasks).toHaveLength(1);
    expect(tasks[0].id).toBe('media-restart');
    expect(tasks[0].status).toBe('failed');
    expect(tasks[0].interrupted).toBe(true);
    expect(tasks[0].error).toContain('中断');
    await store.flush();
  });

  it('完成与取消状态及时持久化', async () => {
    const saved: PersistedMediaDownloadTask[][] = [];
    const store: MediaTaskStore = {
      load: () => [],
      save: async (tasks) => {
        saved.push(tasks.map((task) => ({ ...task })));
      },
      flush: async () => undefined,
    };
    const harness = createHarness({ taskStore: store });
    const started = await harness.downloader.start(createRequest());
    expect(
      saved.some((batch) =>
        batch.some(
          (task) => task.id === started.id && task.status === 'downloading',
        ),
      ),
    ).toBe(true);

    harness.spawned[0].emit('close', 0);
    expect(
      saved.some((batch) =>
        batch.some(
          (task) => task.id === started.id && task.status === 'completed',
        ),
      ),
    ).toBe(true);

    const second = await harness.downloader.start(createRequest());
    harness.downloader.cancel(second.id);
    expect(
      saved.some((batch) =>
        batch.some(
          (task) => task.id === second.id && task.status === 'cancelled',
        ),
      ),
    ).toBe(true);
  });

  it('清理已结束任务并保留运行中任务', async () => {
    const harness = createHarness({ limits: { maxActiveTasks: 2 } });
    const finished = await harness.downloader.start(createRequest());
    harness.spawned[0].emit('close', 0);
    const running = await harness.downloader.start(createRequest());

    expect(harness.downloader.clearFinished()).toBe(1);
    const remaining = harness.downloader.list();
    expect(remaining.map((task) => task.id)).toEqual([running.id]);
    expect(harness.downloader.get(finished.id)).toBeUndefined();
    harness.downloader.dispose();
  });
});

describe('媒体下载安全与命名', () => {
  it('拒绝 DRM 媒体', async () => {
    const harness = createHarness();
    await expect(
      harness.downloader.start(
        createRequest({ media: { kind: 'hls', drm: true } }),
      ),
    ).rejects.toThrow('DRM');
  });

  it('拒绝私网地址', async () => {
    const harness = createHarness({
      resolveHost: async () => ['10.0.0.8'],
    });
    await expect(harness.downloader.start(createRequest())).rejects.toThrow(
      '私网',
    );
  });

  it('拒绝探查到的 DRM、直播与超限清单', async () => {
    const drmHarness = createHarness({
      probeManifest: createProbe({ drm: true }),
    });
    await expect(
      drmHarness.downloader.start(createRequest()),
    ).rejects.toThrow('DRM');

    const liveHarness = createHarness({
      probeManifest: createProbe({ live: true }),
    });
    await expect(
      liveHarness.downloader.start(createRequest()),
    ).rejects.toThrow('直播');

    const limitHarness = createHarness({
      probeManifest: createProbe({ segmentCount: 5000 }),
    });
    await expect(
      limitHarness.downloader.start(createRequest()),
    ).rejects.toThrow('分片数量');
  });

  it('探查网络失败时返回网络错误', async () => {
    const harness = createHarness({
      probeManifest: async () => {
        throw new MediaProbeError('media-network', '清单不可达');
      },
    });
    await expect(harness.downloader.start(createRequest())).rejects.toThrow(
      '清单不可达',
    );
  });

  it('输出文件保留扩展名、覆盖保护与预留路径', async () => {
    fs.writeFileSync(path.join(tempDir, 'video.mp4'), 'existing');
    const harness = createHarness({ limits: { maxActiveTasks: 2 } });
    const first = await harness.downloader.start(createRequest());
    const second = await harness.downloader.start(
      createRequest({ filename: '../../evil.m3u8' }),
    );
    expect(first.filename).toBe('video (1).mp4');
    expect(second.filename).toBe('evil.mp4');
    harness.downloader.dispose();
  });
});
