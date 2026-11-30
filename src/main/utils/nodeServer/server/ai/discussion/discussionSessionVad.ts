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

/** 打断确认窗（毫秒）：滑窗预判后需累计 ≥该值的 hot 时长才真正打断（抗短促噪声） */
export const VAD_CONFIRM_HOLD_MS = 400;

/** 确认窗冷隙容忍（毫秒）：允许说话换气间隙；超过视为能量事件结束，撤销预判 */
export const VAD_CONFIRM_GAP_MS = 300;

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

/**
 * 打断确认门（两段式打断第二段）：滑窗预判达标后调用 arm() 进入确认态，
 * 需在确认窗内累计 ≥VAD_CONFIRM_HOLD_MS 的 hot 时长（允许 ≤VAD_CONFIRM_GAP_MS 换气冷隙）
 * 才放行真正打断；短促噪声（能量爆发不足确认时长）进度自动撤销且无任何副作用。
 */
export class VadConfirmGate {
  /** 是否处于确认态（滑窗预判已达标） */
  private armed = false;

  /** 确认窗内 hot 帧累计时长（毫秒） */
  private hotMs = 0;

  /** 最近一帧时间戳（冷隙判定基准；-1 表示无帧） */
  private lastTs = -1;

  /** 最近一帧是否 hot */
  private lastHot = false;

  /** 进入确认态（滑窗预判达标时调用） */
  arm(): void {
    this.armed = true;
  }

  /**
   * 喂入一帧；返回是否放行真正打断（每次确认后自动脱离确认态）
   * 非确认态喂帧返回 false（复位后需滑窗重新预判再 arm）
   */
  feed(hot: boolean, ts: number): boolean {
    // info 非确认态：不记账不判定（触发复位后由滑窗重新预判再 arm）
    if (!this.armed) {
      return false;
    }
    // info 冷隙判定：距上一帧的间隔超过容忍值即撤销进度（真实换气 ≤300ms；能量事件结束重新确认）
    if (this.lastTs >= 0 && ts - this.lastTs > VAD_CONFIRM_GAP_MS) {
      this.hotMs = 0;
      this.lastTs = ts;
      this.lastHot = hot;
      return false;
    }
    // info hot 时长按帧间隔累计（仅上一帧为 hot 时贡献时长）
    if (this.lastTs >= 0 && this.lastHot) {
      this.hotMs += ts - this.lastTs;
    }
    this.lastTs = ts;
    this.lastHot = hot;
    // info 达标即放行并自动脱离确认态（下一次预判重新 arm）
    if (this.hotMs >= VAD_CONFIRM_HOLD_MS) {
      this.armed = false;
      this.hotMs = 0;
      return true;
    }
    return false;
  }

  /** 是否处于确认态（诊断/联动用） */
  isArmed(): boolean {
    return this.armed;
  }

  /** 重置确认态（会话关闭/滑窗重置联动） */
  reset(): void {
    this.armed = false;
    this.hotMs = 0;
    this.lastTs = -1;
    this.lastHot = false;
  }
}
