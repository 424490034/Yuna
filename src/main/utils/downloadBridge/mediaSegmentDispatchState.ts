import type { SegmentJob, SegmentSeenBytes } from './mediaSegmentJobs';

/** 分片调度状态 */
export class SegmentDispatchState {
  /** 全部任务 */
  jobs: SegmentJob[] = [];
  /** 活动任务 gid 映射 */
  readonly active = new Map<string, SegmentJob>();
  /** 活动任务字节快照 */
  readonly seen = new Map<string, SegmentSeenBytes>();
  /** 暂停期间积压的重试任务 */
  deferred: SegmentJob[] = [];
  /** 已完成任务数 */
  completedJobs = 0;
  /** 已完成字节 */
  completedBytes = 0;
  /** 占用并发槽位 */
  running = 0;
  /** 下一个待提交任务 */
  nextJob = 0;
  /** 是否已取消 */
  cancelled = false;
  /** 是否已暂停 */
  paused = false;
  /** 轮询中标记 */
  polling = false;

  /**
   * 读取活动分片 gid
   * @returns gid 列表
   */
  getActiveGids(): string[] {
    return [...this.active.keys()];
  }
}
