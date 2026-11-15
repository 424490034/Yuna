import path from 'node:path';
import type { SegmentEngineSnapshot } from './mediaSegmentEngine';
import type { SegmentDispatcherOptions } from './mediaSegmentDispatcherTypes';
import { SegmentDispatchState } from './mediaSegmentDispatchState';
import { computeSegmentProgress, type SegmentJob } from './mediaSegmentJobs';

/**
 * 分片任务生命周期
 * 负责任务提交、完成、失败、并发槽位与进度上报
 */
export class SegmentDispatcherLifecycle {
  /** 调度参数 */
  protected readonly options: SegmentDispatcherOptions;
  /** 调度状态 */
  protected readonly state: SegmentDispatchState;

  /**
   * @param options 调度参数
   */
  constructor(options: SegmentDispatcherOptions) {
    this.options = options;
    this.state = new SegmentDispatchState();
  }

  /**
   * 提交任务
   * @param job 任务
   */
  protected submit(job: SegmentJob): void {
    if (this.state.cancelled) {
      return;
    }
    this.state.running += 1;
    void this.options.engine
      .addUri({
        url: job.part.url,
        dir: this.options.dir,
        out: path.basename(job.outPath),
        headers: {
          ...this.options.headers,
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
        if (this.state.cancelled) {
          this.state.running -= 1;
          void this.options.engine.remove(gid);
          return;
        }
        this.state.active.set(gid, job);
        this.state.seen.set(gid, { completed: 0, total: job.knownSize });
      })
      .catch((error: unknown) => {
        this.state.running -= 1;
        if (!this.state.cancelled) {
          this.options.onError(
            error instanceof Error ? error : new Error('分片提交失败'),
          );
        }
      });
  }

  /**
   * 补充提交任务
   */
  protected drain(): void {
    while (
      !this.state.cancelled &&
      !this.state.paused &&
      this.state.running < this.options.concurrency &&
      this.state.nextJob < this.state.jobs.length
    ) {
      const job = this.state.jobs[this.state.nextJob];
      this.state.nextJob += 1;
      this.submit(job);
    }
  }

  /**
   * 释放并发槽位
   * @param drain 是否立即补充任务
   */
  protected release(drain = true): void {
    this.state.running = Math.max(0, this.state.running - 1);
    if (drain) {
      this.drain();
    }
  }

  /**
   * 处理分片完成
   * @param gid 分片 gid
   * @param snapshot 状态快照
   */
  protected async complete(
    gid: string,
    snapshot: SegmentEngineSnapshot,
  ): Promise<void> {
    const job = this.state.active.get(gid);
    if (!job) {
      return;
    }
    this.state.active.delete(gid);
    const seen = this.state.seen.get(gid);
    this.state.seen.delete(gid);
    const size =
      snapshot.totalLength ||
      seen?.total ||
      job.knownSize ||
      snapshot.completedLength;
    job.knownSize = size;
    this.state.completedJobs += 1;
    this.state.completedBytes += size;
    await this.options.engine.remove(gid).catch(() => undefined);
    this.release();
    if (this.state.cancelled) {
      return;
    }
    this.emitProgress();
    if (this.state.completedJobs === this.state.jobs.length) {
      this.options.onDone();
    }
  }

  /**
   * 处理分片失败
   * @param gid 分片 gid
   */
  protected async failed(gid: string): Promise<void> {
    const job = this.state.active.get(gid);
    if (!job) {
      return;
    }
    this.state.active.delete(gid);
    this.state.seen.delete(gid);
    await this.options.engine.remove(gid).catch(() => undefined);
    this.release(false);
    if (this.state.cancelled) {
      return;
    }
    if (job.retriesLeft <= 0) {
      this.options.onError(new Error('媒体分片下载失败'));
      return;
    }
    job.retriesLeft -= 1;
    if (this.state.paused) {
      this.state.deferred.push(job);
      return;
    }
    this.submit(job);
  }

  /**
   * 上报进度
   */
  protected emitProgress(): void {
    if (this.state.cancelled) {
      return;
    }
    this.options.onProgress(
      computeSegmentProgress(
        this.state.jobs,
        this.state.seen,
        this.state.completedJobs,
        this.state.completedBytes,
      ),
    );
  }
}
