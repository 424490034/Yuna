/**
 * modelCompactionThresholdCore — 按模型窗口档位的压缩触发阈值纯核心（洋葱圈 Core 层）
 *
 * 职责：把模型 contextWindow 映射为压缩触发上限——窗口分档后短窗档采用更低触发
 * 比例（阈值不高于长窗，更早压缩、留足反弹余量，缓解小窗连环压缩），长窗档沿用
 * 既有统一口径（有效窗口 85%）；窗口未知（非正数）时回退统一公式
 * computeCompactTokenLimit，保证与渲染层计量条同刻度。
 *
 * 可配覆盖：设置域 agent.compactionModelThresholds（enabled 缺省关闭，缺省行为
 * 与未接入前 bit-identical）——条目按 match（模型 id / provider/id 精确值或
 * `*` 结尾前缀）命中当前模型时覆盖档位表：fixedTokens 直用为触发阈值，
 * threshold 作为基础窗口按档位表口径折算。
 *
 * 默认封顶：仅默认档位表路径在宽窗口上受 DEFAULT_THRESHOLD_CEILING_TOKENS（690K）
 * 约束，显式配置与窗口替身路径保持原值，避免改变用户已调优的触发点。
 */

import {
  computeCompactTokenLimit,
  computeEffectiveWindowTokens,
} from '../../../../../shared/ai/ideContextWindow';

/** 压缩触发最小下限（token）：极小窗口兜底（与共享模块最小压缩预算同值） */
export const MIN_MODEL_COMPACT_THRESHOLD_TOKENS = 2_048;

/**
 * 默认压缩触发绝对封顶（token）：仅在「走默认窗口档位表」时生效。
 * 宽上下文窗口（约 > 812K）按 85% 折算会远超该值，封顶后改为固定 690K 触发；
 * 显式配置（fixedTokens / threshold）与窗口替身路径不受影响。
 */
export const DEFAULT_THRESHOLD_CEILING_TOKENS = 690_000;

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
  /** 阈值来源：tier=窗口档位表；fallback=统一公式回退（窗口未知）；config=可配覆盖命中 */
  source: 'tier' | 'fallback' | 'config';
  /** 命中档位键（回退与配置命中时为 null） */
  tierKey: string | null;
  /** 配置命中键（config 来源携带；其余来源无此字段） */
  configKey?: string;
  /** 是否触发默认 690K 绝对封顶（仅 tier 来源且宽窗口时为 true） */
  ceilingApplied?: boolean;
}

/** 可配条目（设置域 agent.compactionModelThresholds.entries 单条） */
export interface ModelCompactionThresholdConfigEntry {
  /** 模型匹配键：模型 id 或 provider/id 精确值，或 `*` 结尾前缀 */
  match: string;
  /** 基础窗口（token）：按窗口档位表折算触发阈值 */
  threshold?: number;
  /** 固定触发阈值（token）：直用，优先于 threshold */
  fixedTokens?: number;
}

/** 可配设置域解析产物 */
export interface ModelCompactionThresholdConfig {
  /** 覆盖开关（缺省 false，保证未配置时行为零漂移） */
  enabled: boolean;
  /** 合法条目（非法条目解析期剔除） */
  entries: ModelCompactionThresholdConfigEntry[];
}

/** 配置命中目标模型 */
export interface ModelCompactionThresholdModel {
  /** 厂商标识（可选；provider/id 复合键匹配用） */
  provider?: string;
  /** 模型 id */
  id: string;
}

