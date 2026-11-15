import path from 'node:path';
import type { MediaTrackPlan } from '../mediaDownload/types';
import {
  buildSegmentJobs,
  buildSegmentResult,
  computeSegmentProgress,
  type SegmentJob,
  type SegmentSeenBytes,
} from './mediaSegmentJobs';
import type {
  MediaSegmentEngine,
  SegmentEngineSnapshot,
} from './mediaSegmentEngine';

/** 分段下载进度 */
export interface SegmentDownloadProgress {
  /** 总进度（0-1） */
  fraction: number;
  /** 已完成分片数 */
  completedParts: number;
  /** 分片总数 */
  totalParts: number;
  /** 已下载字节 */
  downloadedBytes: number;
  /** 总字节，未知时为 0 */
  totalBytes: number;
}

/** 分段下载结果 */
export interface SegmentDownloadResult {
  /** 初始化分片路径 */
  initPath?: string;
  /** 按顺序排列的分片路径 */
  partPaths: string[];
}

/** 调度器参数 */
export interface SegmentDispatcherOptions {
  /** 下载引擎 */
  engine: MediaSegmentEngine;
  /** 分片输出目录 */
  dir: string;
  /** 并发上限 */
  concurrency: number;
  /** 分片重试次数 */
  retries: number;
  /** 附加请求头 */
  headers: Record<string, string>;
  /** 分片扩展名 */
  extension: string;
  /** 进度回调 */
  onProgress: (progress: SegmentDownloadProgress) => void;
  /** 全部完成回调 */
  onDone: () => void;
  /** 失败回调 */
  onError: (error: Error) => void;
}

/**
 * 分片调度器
 * 负责任务队列、并发控制、进度统计与失败重试
 */
export class SegmentDispatcher {
  /** 参数 */
  #options: SegmentDispatcherOptions;
  /** 全部任务 */
  #jobs: SegmentJob[] = [];
  /** 活动任务 gid 映射 */
  #active = new Map<string, SegmentJob>();
  /** 活动任务字节快照 */
  #seen = new Map<string, SegmentSeenBytes>();
  /** 暂停期间积压的重试任务 */
  #deferred: SegmentJob[] = [];
  /** 已完成任务数 */
  #completedJobs = 0;
  /** 已完成字节 */
  #completedBytes = 0;
  /** 占用并发槽位 */
  #running = 0;
  /** 下一个待提交任务 */
  #nextJob = 0;
  /** 是否已取消 */
  #cancelled = false;
  /** 是否已暂停 */
  #paused = false;
  /** 轮询中标记 */
  #polling = false;

  /**
   * @param options 调度参数
   */
  constructor(options: SegmentDispatcherOptions) {
    this.#options = options;
  }

  /** 分片总数 */
  get total(): number {
    return this.#jobs.length;
  }

