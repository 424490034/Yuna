/**
 * petWhisperSchedule — 碎碎念固定拍调度纯逻辑（逐实例末次时刻 + 到点收集 + 错峰队列上限）。
 *
 * 与 React 解耦：输入实例清单、末次时刻与跳过判定，输出本轮到点实例与下一拍周期；
 * 是否推进末次时刻由调用方在真正入队时统一处理（跳过不推进）。
 */

/** 相邻两只碎碎念之间的错峰间隔（毫秒） */
export const WHISPER_STAGGER_MS = 10_000;

/** 错峰队列上限（只数不说的实例也占队列，避免追着拍跑） */
export const WHISPER_QUEUE_MAX = 6;

/** 缺省周期（秒；实例与全局都缺失时兜底） */
export const DEFAULT_WHISPER_INTERVAL_SEC = 300;

/** 调度入口：单个实例的判定信息 */
export interface WhisperScheduleEntry {
  /** 实例 id */
  petId: string;
  /** 是否启用碎碎念 */
  enabled: boolean;
  /** 周期（秒，调用方已解析实例覆盖与全局回落） */
  periodSec: number;
  /** 是否在当前窗口可见 */
  visible: boolean;
}

/** 调度输入 */
export interface WhisperScheduleInput {
  /** 当前时间戳（毫秒） */
  now: number;
  /** 实例清单 */
  entries: readonly WhisperScheduleEntry[];
  /** 各实例末次入队时刻（缺省视为从未说过） */
  lastWhisperAt: ReadonlyMap<string, number>;
  /** 已在队列中等待的数量 */
  pendingCount: number;
  /** 队列上限 */
  queueMax?: number;
  /** 是否启动即说一次（从未说过视为到点） */
  startImmediate?: boolean;
  /** 单实例跳过判定（睡眠/锁占用/页面隐藏等） */
  shouldSkip?: (petId: string) => boolean;
  /** 下一拍兜底周期（秒；没有可调度实例时使用） */
  fallbackPeriodSec?: number;
}

/** 调度结果 */
export interface WhisperScheduleResult {
  /** 本轮到点且未被跳过的实例（按清单顺序） */
  due: readonly string[];
  /** 下一拍周期（秒，取所有启用且可见实例的最小周期） */
  nextPeriodSec: number;
}

/** 归一化周期（非法/过小回退兜底，最小 1 秒） */
export const normalizeWhisperPeriodSec = (
  value: number | undefined,
  fallback: number = DEFAULT_WHISPER_INTERVAL_SEC,
): number => {
  const candidate = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
  return Math.max(1, Math.round(candidate));
};

/**
 * 收集本轮到点实例并计算下一拍周期。
 *
 * - 启用的可见实例参与最小周期计算；
 * - 从未说过时按 `startImmediate` 决定是否立即到点；
 * - 跳过或队列已满时不入队（调用方同样不推进末次时刻，留待下一拍补说）。
 */
export const collectDueWhisperPets = (input: WhisperScheduleInput): WhisperScheduleResult => {
  const queueMax = input.queueMax ?? WHISPER_QUEUE_MAX;
  const startImmediate = input.startImmediate !== false;
  const fallback = normalizeWhisperPeriodSec(input.fallbackPeriodSec, DEFAULT_WHISPER_INTERVAL_SEC);
  let minPeriod = Number.POSITIVE_INFINITY;
  let pending = input.pendingCount;
  const due: string[] = [];
  for (const entry of input.entries) {
    if (!entry.enabled || !entry.visible) {
      continue;
    }
    const periodSec = normalizeWhisperPeriodSec(entry.periodSec);
    minPeriod = Math.min(minPeriod, periodSec);
    const last = input.lastWhisperAt.get(entry.petId);
    const isDue = last === undefined ? startImmediate : input.now - last >= periodSec * 1000;
    if (!isDue) {
      continue;
    }
    if (input.shouldSkip?.(entry.petId)) {
      continue;
    }
    if (pending >= queueMax) {
      continue;
    }
    pending += 1;
    due.push(entry.petId);
  }
  return {
    due,
    nextPeriodSec: Number.isFinite(minPeriod) ? minPeriod : fallback,
  };
};
