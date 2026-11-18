// info 语音讨论 VAD 滑窗打断裁决：连续 hot 帧跨确认窗判定，参数集中常量管理
// info 判定规则：level ≥ 开门阈值记 hot；hot 帧在确认窗内累计 ≥ 最小帧数且无超冷隙间隔 → 触发一次

/** VAD 开门阈值（能量水平达到即记 hot 帧） */
export const VAD_OPEN_LEVEL = 0.06;

/** 打断确认窗（毫秒）：hot 帧时间跨度需达到该值 */
export const VAD_CONFIRM_MS = 250;

/** 触发打断的最小 hot 帧数 */
export const VAD_MIN_FRAMES = 3;

/** 冷隙阈值（毫秒）：相邻帧间隔超过该值视为说话中断，滑窗重开 */
export const VAD_GAP_MS = 180;

/** 打断让位冷却（毫秒）：触发后该时段内 VAD 上行无效（放过 backchannel） */
export const YIELD_MS = 1500;

/** 滑窗记录的单帧 */
interface VadFrameRecord {
  /** 帧时间戳 */
  ts: number;
  /** 是否 hot 帧 */
  hot: boolean;
}

/**
 * VAD 滑窗裁决器：逐帧喂入能量，满足连续 hot 条件时返回 true（每次触发后自动重开）
 */
export class VadSlideWindow {
  /** 当前窗口起始 hot 帧时间戳（null 表示无活动窗口） */
  private windowStartTs: number | null = null;

  /** 当前窗口 hot 帧累计 */
  private hotCount = 0;

  /** 最近一帧 hot 的时间戳（冷隙判定基准） */
  private lastHotTs = 0;

  /** 最近帧记录（诊断用，保留滑窗内上下文） */
  private recent: VadFrameRecord[] = [];

  /** 喂入一帧能量；返回是否满足打断条件 */
  feed(level: number, ts: number): boolean {
    const isHot = level >= VAD_OPEN_LEVEL;
    this.recent.push({ ts, hot: isHot });
    if (this.recent.length > 16) {
      this.recent.shift();
    }
    // info 冷帧：活动窗口内距上一 hot 超过冷隙阈值则重开窗口
    if (!isHot) {
      if (this.windowStartTs !== null && ts - this.lastHotTs > VAD_GAP_MS) {
        this.resetWindow(ts);
      }
      return false;
    }
    // info 首个 hot 帧或与上一 hot 间隔超冷隙：重开窗口
    if (this.windowStartTs === null || ts - this.lastHotTs > VAD_GAP_MS) {
      this.windowStartTs = ts;
      this.hotCount = 1;
      this.lastHotTs = ts;
      return false;
    }
    this.hotCount += 1;
    this.lastHotTs = ts;
    // info 确认：hot 帧数达标且窗口跨度达确认窗 → 触发并重开
    if (this.hotCount >= VAD_MIN_FRAMES && ts - this.windowStartTs >= VAD_CONFIRM_MS) {
      this.resetWindow(ts);
      return true;
    }
    return false;
  }

  /** 重置滑窗（打断触发/新段到达/静音切换时调用） */
  reset(): void {
    this.recent = [];
    this.resetWindow(0);
  }

  /** 重开活动窗口（保留诊断帧记录） */
  private resetWindow(ts: number): void {
    this.windowStartTs = null;
    this.hotCount = 0;
    this.lastHotTs = ts;
  }
}
