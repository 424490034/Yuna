import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
  SegmentEngineStatus,
} from './mediaSegmentEngine';

/** aria2 任务状态字段快照 */
interface Aria2TaskSnapshot {
  /** 任务状态 */
  status?: string;
  /** 已完成字节 */
  completedLength?: string;
  /** 总字节 */
  totalLength?: string;
}

/** aria2 引擎能力子集 */
export interface Aria2EngineLike {
  /**
   * 添加 URI 任务
   * @param params 添加参数
   * @returns gid 列表
   */
  addUri(params: {
    uris: string[];
    outs?: string[];
    options?: Record<string, unknown>;
  }): Promise<string[]>;
  /**
   * 查询任务详情
   * @param params 查询参数
   * @returns 原始快照
   */
  fetchTaskItem(params: {
    gid: string;
    keys?: string[];
  }): Promise<unknown> | undefined;
  /**
   * 暂停任务
   * @param params gid
   */
  pauseTask(params: { gid: string }): Promise<unknown> | undefined;
  /**
   * 恢复任务
   * @param params gid
   */
  resumeTask(params: { gid: string }): Promise<unknown> | undefined;
  /**
   * 强制移除任务
   * @param params gid
   */
  forceRemoveTask(params: { gid: string }): Promise<unknown> | undefined;
  /**
   * 移除任务结果
   * @param gid gid
   */
  removeTaskResult(gid: string): Promise<unknown> | undefined;
}

/** 状态映射 */
const STATUS_MAP: Record<string, SegmentEngineStatus> = {
  active: 'active',
  waiting: 'waiting',
  paused: 'paused',
  complete: 'complete',
  error: 'error',
  removed: 'removed',
};

/**
 * 解析 aria2 状态快照
 * @param raw 原始快照
 * @returns 状态快照，非法时返回 null
 */
const parseSnapshot = (raw: unknown): SegmentEngineSnapshot | null => {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const snapshot = raw as Aria2TaskSnapshot;
  const status = snapshot.status ? STATUS_MAP[snapshot.status] : undefined;
  if (!status) {
    return null;
  }
  const completedLength = Number(snapshot.completedLength ?? 0);
  const totalLength = Number(snapshot.totalLength ?? 0);
  return {
    status,
    completedLength: Number.isFinite(completedLength) ? completedLength : 0,
    totalLength: Number.isFinite(totalLength) ? totalLength : 0,
  };
};

/** aria2 分片下载引擎 */
export class Aria2SegmentEngine implements MediaSegmentEngine {
  /** 引擎客户端 */
  #engine: Aria2EngineLike;

  /**
   * @param engine aria2 引擎客户端
   */
  constructor(engine: Aria2EngineLike) {
    this.#engine = engine;
  }

  /**
   * 提交分片任务
   * @param params 提交参数
   * @returns gid
   */
  async addUri(params: SegmentAddParams): Promise<string> {
    const headers = Object.entries(params.headers).map(
      ([name, value]) => `${name}: ${value}`,
    );
    const gids = await this.#engine.addUri({
      uris: [params.url],
      outs: [params.out],
      options: {
        dir: params.dir,
        continue: false,
        'max-tries': 3,
        'retry-wait': 2,
        ...(headers.length > 0 ? { header: headers } : {}),
      },
    });
    const gid = gids[0];
    if (!gid) {
      throw new Error('aria2 未返回分片任务标识');
    }
    return gid;
  }

  /**
   * 查询分片状态
   * @param gid 分片 gid
   * @returns 状态快照
   */
  async tellStatus(gid: string): Promise<SegmentEngineSnapshot | null> {
    try {
      const raw = await this.#engine.fetchTaskItem({
        gid,
        keys: ['status', 'completedLength', 'totalLength'],
      });
      return parseSnapshot(raw);
    } catch {
      return null;
    }
  }

  /**
   * 暂停分片
   * @param gid 分片 gid
   */
  async pause(gid: string): Promise<void> {
    await this.#engine.pauseTask({ gid });
  }

  /**
   * 恢复分片
   * @param gid 分片 gid
   */
  async resume(gid: string): Promise<void> {
    await this.#engine.resumeTask({ gid });
  }

  /**
   * 移除分片任务与结果记录
   * @param gid 分片 gid
   */
  async remove(gid: string): Promise<void> {
    try {
      await this.#engine.forceRemoveTask({ gid });
    } catch {
      // 已结束的分片只清理结果记录
    }
    try {
      await this.#engine.removeTaskResult(gid);
    } catch {
      // 结果记录可能已被清理
    }
  }
}
