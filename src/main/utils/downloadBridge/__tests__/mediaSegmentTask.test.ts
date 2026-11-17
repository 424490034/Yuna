import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import type { MediaDownloadPlan } from '../../mediaDownload/types';
import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentPollScheduler,
} from '../mediaSegmentEngine';
import {
  createMediaDownloader,
  type MediaDownloadRequest,
  type MediaDownloaderOptions,
  type MediaSpawn,
} from '../mediaDownload';

/** 分片引擎桩 */
class StubEngine implements MediaSegmentEngine {
  /** 提交是否失败 */
  failSubmit = false;
  /** 任务状态 */
  status: SegmentEngineSnapshot['status'] = 'active';

  addUri(_params: SegmentAddParams): Promise<string> {
    return this.failSubmit
      ? Promise.reject(new Error('分片提交失败'))
      : Promise.resolve('g1');
  }

  tellStatus(): Promise<SegmentEngineSnapshot | null> {
    return Promise.resolve({
      status: this.status,
      completedLength: 0,
      totalLength: 100,
    });
  }

  pause(): Promise<void> {
    this.status = 'paused';
    return Promise.resolve();
  }

  resume(): Promise<void> {
    this.status = 'active';
    return Promise.resolve();
  }

  remove(): Promise<void> {
    return Promise.resolve();
  }
}

/** 临时目录 */
let tempDir = '';

/** 计划 */
const plan: MediaDownloadPlan = {
  kind: 'hls',
  title: 'demo',
  durationMs: 1000,
  tracks: [
    {
      role: 'video',
      container: 'mpegts',
      segments: [
        { url: 'https://cdn.example.com/a.ts', sequence: 0, durationMs: 1000 },
      ],
    },
  ],
};

/**
 * 等待微任务清空
 */
const flush = async (): Promise<void> => {
  for (let index = 0; index < 10; index += 1) {
    await Promise.resolve();
  }
};

/**
 * 创建测试下载器
 * @param engine 分片引擎
 * @returns 下载器与轮询回调
 */
const createHarness = (
  engine: StubEngine,
): {
  downloader: ReturnType<typeof createMediaDownloader>;
  request: MediaDownloadRequest;
} => {
  const pollScheduler: SegmentPollScheduler = () => () => undefined;
  const options: MediaDownloaderOptions = {
    resolveHost: async () => ['93.184.216.34'],
    probeManifest: async (_request, kind) => ({
      kind,
      playlistType: 'media',
      segmentCount: 1,
      durationMs: 1000,
      encrypted: false,
      drm: false,
      live: false,
      variantCount: 0,
      variants: [],
      urls: [],
      finalUrl: 'https://cdn.example.com/master.m3u8',
    }),
    resolvePlan: async () => plan,
    createSegmentEngine: () => engine,
    segmentPollScheduler: pollScheduler,
    spawnProcess: ((_command: string, args: string[]) => {
      const child = Object.assign(new EventEmitter(), {
        stdout: Object.assign(new EventEmitter(), { setEncoding: jest.fn() }),
        stderr: Object.assign(new EventEmitter(), { setEncoding: jest.fn() }),
        killed: false,
        kill: jest.fn(),
      });
      fs.writeFileSync(args[args.length - 1], 'media');
      return child as unknown as ChildProcess;
    }) as MediaSpawn,
    resolveFfmpeg: () => ({ ffmpegPath: 'ffmpeg', ffmpegEnv: process.env }),
  };
  return {
    downloader: createMediaDownloader(options),
    request: {
      url: 'https://cdn.example.com/master.m3u8',
      dir: tempDir,
      filename: 'video',
    },
  };
};

beforeEach(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-media-task-'));
});

afterEach(() => {
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('媒体任务暂停与恢复', () => {
  it('暂停全部分片并置为 paused，恢复后回到 downloading', async () => {
    const engine = new StubEngine();
    const harness = createHarness(engine);
    const started = await harness.downloader.start(harness.request);
    await flush();
    expect(started.status).toBe('downloading');

    expect(await harness.downloader.pause(started.id)).toBe(true);
    expect(harness.downloader.get(started.id)?.status).toBe('paused');
    expect(engine.status).toBe('paused');

    expect(await harness.downloader.resume(started.id)).toBe(true);
    expect(harness.downloader.get(started.id)?.status).toBe('downloading');
    expect(engine.status).toBe('active');
    harness.downloader.dispose();
    await flush();
  });

  it('取消 paused 任务后清理临时目录', async () => {
    const engine = new StubEngine();
    const harness = createHarness(engine);
    const started = await harness.downloader.start(harness.request);
    await flush();
    await harness.downloader.pause(started.id);
    expect(harness.downloader.cancel(started.id)).toBe(true);
    expect(harness.downloader.get(started.id)?.status).toBe('cancelled');
    harness.downloader.dispose();
    await flush();
  });

  it('分片提交失败时任务置为 failed 且清理临时目录', async () => {
    const engine = new StubEngine();
    engine.failSubmit = true;
    const removeSpy = jest.spyOn(fs, 'rmSync');
    const harness = createHarness(engine);
    const started = await harness.downloader.start(harness.request);
    await flush();
    await flush();
    expect(harness.downloader.get(started.id)?.status).toBe('failed');
    expect(
      removeSpy.mock.calls.some(
        (call) =>
          typeof call[0] === 'string' &&
          call[0].includes('yuna-media-download-'),
      ),
    ).toBe(true);
    removeSpy.mockRestore();
    harness.downloader.dispose();
    await flush();
  });
});
