import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
} from './mediaSegmentEngine';

/**
 * 判断提交参数是否包含字节范围
 * @param params 提交参数
 * @returns 是否包含 Range
 */
const hasRangeHeader = (params: SegmentAddParams): boolean =>
  Object.keys(params.headers).some(
    (name) =>
      name.toLowerCase() === 'range' &&
      params.headers[name].trim().length > 0,
  );

/**
 * 混合分片引擎
 * 字节范围分片走 HTTP Range，普通分片继续走 aria2
 */
export class HybridSegmentEngine implements MediaSegmentEngine {
  /** aria2 引擎 */
  readonly #aria2: MediaSegmentEngine;
  /** HTTP Range 引擎 */
  readonly #http: MediaSegmentEngine;
  /** gid 到实际引擎的映射 */
  readonly #backends = new Map<string, MediaSegmentEngine>();

  /**
   * @param aria2 普通分片引擎
   * @param http 字节范围分片引擎
   */
  constructor(aria2: MediaSegmentEngine, http: MediaSegmentEngine) {
    this.#aria2 = aria2;
    this.#http = http;
  }

  /**
   * 提交分片任务
   * @param params 提交参数
   * @returns 任务标识
   */
  async addUri(params: SegmentAddParams): Promise<string> {
    const backend = hasRangeHeader(params) ? this.#http : this.#aria2;
    const gid = await backend.addUri(params);
    this.#backends.set(gid, backend);
    return gid;
  }

  /**
   * 查询分片状态
   * @param gid 任务标识
   * @returns 状态快照
   */
  tellStatus(gid: string): Promise<SegmentEngineSnapshot | null> {
    return this.#resolve(gid).tellStatus(gid);
  }

  /**
   * 暂停分片
   * @param gid 任务标识
   */
  pause(gid: string): Promise<void> {
    return this.#resolve(gid).pause(gid);
  }

  /**
   * 恢复分片
   * @param gid 任务标识
   */
  resume(gid: string): Promise<void> {
    return this.#resolve(gid).resume(gid);
  }

  /**
   * 移除分片任务
   * @param gid 任务标识
   */
  async remove(gid: string): Promise<void> {
    const backend = this.#resolve(gid);
    this.#backends.delete(gid);
    await backend.remove(gid);
  }

  /**
   * 解析 gid 所属引擎
   * @param gid 任务标识
   * @returns 分片引擎
   */
  #resolve(gid: string): MediaSegmentEngine {
    return this.#backends.get(gid) ?? this.#aria2;
  }
}
