import type {
  AppliedProxySnapshot,
  DownloadProxyApplyResult,
} from './types';

/**
 * 由下载代理结果构建快照
 * @param result 应用结果
 * @param updateAppProxy 应用更新代理
 * @param updateTrackersProxy Tracker 更新代理
 * @returns 快照
 */
export const buildAppliedSnapshot = (
  result: DownloadProxyApplyResult,
  updateAppProxy: string | null,
  updateTrackersProxy: string | null,
): AppliedProxySnapshot | null => {
  if (result.downloadProxy === 'unavailable') {
    return null;
  }
  if (result.downloadProxy === 'unchanged') {
    return null;
  }
  return {
    downloadProxy: result.appliedProxy?.allProxy ?? '',
    downloadNoProxy: result.appliedProxy?.noProxy ?? '',
    updateAppProxy,
    updateTrackersProxy,
    appliedAt: Date.now(),
    generation: 0,
  };
};

/**
 * 已应用代理策略
 * 记录引擎实际代理路由，失败时关闭可选请求
 */
export class AppliedProxyPolicy {
  /** 当前快照 */
  private current: AppliedProxySnapshot | null = null;
  /** 代次 */
  private generation = 0;

  /**
   * 读取快照
   * @returns 快照
   */
  snapshot(): AppliedProxySnapshot | null {
    return this.current ? { ...this.current } : null;
  }

  /**
   * 判断代理路由是否已知
   * @returns 是否已知
   */
  isAvailable(): boolean {
    return this.current !== null;
  }

  /**
   * 提交新快照
   * @param snapshot 快照
   */
  commit(snapshot: AppliedProxySnapshot | null): void {
    this.generation += 1;
    this.current = snapshot
      ? { ...snapshot, generation: this.generation }
      : null;
  }

  /**
   * 标记为未知
   */
  markUnavailable(): void {
    this.generation += 1;
    this.current = null;
  }

  /**
   * 在事务中应用代理变更
   * @param operation 应用操作
   * @returns 应用结果
   */
  async applyTransition<T extends DownloadProxyApplyResult>(
    operation: () => Promise<T>,
  ): Promise<T> {
    const previous = this.current;
    this.markUnavailable();
    try {
      const result = await operation();
      if (result.downloadProxy === 'applied') {
        this.generation += 1;
        this.current = {
          downloadProxy: result.appliedProxy?.allProxy ?? '',
          downloadNoProxy: result.appliedProxy?.noProxy ?? '',
          updateAppProxy: previous?.updateAppProxy ?? null,
          updateTrackersProxy: previous?.updateTrackersProxy ?? null,
          appliedAt: Date.now(),
          generation: this.generation,
        };
      } else if (result.downloadProxy === 'unchanged') {
        this.current = previous;
      } else {
        this.current = null;
      }
      return result;
    } catch (error) {
      this.current = null;
      throw error;
    }
  }
}
