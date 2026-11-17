/**
 * STT 预览节流核心
 *
 * 口径：
 * - 预览按固定节奏产出，不随每个音频分片即时解码，避免拖慢录音主链；
 * - 连续两次预览解码耗时达到节奏阈值即关闭预览，慢设备只保留最终转写；
 * - 恢复节奏后重新计数，关闭状态需显式重置才会重新开启。
 */

/** 预览节流配置 */
export interface SttPreviewThrottleOptions {
  /** 预览节奏（毫秒），缺省 700 */
  partialIntervalMs?: number;
  /** 连续慢解码次数上限，达到即关闭预览，缺省 2 */
  slowStreakLimit?: number;
}

/** 预览节流控制器 */
export interface SttPreviewThrottle {
  /** 当前是否仍允许预览 */
  readonly enabled: boolean;
  /** 预览节奏（毫秒） */
  readonly intervalMs: number;
  /** 记录一次预览解码耗时（毫秒） */
  noteDecode(durationMs: number): void;
  /** 重新开启预览 */
  reset(): void;
}

/** 默认预览节奏 */
const DEFAULT_PARTIAL_INTERVAL_MS = 700;

/** 默认连续慢解码上限 */
const DEFAULT_SLOW_STREAK_LIMIT = 2;

/**
 * 创建预览节流控制器
 *
 * @param options 节流配置
 * @returns 预览节流控制器
 */
export function createSttPreviewThrottle(
  options: SttPreviewThrottleOptions = {},
): SttPreviewThrottle {
  const intervalMs = Math.max(
    50,
    Math.round(options.partialIntervalMs ?? DEFAULT_PARTIAL_INTERVAL_MS),
  );
  const slowStreakLimit = Math.max(
    1,
    Math.round(options.slowStreakLimit ?? DEFAULT_SLOW_STREAK_LIMIT),
  );
  /** 连续慢解码次数 */
  let slowStreak = 0;
  /** 是否允许预览 */
  let enabled = true;

  return {
    /** 当前是否仍允许预览 */
    get enabled(): boolean {
      return enabled;
    },
    /** 预览节奏（毫秒） */
    get intervalMs(): number {
      return intervalMs;
    },
    /** 记录一次预览解码耗时 */
    noteDecode(durationMs: number): void {
      if (!enabled) {
        return;
      }
      slowStreak = durationMs >= intervalMs ? slowStreak + 1 : 0;
      if (slowStreak >= slowStreakLimit) {
        enabled = false;
      }
    },
    /** 重新开启预览 */
    reset(): void {
      slowStreak = 0;
      enabled = true;
    },
  };
}
