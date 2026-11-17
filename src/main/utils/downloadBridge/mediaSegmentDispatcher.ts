import type { MediaTrackPlan } from '../mediaDownload/types';
import { SegmentDispatcherControls } from './mediaSegmentDispatcherControls';
import type { SegmentDownloadResult } from './mediaSegmentDispatcherTypes';
import { buildSegmentJobs, buildSegmentResult } from './mediaSegmentJobs';

export type {
  SegmentDownloadProgress,
  SegmentDownloadResult,
  SegmentDispatcherOptions,
} from './mediaSegmentDispatcherTypes';

/**
 * 分片调度器
 * 负责任务队列、并发控制、进度统计与失败重试
 */
export class SegmentDispatcher extends SegmentDispatcherControls {
  /** 分片总数 */
  get total(): number {
    return this.state.jobs.length;
  }

  /**
   * 读取活动分片 gid
   * @returns gid 列表
   */
  getActiveGids(): string[] {
    return this.state.getActiveGids();
  }

  /**
   * 构造下载结果
   * @returns 下载结果
   */
  buildResult(): SegmentDownloadResult {
    return buildSegmentResult(this.state.jobs);
  }

  /**
   * 启动调度
   * @param track 轨道计划
   */
  start(track: MediaTrackPlan): void {
    this.state.jobs = buildSegmentJobs(
      track,
      this.options.dir,
      this.options.extension,
      this.options.retries,
    );
    this.emitProgress();
    if (this.state.jobs.length === 0) {
      this.options.onDone();
      return;
    }
    this.drain();
  }

  /**
   * 轮询分片状态
   */
  async poll(): Promise<void> {
    if (this.state.polling || this.state.cancelled) {
      return;
    }
    this.state.polling = true;
    try {
      const snapshots = await Promise.all(
        this.getActiveGids().map(async (gid) => ({
          gid,
          snapshot: await this.options.engine.tellStatus(gid),
        })),
      );
      for (const { gid, snapshot } of snapshots) {
        if (!snapshot || !this.state.active.has(gid)) {
          continue;
        }
        if (snapshot.status === 'complete') {
          void this.complete(gid, snapshot);
          continue;
        }
        if (snapshot.status === 'error' || snapshot.status === 'removed') {
          void this.failed(gid);
          continue;
        }
        const job = this.state.active.get(gid);
        if (job && snapshot.totalLength > 0) {
          job.knownSize = snapshot.totalLength;
        }
        this.state.seen.set(gid, {
          completed: Math.max(0, snapshot.completedLength),
          total: snapshot.totalLength || job?.knownSize || 0,
        });
      }
      this.emitProgress();
    } finally {
      this.state.polling = false;
    }
  }
}