  /**
   * 读取活动分片 gid
   * @returns gid 列表
   */
  getActiveGids(): string[] {
    return [...this.#active.keys()];
  }

  /**
   * 构造下载结果
   * @returns 下载结果
   */
  buildResult(): SegmentDownloadResult {
    return buildSegmentResult(this.#jobs);
  }

  /**
   * 启动调度
   * @param track 轨道计划
   */
  start(track: MediaTrackPlan): void {
    this.#jobs = buildSegmentJobs(
      track,
      this.#options.dir,
      this.#options.extension,
      this.#options.retries,
    );
    this.#emitProgress();
    if (this.#jobs.length === 0) {
      this.#options.onDone();
      return;
    }
    this.#drain();
  }

  /**
   * 暂停全部分片
   * @returns 是否执行暂停
   */
  async pauseAll(): Promise<boolean> {
    if (this.#cancelled || this.#paused) {
      return false;
    }
    this.#paused = true;
    await Promise.allSettled(
      this.getActiveGids().map((gid) => this.#options.engine.pause(gid)),
    );
    return true;
  }

  /**
   * 恢复全部分片并继续调度
   * @returns 是否执行恢复
   */
  async resumeAll(): Promise<boolean> {
    if (this.#cancelled || !this.#paused) {
      return false;
    }
    this.#paused = false;
    await Promise.allSettled(
      this.getActiveGids().map((gid) => this.#options.engine.resume(gid)),
    );
    const deferred = this.#deferred;
    this.#deferred = [];
    deferred.forEach((job) => this.#submit(job));
    this.#drain();
    return true;
  }

  /**
   * 取消全部下载
   */
  async cancelAll(): Promise<void> {
    if (this.#cancelled) {
      return;
    }
    this.#cancelled = true;
    this.#paused = false;
    const gids = this.getActiveGids();
    this.#active.clear();
    this.#seen.clear();
    this.#deferred = [];
    await Promise.allSettled(
      gids.map((gid) => this.#options.engine.remove(gid)),
    );
  }

  /**
   * 轮询分片状态
   */
  async poll(): Promise<void> {
    if (this.#polling || this.#cancelled) {
      return;
    }
    this.#polling = true;
    try {
      const snapshots = await Promise.all(
        this.getActiveGids().map(async (gid) => ({
          gid,
          snapshot: await this.#options.engine.tellStatus(gid),
        })),
      );
      for (const { gid, snapshot } of snapshots) {
        if (!snapshot || !this.#active.has(gid)) {
          continue;
        }
        if (snapshot.status === 'complete') {
          void this.#complete(gid, snapshot);
          continue;
        }
        if (snapshot.status === 'error' || snapshot.status === 'removed') {
          void this.#failed(gid);
          continue;
        }
        const job = this.#active.get(gid);
        if (job && snapshot.totalLength > 0) {
          job.knownSize = snapshot.totalLength;
        }
        this.#seen.set(gid, {
          completed: Math.max(0, snapshot.completedLength),
          total: snapshot.totalLength || job?.knownSize || 0,
        });
      }
      this.#emitProgress();
    } finally {
      this.#polling = false;
    }
  }

  /**
   * 提交任务
   * @param job 任务
   */
  #submit(job: SegmentJob): void {
    if (this.#cancelled) {
      return;
    }
    this.#running += 1;
    void this.#options.engine
      .addUri({
        url: job.part.url,
        dir: this.#options.dir,
        out: path.basename(job.outPath),
        headers: {
          ...this.#options.headers,
          ...(job.part.range
            ? {
                range: `bytes=${job.part.range.offset}-${
                  job.part.range.offset + job.part.range.length - 1
                }`,
              }
            : {}),
        },
      })
      .then((gid) => {
        if (this.#cancelled) {
          this.#running -= 1;
          void this.#options.engine.remove(gid);
          return;
        }
        this.#active.set(gid, job);
        this.#seen.set(gid, { completed: 0, total: job.knownSize });
      })
      .catch((error: unknown) => {
        this.#running -= 1;
        if (!this.#cancelled) {
          this.#options.onError(
            error instanceof Error ? error : new Error('分片提交失败'),
          );
        }
      });
  }

  /**
   * 补充提交任务
   */
  #drain(): void {
    while (
      !this.#cancelled &&
      !this.#paused &&
      this.#running < this.#options.concurrency &&
      this.#nextJob < this.#jobs.length
    ) {
      const job = this.#jobs[this.#nextJob];
      this.#nextJob += 1;
      this.#submit(job);
    }
  }

  /**
   * 释放并发槽位
   * @param drain 是否立即补充任务
   */
  #release(drain = true): void {
    this.#running = Math.max(0, this.#running - 1);
    if (drain) {
      this.#drain();
    }
  }

  /**
   * 处理分片完成
   * @param gid 分片 gid
   * @param snapshot 状态快照
   */
  async #complete(
    gid: string,
    snapshot: SegmentEngineSnapshot,
  ): Promise<void> {
    const job = this.#active.get(gid);
    if (!job) {
      return;
    }
    this.#active.delete(gid);
    const seen = this.#seen.get(gid);
    this.#seen.delete(gid);
    const size =
      snapshot.totalLength ||
      seen?.total ||
      job.knownSize ||
      snapshot.completedLength;
    job.knownSize = size;
    this.#completedJobs += 1;
    this.#completedBytes += size;
    await this.#options.engine.remove(gid).catch(() => undefined);
    this.#release();
    if (this.#cancelled) {
      return;
    }
    this.#emitProgress();
    if (this.#completedJobs === this.#jobs.length) {
      this.#options.onDone();
    }
  }

  /**
   * 处理分片失败
   * @param gid 分片 gid
   */
  async #failed(gid: string): Promise<void> {
    const job = this.#active.get(gid);
    if (!job) {
      return;
    }
    this.#active.delete(gid);
    this.#seen.delete(gid);
    await this.#options.engine.remove(gid).catch(() => undefined);
    this.#release(false);
    if (this.#cancelled) {
      return;
    }
    if (job.retriesLeft <= 0) {
      this.#options.onError(new Error('媒体分片下载失败'));
      return;
    }
    job.retriesLeft -= 1;
    if (this.#paused) {
      this.#deferred.push(job);
      return;
    }
    this.#submit(job);
  }

  /**
   * 上报进度
   */
  #emitProgress(): void {
    if (this.#cancelled) {
      return;
    }
    this.#options.onProgress(
      computeSegmentProgress(
        this.#jobs,
        this.#seen,
        this.#completedJobs,
        this.#completedBytes,
      ),
    );
  }
}
