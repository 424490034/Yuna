import type {
  MediaSegmentEngine,
  SegmentAddParams,
  SegmentEngineSnapshot,
} from '../mediaSegmentEngine';
import { HybridSegmentEngine } from '../hybridSegmentEngine';

/** 记录调用的假引擎 */
class RecordingEngine implements MediaSegmentEngine {
  /** 提交记录 */
  readonly added: SegmentAddParams[] = [];
  /** 暂停的 gid */
  readonly paused: string[] = [];
  /** 恢复的 gid */
  readonly resumed: string[] = [];
  /** 移除的 gid */
  readonly removed: string[] = [];
  /** gid 前缀 */
  readonly #prefix: string;

  /**
   * @param prefix gid 前缀
   */
  constructor(prefix: string) {
    this.#prefix = prefix;
  }

  /**
   * 记录提交
   * @param params 提交参数
   * @returns 任务标识
   */
  addUri(params: SegmentAddParams): Promise<string> {
    this.added.push(params);
    return Promise.resolve(`${this.#prefix}-${this.added.length}`);
  }

  /**
   * 返回固定快照
   * @returns 状态快照
   */
  tellStatus(): Promise<SegmentEngineSnapshot | null> {
    return Promise.resolve({
      status: 'complete',
      completedLength: 1,
      totalLength: 1,
    });
  }

  /**
   * 记录暂停
   * @param gid 任务标识
   */
  pause(gid: string): Promise<void> {
    this.paused.push(gid);
    return Promise.resolve();
  }

  /**
   * 记录恢复
   * @param gid 任务标识
   */
  resume(gid: string): Promise<void> {
    this.resumed.push(gid);
    return Promise.resolve();
  }

  /**
   * 记录移除
   * @param gid 任务标识
   */
  remove(gid: string): Promise<void> {
    this.removed.push(gid);
    return Promise.resolve();
  }
}

describe('HybridSegmentEngine', () => {
  it('按 Range 头选择 HTTP 引擎，其余走 aria2', async () => {
    const aria2 = new RecordingEngine('aria2');
    const http = new RecordingEngine('http');
    const engine = new HybridSegmentEngine(aria2, http);
    const base = { url: 'https://example.com/a', dir: '/tmp', out: 'a.bin' };

    const plainGid = await engine.addUri({ ...base, headers: {} });
    const rangeGid = await engine.addUri({
      ...base,
      headers: { Range: 'bytes=0-9' },
    });

    expect(plainGid).toBe('aria2-1');
    expect(rangeGid).toBe('http-1');
    expect(aria2.added).toHaveLength(1);
    expect(http.added).toHaveLength(1);
  });

  it('按 gid 将操作路由到所属引擎', async () => {
    const aria2 = new RecordingEngine('aria2');
    const http = new RecordingEngine('http');
    const engine = new HybridSegmentEngine(aria2, http);
    const base = { url: 'https://example.com/a', dir: '/tmp', out: 'a.bin' };
    const plainGid = await engine.addUri({ ...base, headers: {} });
    const rangeGid = await engine.addUri({
      ...base,
      headers: { range: 'bytes=0-9' },
    });

    await engine.pause(plainGid);
    await engine.pause(rangeGid);
    await engine.resume(rangeGid);
    await engine.remove(rangeGid);

    expect(aria2.paused).toEqual([plainGid]);
    expect(http.paused).toEqual([rangeGid]);
    expect(http.resumed).toEqual([rangeGid]);
    expect(http.removed).toEqual([rangeGid]);
  });
});
