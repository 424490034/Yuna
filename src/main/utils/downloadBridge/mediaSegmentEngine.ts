/** 分片下载引擎状态 */
export type SegmentEngineStatus =
  | 'active'
  | 'waiting'
  | 'paused'
  | 'complete'
  | 'error'
  | 'removed';

/** 分片状态快照 */
export interface SegmentEngineSnapshot {
  /** 引擎状态 */
  status: SegmentEngineStatus;
  /** 已完成字节 */
  completedLength: number;
  /** 总字节 */
  totalLength: number;
}

/** 添加分片任务参数 */
export interface SegmentAddParams {
  /** 分片地址 */
  url: string;
  /** 输出目录 */
  dir: string;
  /** 输出文件名 */
  out: string;
  /** 附加请求头 */
  headers: Record<string, string>;
}

/** 分片下载引擎（由 aria2 适配层实现） */
export interface MediaSegmentEngine {
  /**
   * 提交单个分片
   * @param params 提交参数
   * @returns 任务 gid
   */
  addUri(params: SegmentAddParams): Promise<string>;
  /**
   * 查询分片状态
   * @param gid 任务 gid
   * @returns 状态快照，查询失败时返回 null
   */
  tellStatus(gid: string): Promise<SegmentEngineSnapshot | null>;
  /**
   * 暂停分片
   * @param gid 任务 gid
   */
  pause(gid: string): Promise<void>;
  /**
   * 恢复分片
   * @param gid 任务 gid
   */
  resume(gid: string): Promise<void>;
  /**
   * 移除分片任务与结果记录
   * @param gid 任务 gid
   */
  remove(gid: string): Promise<void>;
}

/** 分片轮询调度器；返回停止函数 */
export type SegmentPollScheduler = (
  callback: () => void | Promise<void>,
) => () => void;

/**
 * 创建默认轮询调度器
 * @param intervalMs 轮询间隔
 * @returns 调度器
 */
export const createSegmentPollScheduler = (
  intervalMs: number,
): SegmentPollScheduler => (callback) => {
  const handle = setInterval(() => {
    void callback();
  }, intervalMs);
  return () => clearInterval(handle);
};