/** 可配覆盖入参（config 缺省或未启用时走既有档位表，行为零漂移） */
export interface ModelCompactionThresholdOverrides {
  /** 可配设置域原始值（设置快照 compactionModelThresholds 分区直传） */
  config?: unknown;
  /** 命中目标模型（缺省不参与匹配） */
  model?: ModelCompactionThresholdModel;
  /**
   * 不可裁剪前缀（system + 工具定义）估算 token：
   * 配置阈值不高于前缀时压缩永远无法达成（每 step 必进死路并中止轮次），
   * 此时视为无效配置、忽略覆盖回落档位表阈值。
   */
  immutablePrefixTokens?: number;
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
 * 可配覆盖命中（overrides 开启且条目匹配当前模型）→ 配置阈值优先；
 * 命中档位 → floor(有效窗口 × 档位比例)，最小下限兜底。
 */
export function resolveModelCompactionThreshold(
  contextWindowTokens: number,
  maxOutputTokens?: number,
  overrides?: ModelCompactionThresholdOverrides,
): ModelCompactionThreshold {
  // info 可配覆盖命中：配置条目优先于档位表（未开启/无模型/无命中均回落既有链，零漂移）
  const configEntry = resolveConfigEntry(overrides);
  if (configEntry) {
    const configThreshold = resolveConfigThreshold(configEntry, contextWindowTokens, maxOutputTokens);
    // info 有效性校验：阈值不高于不可裁剪前缀时压缩永远无法达成（轮内必进死路并中止），
    // info 视为无效配置忽略覆盖，回落窗口档位阈值，避免一次误配置把会话锁死
    if (configThreshold.thresholdTokens > (overrides?.immutablePrefixTokens ?? 0)) {
      return configThreshold;
    }
  }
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
  // info 默认档位阈值先按比例折算，再套默认绝对封顶：宽窗口不再随 85% 无限放大
  const ratioThreshold = Math.max(
    MIN_MODEL_COMPACT_THRESHOLD_TOKENS,
    Math.floor(effectiveWindow * tier.ratio),
  );
  const ceilingApplied = ratioThreshold > DEFAULT_THRESHOLD_CEILING_TOKENS;
  return {
    thresholdTokens: ceilingApplied ? DEFAULT_THRESHOLD_CEILING_TOKENS : ratioThreshold,
    source: 'tier',
    tierKey: tier.key,
    ...(ceilingApplied ? { ceilingApplied: true } : {}),
  };
}

/** 正数有限数值守卫（配置字段有效性） */
function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * 解析可配设置域（非法条目静默剔除，不抛错——设置手改不阻断对话链路）：
 * 非 record 或 enabled 非 true → 关闭；条目须 match 非空且 threshold/fixedTokens 至少一个为正有限数。
 */
export function parseModelCompactionThresholdConfig(raw: unknown): ModelCompactionThresholdConfig {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { enabled: false, entries: [] };
  }
  const section = raw as Record<string, unknown>;
  if (section.enabled !== true) {
    return { enabled: false, entries: [] };
  }
  if (!Array.isArray(section.entries)) {
    return { enabled: true, entries: [] };
  }
  const entries: ModelCompactionThresholdConfigEntry[] = [];
  for (const rawEntry of section.entries) {
    if (!rawEntry || typeof rawEntry !== 'object' || Array.isArray(rawEntry)) {
      continue;
    }
    const record = rawEntry as Record<string, unknown>;
    if (typeof record.match !== 'string' || record.match.trim().length === 0) {
      continue;
    }
    const entry: ModelCompactionThresholdConfigEntry = { match: record.match };
    if (isPositiveFinite(record.threshold)) {
      entry.threshold = record.threshold;
    }
    if (isPositiveFinite(record.fixedTokens)) {
      entry.fixedTokens = record.fixedTokens;
    }
    if (entry.threshold === undefined && entry.fixedTokens === undefined) {
      continue;
    }
    entries.push(entry);
  }
  return { enabled: true, entries };
}

/** 单条匹配判定：`*` 结尾按前缀（含 `/` 时对照 provider/id 复合键，否则对照裸模型 id），否则精确对照 id 或复合键 */
function entryMatchesModel(match: string, model: ModelCompactionThresholdModel): boolean {
  const composite = model.provider ? `${model.provider}/${model.id}` : model.id;
  if (match.endsWith('*')) {
    const prefix = match.slice(0, -1);
    const target = prefix.includes('/') ? composite : model.id;
    return target.startsWith(prefix);
  }
  return match === model.id || match === composite;
}

