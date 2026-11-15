import { SegmentDispatcherLifecycle } from './mediaSegmentDispatcherLifecycle';

/** 分片调度控制：暂停、恢复与取消 */
export class SegmentDispatcherControls extends SegmentDispatcherLifecycle {
  /**
   * 暂停全部分片
   * @returns 是否执行暂停
   */
  async pauseAll(): Promise<boolean> {
    if (this.state.cancelled || this.state.paused) {
      return false;
    }
    this.state.paused = true;
    await Promise.allSettled(
      this.state
        .getActiveGids()
        .map((gid) => this.options.engine.pause(gid)),
    );
    return true;
  }

  /**
   * 恢复全部分片并继续调度
   * @returns 是否执行恢复
   */
  async resumeAll(): Promise<boolean> {
    if (this.state.cancelled || !this.state.paused) {
      return false;
    }
    this.state.paused = false;
    await Promise.allSettled(
      this.state
        .getActiveGids()
        .map((gid) => this.options.engine.resume(gid)),
    );
    const deferred = this.state.deferred;
    this.state.deferred = [];
    deferred.forEach((job) => this.submit(job));
    this.drain();
    return true;
  }

  /**
   * 取消全部下载
   */
  async cancelAll(): Promise<void> {
    if (this.state.cancelled) {
      return;
    }
    this.state.cancelled = true;
    this.state.paused = false;
    const gids = this.state.getActiveGids();
    this.state.active.clear();
    this.state.seen.clear();
    this.state.deferred = [];
    await Promise.allSettled(
      gids.map((gid) => this.options.engine.remove(gid)),
    );
  }
}
