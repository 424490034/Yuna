import fs from 'node:fs/promises';
import { createMediaService } from '../../core/media';
import type {
  MediaDownloadPlan,
  MediaFfmpegRunner,
  MediaLimits,
  MediaProbeSummary,
  MediaSegmentEngine,
  MediaSegmentRequest,
  MediaServiceDeps,
  MediaTaskStore,
} from '../../core/media';

/** 分片下载闸门 */
export class Gate {
  /** 是否阻塞 */
  private blocked = true;

  /** 等待中的解除函数 */
  private resolvers = new Set<() => void>();

  /** 放行全部等待 */
  open(): void {
    this.blocked = false;
    for (const resolve of this.resolvers) {
      resolve();
    }
    this.resolvers.clear();
  }

  /**
   * 等待放行或取消
   * @param signal 取消信号
   */
  wait(signal: AbortSignal): Promise<void> {
    if (!this.blocked) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve, reject) => {
      /** 等待项 */
      const waiter = { run: (): void => resolve() };
      /** 取消回调 */
      const onAbort = (): void => {
        this.resolvers.delete(waiter.run);
        reject(new Error('aborted'));
      };
      waiter.run = (): void => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      };
      if (signal.aborted) {
        reject(new Error('aborted'));
        return;
      }
      signal.addEventListener('abort', onAbort, { once: true });
      this.resolvers.add(waiter.run);
    });
  }
}

/** 测试用分段引擎 */
export class FakeEngine implements MediaSegmentEngine {
  /** 调用次数 */
  readonly calls = new Map<string, number>();

  /** 失败地址后缀 */
  failUrl: string | undefined;

  /** 失败次数 */
  failures = 0;

  /** 下载闸门 */
  gate: Gate | undefined;

  /**
   * 下载分片
   * @param request 分片请求
   * @returns 分片字节
   */
  async download(request: MediaSegmentRequest): Promise<Buffer> {
    const count = (this.calls.get(request.url) ?? 0) + 1;
    this.calls.set(request.url, count);
    if (this.gate) {
      await this.gate.wait(request.signal);
    }
    if (
      this.failUrl &&
      request.url.endsWith(this.failUrl) &&
      count <= this.failures
    ) {
      throw new Error('模拟分片失败');
    }
    return Buffer.from(`segment:${request.url}`);
  }
}

/** 测试计划 */
export const createPlan = (): MediaDownloadPlan => ({
  kind: 'hls',
  title: 'movie',
  durationMs: 4000,
  tracks: [
    {
      role: 'combined',
      container: 'mpegts',
      segments: [
        {
          url: 'https://cdn.example.com/s1.ts',
          sequence: 0,
          durationMs: 2000,
        },
        {
          url: 'https://cdn.example.com/s2.ts',
          sequence: 1,
          durationMs: 2000,
        },
      ],
    },
  ],
});

/**
 * 创建探测摘要
 * @param url 最终地址
 * @param drm 是否 DRM
 * @returns 摘要
 */
export const createSummary = (
  url: string,
  drm = false,
): MediaProbeSummary => ({
  kind: 'hls',
  playlistType: 'media',
  segmentCount: 2,
  durationMs: 4000,
  encrypted: false,
  drm,
  live: false,
  variantCount: 0,
  finalUrl: url,
});

/**
 * 创建测试假 FFmpeg 执行器
 * @returns 执行器
 */
export const createFakeRunner = (): MediaFfmpegRunner => ({
  run: jest.fn(async (args: string[]) => {
    await fs.writeFile(args[args.length - 1], 'merged');
    return { code: 0, stderr: '' };
  }),
});

/** 测试夹具选项 */
export interface HarnessOptions {
  /** 分段引擎 */
  engine?: MediaSegmentEngine;
  /** FFmpeg 执行器 */
  runner?: MediaFfmpegRunner;
  /** 任务存储 */
  store?: MediaTaskStore;
  /** FFmpeg 路径 */
  ffmpegPath?: string | null;
  /** 探测函数 */
  probeManifest?: MediaServiceDeps['probeManifest'];
  /** 计划解析函数 */
  resolvePlan?: MediaServiceDeps['resolvePlan'];
  /** 限制 */
  limits?: Partial<MediaLimits>;
  /** 手动合并执行器 */
  mergeRunner?: MediaServiceDeps['mergeRunner'];
  /** 是否自动恢复中断任务 */
  recoverInterrupted?: boolean;
}

/**
 * 创建媒体服务夹具
 * @param root 临时目录
 * @param options 覆盖选项
 * @returns 夹具
 */
export const createMediaHarness = (
  root: string,
  options: HarnessOptions = {},
) => {
  const engine = options.engine ?? new FakeEngine();
  const runner = options.runner ?? createFakeRunner();
  const service = createMediaService({
    directoryPolicy: { defaultDir: root, allowedDirs: [root] },
    ffmpegPath:
      options.ffmpegPath === undefined ? 'ffmpeg-fake' : options.ffmpegPath,
    ffmpegRunner: runner,
    segmentEngine: engine,
    probeManifest:
      options.probeManifest ?? (async (url: string) => createSummary(url)),
    resolvePlan: options.resolvePlan ?? (async () => createPlan()),
    resolveHost: async () => ['93.184.216.34'],
    limits: { segmentRetries: 3, ...options.limits },
    ...(options.store ? { taskStore: options.store } : {}),
    ...(options.mergeRunner ? { mergeRunner: options.mergeRunner } : {}),
    ...(options.recoverInterrupted === undefined
      ? {}
      : { recoverInterrupted: options.recoverInterrupted }),
    now: () => 1000,
  });
  return { service, engine, runner };
};