/** 配置命中：精确键优先（任何前缀之前），前缀键最长者胜出（无命中返回 null） */
export function matchModelCompactionThresholdConfigEntry(
  entries: readonly ModelCompactionThresholdConfigEntry[],
  model: ModelCompactionThresholdModel,
): ModelCompactionThresholdConfigEntry | null {
  for (const entry of entries) {
    if (!entry.match.endsWith('*') && entryMatchesModel(entry.match, model)) {
      return entry;
    }
  }
  let best: ModelCompactionThresholdConfigEntry | null = null;
  let bestLength = -1;
  for (const entry of entries) {
    if (entry.match.endsWith('*') && entryMatchesModel(entry.match, model) && entry.match.length > bestLength) {
      best = entry;
      bestLength = entry.match.length;
    }
  }
  return best;
}

/** 解析可配覆盖命中（未提供模型/未开启/无命中返回 null） */
function resolveConfigEntry(
  overrides?: ModelCompactionThresholdOverrides,
): ModelCompactionThresholdConfigEntry | null {
  const model = overrides?.model;
  if (!model || model.id.length === 0) {
    return null;
  }
  const config = parseModelCompactionThresholdConfig(overrides?.config);
  if (!config.enabled) {
    return null;
  }
  return matchModelCompactionThresholdConfigEntry(config.entries, model);
}

/** 按命中条目解析阈值：fixedTokens 直用（钳最小下限与模型安全上限）；threshold 作为基础窗口按档位表折算 */
function resolveConfigThreshold(
  entry: ModelCompactionThresholdConfigEntry,
  contextWindowTokens: number,
  maxOutputTokens?: number,
): ModelCompactionThreshold {
  const base: ModelCompactionThreshold = {
    thresholdTokens: 0,
    source: 'config',
    tierKey: null,
    configKey: entry.match,
  };
  // info 模型安全上限：配置阈值不得高于模型自身压缩上限，否则压缩永不触发，超窗请求会反复失败
  const safeLimit =
    contextWindowTokens > 0
      ? computeCompactTokenLimit(contextWindowTokens, maxOutputTokens)
      : Number.POSITIVE_INFINITY;
  if (entry.fixedTokens !== undefined) {
    const fixedTokens = Math.max(MIN_MODEL_COMPACT_THRESHOLD_TOKENS, Math.floor(entry.fixedTokens));
    // info 固定阈值不低于上下文窗口时压缩永不触发：回退统一公式（promptBudget 口径）并标记 fallback
    if (contextWindowTokens > 0 && fixedTokens >= contextWindowTokens) {
      return {
        ...base,
        source: 'fallback',
        thresholdTokens: computeCompactTokenLimit(contextWindowTokens, maxOutputTokens),
      };
    }
    // info 低于窗口时保持精确配置值（仅钳最小下限），不做模型安全上限的无条件压缩
    return {
      ...base,
      thresholdTokens: fixedTokens,
    };
  }
  // info threshold 为基础窗口语义：同窗口档位表口径折算（短窗档低比例随之生效）；
  // info 基础窗口也不得超过模型窗口，否则档位比例会把阈值放大到模型装不下的区间
  const rawBaseWindow = entry.threshold ?? 0;
  const baseWindow =
    contextWindowTokens > 0
      ? Math.min(rawBaseWindow, contextWindowTokens)
      : rawBaseWindow;
  if (!(baseWindow > 0)) {
    return { ...base, thresholdTokens: computeCompactTokenLimit(baseWindow, maxOutputTokens) };
  }
  const tier = matchWindowTier(baseWindow);
  const effectiveWindow = computeEffectiveWindowTokens(baseWindow, maxOutputTokens);
  return {
    ...base,
    thresholdTokens: Math.min(
      Math.max(MIN_MODEL_COMPACT_THRESHOLD_TOKENS, Math.floor(effectiveWindow * tier.ratio)),
      safeLimit,
    ),
  };
}
