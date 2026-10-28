/**
 * modelCompactionThresholdCore — 按模型窗口档位的压缩触发阈值纯核心（洋葱圈 Core 层）
 *
 * 职责：把模型 contextWindow 映射为压缩触发上限——窗口分档后短窗档采用更低触发
 * 比例（阈值不高于长窗，更早压缩、留足反弹余量，缓解小窗连环压缩），长窗档沿用
 * 既有统一口径（有效窗口 85%）；窗口未知（非正数）时回退统一公式
 * computeCompactTokenLimit，保证与渲染层计量条同刻度。
 */

import {
  computeCompactTokenLimit,
  computeEffectiveWindowTokens,
} from '../../../../../shared/ai/ideContextWindow';

/** 压缩触发最小下限（token）：极小窗口兜底（与共享模块最小压缩预算同值） */
export const MIN_MODEL_COMPACT_THRESHOLD_TOKENS = 2_048;

/** 窗口档位条目：窗口 ≤ maxWindowTokens 时按 ratio 比例触发 */
export interface ModelWindowTier {
  /** 档位键（观测快照用） */
  key: string;
  /** 档位窗口上限（token）；末档为 Infinity 兜底 */
  maxWindowTokens: number;
  /** 触发比例（占有效窗口） */
  ratio: number;
}

/** 窗口档位表：按声明顺序首条命中，短窗比例不高于长窗 */
export const MODEL_WINDOW_TIERS: ModelWindowTier[] = [
  { key: 'tiny', maxWindowTokens: 32_000, ratio: 0.7 },
  { key: 'small', maxWindowTokens: 128_000, ratio: 0.75 },
  { key: 'standard', maxWindowTokens: Number.POSITIVE_INFINITY, ratio: 0.85 },
];

/** 阈值解析结论 */
export interface ModelCompactionThreshold {
  /** 生效触发上限（token） */
  thresholdTokens: number;
  /** 阈值来源：tier=窗口档位表；fallback=统一公式回退（窗口未知） */
  source: 'tier' | 'fallback';
  /** 命中档位键（回退时为 null） */
  tierKey: string | null;
}

/** 按窗口取档位：声明顺序首条 maxWindowTokens ≥ 窗口 的条目（末档为 Infinity，理论恒命中） */
function matchWindowTier(windowTokens: number): ModelWindowTier {
  for (const tier of MODEL_WINDOW_TIERS) {
    if (windowTokens <= tier.maxWindowTokens) {
      return tier;
    }
  }
  return MODEL_WINDOW_TIERS[MODEL_WINDOW_TIERS.length - 1]!;
}

/**
 * 解析模型压缩触发阈值：
 * 窗口未知（非正数）→ 回退统一公式 computeCompactTokenLimit；
 * 命中档位 → floor(有效窗口 × 档位比例)，最小下限兜底。
 */
export function resolveModelCompactionThreshold(
  contextWindowTokens: number,
  maxOutputTokens?: number,
): ModelCompactionThreshold {
  // info 窗口未知：回退统一公式，与渲染层计量条保持同刻度
  if (!(contextWindowTokens > 0)) {
    return {
      thresholdTokens: computeCompactTokenLimit(contextWindowTokens, maxOutputTokens),
      source: 'fallback',
      tierKey: null,
    };
  }
  const tier = matchWindowTier(contextWindowTokens);
  const effectiveWindow = computeEffectiveWindowTokens(contextWindowTokens, maxOutputTokens);
  return {
    thresholdTokens: Math.max(
      MIN_MODEL_COMPACT_THRESHOLD_TOKENS,
      Math.floor(effectiveWindow * tier.ratio),
    ),
    source: 'tier',
    tierKey: tier.key,
  };
}
