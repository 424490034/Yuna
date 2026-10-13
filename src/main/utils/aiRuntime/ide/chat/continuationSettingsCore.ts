/**
 * continuationSettingsCore — 通用续跑设置域纯解析（agent.autoContinuation）
 * 语义：未设置时默认开启、上限 3；显式 enabled:false 关闭；maxRounds 非法回退默认。
 * 与存储读取解耦（入参 unknown 快照值），便于单测与复用。
 */

/** 自动续跑设置（解析后） */
export interface AutoContinuationSettings {
  /** 是否开启通用续跑（默认开启） */
  enabled: boolean;
  /** 用户消息之间的最大自动续跑轮数（默认 3） */
  maxRounds: number;
}

/** 默认最大续跑轮数 */
export const DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS = 3;

/**
 * 解析自动续跑设置：
 * - 非对象 / 未设置 → 默认（开启 + 3 轮）
 * - enabled 仅显式 false 才关闭（缺省/非法值均视为开启）
 * - maxRounds 有限正数取整，否则回退默认
 */
export function resolveAutoContinuationSettings(raw: unknown): AutoContinuationSettings {
  const fallback: AutoContinuationSettings = {
    enabled: true,
    maxRounds: DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS,
  };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return fallback;
  }
  const record = raw as Record<string, unknown>;
  // info 仅显式 false 才关闭；缺省/true/非法值均视为开启（默认开启语义）
  const enabled = record.enabled !== false;
  const rawMax = record.maxRounds;
  const maxRounds =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
      ? Math.floor(rawMax)
      : DEFAULT_AUTO_CONTINUATION_MAX_ROUNDS;
  return { enabled, maxRounds };
}
