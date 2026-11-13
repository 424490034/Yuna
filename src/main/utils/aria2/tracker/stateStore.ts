import { promises as fs } from 'node:fs';
import { dirname } from 'node:path';
import { createDefaultTrackerState, TRACKER_STATE_VERSION } from './constants';
import type { TrackerState } from './types';
import { aria2Logger } from '../../logger';

/**
 * Tracker 状态存储
 * 使用独立 JSON 文件持久化来源快照、候选、健康与同步历史
 */
export class TrackerStateStore {
  /** 串行写队列 */
  private writes: Promise<void> = Promise.resolve();
  /** 是否已提示过损坏备份 */
  private corrupted = false;

  constructor(private readonly filePath: string) {}

  /**
   * 读取状态
   * @returns 持久化状态
   */
  async load(): Promise<TrackerState> {
    try {
      const raw = await fs.readFile(this.filePath, 'utf-8');
      const parsed = JSON.parse(raw) as Partial<TrackerState>;
      return this.normalize(parsed);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && !this.corrupted) {
        this.corrupted = true;
        try {
          await fs.copyFile(this.filePath, `${this.filePath}.invalid.bak`);
        } catch {
          // 备份失败不阻断启动
        }
        aria2Logger.warn('[Yuna-Aria2] tracker state corrupted, reset to default');
      }
      return createDefaultTrackerState();
    }
  }

  /**
   * 保存状态
   * @param state 状态
   * @returns 写入完成
   */
  save(state: TrackerState): Promise<void> {
    const snapshot = JSON.stringify(
      { ...state, version: TRACKER_STATE_VERSION },
      null,
      2,
    );
    const write = this.writes
      .catch(() => undefined)
      .then(async () => {
        await fs.mkdir(dirname(this.filePath), { recursive: true });
        const tempPath = `${this.filePath}.tmp`;
        await fs.writeFile(tempPath, snapshot, 'utf-8');
        await fs.rename(tempPath, this.filePath);
      });
    this.writes = write;
    return write;
  }

  /**
   * 等待写入队列完成
   * @returns 队列完成
   */
  flush(): Promise<void> {
    return this.writes;
  }

  /**
   * 规范化读取到的状态
   * @param parsed 原始状态
   * @returns 完整状态
   */
  private normalize(parsed: Partial<TrackerState>): TrackerState {
    const base = createDefaultTrackerState();
    return {
      ...base,
      ...parsed,
      version: TRACKER_STATE_VERSION,
      effective: Array.isArray(parsed.effective) ? parsed.effective : [],
      blacklist: Array.isArray(parsed.blacklist) ? parsed.blacklist : [],
      manualBlacklist: Array.isArray(parsed.manualBlacklist)
        ? parsed.manualBlacklist
        : [],
      healthMap:
        parsed.healthMap && typeof parsed.healthMap === 'object'
          ? parsed.healthMap
          : {},
      sourceMap:
        parsed.sourceMap && typeof parsed.sourceMap === 'object'
          ? parsed.sourceMap
          : {},
      snapshots:
        parsed.snapshots && typeof parsed.snapshots === 'object'
          ? parsed.snapshots
          : {},
      candidates: Array.isArray(parsed.candidates) ? parsed.candidates : [],
      firstSeen:
        parsed.firstSeen && typeof parsed.firstSeen === 'object'
          ? parsed.firstSeen
          : {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
      revision:
        typeof parsed.revision === 'number' && parsed.revision >= 0
          ? parsed.revision
          : 0,
      pendingEngineApply: Boolean(parsed.pendingEngineApply),
    };
  }
}
