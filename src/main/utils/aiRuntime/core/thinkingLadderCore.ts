/**
 * 思考阶梯映射层（开放档位，避免封闭枚举）：
 * 目录发现值 / 全局思考档位 → 规范化档位、可用集、向下钳制、wire 路由与未验证降级。
 * 纯函数、无 IO；档位以字符串承载，未知档位原样保留，由消费方决定回退。
 */

/** 思考控制模式（按 provider 方言区分，字符串开放） */
export type ThinkingControlMode =
  | 'effort'
  | 'budget'
  | 'google-level'
  | 'anthropic-adaptive'
  | 'anthropic-budget-effort';

/** 规范档位顺序（最小到最大）；未知档位排在已知档位之后 */
export const THINKING_EFFORT_ORDER: readonly string[] = [
  'minimal',
  'low',
  'medium',
  'high',
  'xhigh',
  'max',
];

/** 长程持续思考模式：独立于标准深度的可选开关，不参与自动深度推断与降档 */
export const THINKING_PERSISTENT_EFFORT = 'persistent';

/** 非档位标记（关闭/自动/继承等，不参与可用集） */
const NON_EFFORT_TOKENS: ReadonlySet<string> = new Set([
  'off',
  'none',
  'auto',
  'default',
  'disabled',
  'unset',
  'inherit',
]);

/** 档位别名（归一后的小写 token → 规范档位） */
const EFFORT_ALIASES: Readonly<Record<string, string>> = {
  min: 'minimal',
  minimum: 'minimal',
  lowest: 'minimal',
  med: 'medium',
  mid: 'medium',
  maximum: 'max',
  highest: 'max',
  'extra-high': 'xhigh',
  extrahigh: 'xhigh',
  'x-high': 'xhigh',
  'very-high': 'high',
  veryhigh: 'high',
};

/** 每模型思考阶梯（字段按发现值可选，efforts 为开放字符串集） */
export interface ThinkingLadderConfig {
  /** 控制模式 */
  mode: ThinkingControlMode;
  /** 可用档位（规范顺序；仅声明控制面时可为空） */
  efforts: readonly string[];
  /** 模型被选中时的默认档位 */
  defaultLevel?: string;
  /** 档位 → provider wire 值重映射（缺省恒等） */
  effortMap?: Readonly<Record<string, string>>;
  /** 档位 → 上游 wire model id（含 off） */
  effortRouting?: Readonly<Record<string, string>>;
  /** budget 模式的每档 token 预算 */
  effortBudgets?: Readonly<Record<string, number>>;
  /** 自适应思考是否支持 display 字段 */
  supportsDisplay?: boolean;
  /** 思考签名是否绑定会话前缀 */
  prefixBinding?: boolean;
  /** 关闭思考时是否必须显式抑制而非省略 */
  suppressWhenOff?: boolean;
  /** 是否强制思考（不可关闭） */
  requiresEffort?: boolean;
  /** 阶梯尚未验证（无 effort 请求按非推理发送） */
  unverified?: boolean;
  /** 关思考方言尚未验证（关思考请求可并发探测编码并学习） */
  dialectUnverified?: boolean;
}

/** 计算规范档位权重（未知档位统一排后） */
function effortRank(value: string): number {
  const index = THINKING_EFFORT_ORDER.indexOf(value);
  return index >= 0 ? index : THINKING_EFFORT_ORDER.length;
}

/**
 * 归一单个档位 token
 *
 * @param raw 原始值
 * @returns 规范档位；非档位标记/非字符串返回 undefined
 */
export function normalizeThinkingEffortToken(raw: unknown): string | undefined {
  if (typeof raw !== 'string') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase().replace(/[\s_]+/g, '-');
  if (!normalized || NON_EFFORT_TOKENS.has(normalized)) {
    return undefined;
  }
  return EFFORT_ALIASES[normalized] ?? normalized;
}

/**
 * 归一档位数组：去重、别名归一、按规范顺序排序（未知档位保持输入顺序追加在后）
 *
 * @param raw 原始档位集合
 * @returns 归一后的档位集（无有效档位返回空数组）
 */
export function normalizeThinkingEfforts(raw: unknown): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  const items: unknown[] = raw;
  const seen = new Set<string>();
  const kept: Array<{ value: string; index: number }> = [];
  items.forEach((item, index) => {
    const token = normalizeThinkingEffortToken(item);
    if (!token || seen.has(token)) {
      return;
    }
    seen.add(token);
    kept.push({ value: token, index });
  });
  kept.sort((left, right) => {
    const rankDiff = effortRank(left.value) - effortRank(right.value);
    return rankDiff !== 0 ? rankDiff : left.index - right.index;
  });
  return kept.map((entry) => entry.value);
}

/**
 * 判定档位是否为长程持续思考模式
 *
 * @param value 原始档位值
 * @returns 归一后是否为 persistent
 */
export function isPersistentThinkingEffort(value: string | undefined): boolean {
  return normalizeThinkingEffortToken(value) === THINKING_PERSISTENT_EFFORT;
}

/**
 * 读取模型可用档位（非推理模型恒空）
 *
 * @param ladder 思考阶梯
 * @param reasoning 是否推理模型
 * @returns 规范档位集
 */
export function getSupportedEfforts(
  ladder: ThinkingLadderConfig | undefined,
  reasoning: boolean,
): readonly string[] {
  if (!reasoning || !ladder) {
    return [];
  }
  return normalizeThinkingEfforts(ladder.efforts);
}

/**
 * 读取模型可用标准深度档位（剔除 persistent 等非深度开关，供自动推断使用）
 *
 * @param ladder 思考阶梯
 * @param reasoning 是否推理模型
 * @returns 标准深度档位集
 */
export function getSupportedStandardEfforts(
  ladder: ThinkingLadderConfig | undefined,
  reasoning: boolean,
): readonly string[] {
  return getSupportedEfforts(ladder, reasoning).filter(
    (effort) => effort !== THINKING_PERSISTENT_EFFORT,
  );
}

/**
 * 把请求档位钳制到模型阶梯
 *
 * 未提供档位时先按 effortMap 映射到已提供档位；否则向下取最近低档。
 * 关闭思考/缺省档位在非强制思考模型返回 undefined；强制思考模型回退默认档。
 *
 * @param ladder 思考阶梯
 * @param reasoning 是否推理模型
 * @param requested 请求档位（off/undefined 视为关闭）
 * @returns 生效档位或 undefined
 */
export function clampThinkingEffort(
  ladder: ThinkingLadderConfig | undefined,
  reasoning: boolean,
  requested: string | 'off' | undefined,
): string | undefined {
  if (!reasoning) {
    return undefined;
  }
  const levels = getSupportedEfforts(ladder, reasoning);
  if (levels.length === 0) {
    return undefined;
  }
  const requestedToken = requested === 'off' ? undefined : normalizeThinkingEffortToken(requested);
  if (requestedToken === undefined) {
    return ladder?.requiresEffort ? defaultSupportedEffort(ladder) : undefined;
  }
  // info persistent 是独立开关而非深度：支持时原样返回（后续按 effortMap 映射 wire 值），
  // info 不支持时只回退声明的默认档，绝不把它当作可向下钳制的普通深度
  if (requestedToken === THINKING_PERSISTENT_EFFORT) {
    if (levels.includes(THINKING_PERSISTENT_EFFORT)) {
      return THINKING_PERSISTENT_EFFORT;
    }
    const declared = normalizeThinkingEffortToken(ladder?.defaultLevel);
    return declared !== undefined && levels.includes(declared) ? declared : undefined;
  }
  if (levels.includes(requestedToken)) {
    return requestedToken;
  }
  const aliased = normalizeThinkingEffortToken(ladder?.effortMap?.[requestedToken]);
  if (aliased !== undefined && levels.includes(aliased)) {
    const remapped = normalizeThinkingEffortToken(ladder?.effortMap?.[aliased]) ?? aliased;
    if (remapped === aliased) {
      return aliased;
    }
  }
  // info 深度钳制只在标准档位内进行，persistent 不作为降档目标
  const standardLevels = levels.filter((level) => level !== THINKING_PERSISTENT_EFFORT);
  const requestedIndex = THINKING_EFFORT_ORDER.indexOf(requestedToken);
  if (requestedIndex === -1) {
    return standardLevels[0] ?? defaultSupportedEffort(ladder);
  }
  const sortedLevels = [...standardLevels].sort((left, right) => effortRank(left) - effortRank(right));
  let clamped: string | undefined;
  for (const level of sortedLevels) {
    if (effortRank(level) > requestedIndex) {
      break;
    }
    clamped = level;
  }
  return clamped ?? sortedLevels[0] ?? defaultSupportedEffort(ladder);
}

/**
 * 缺省可用档位：优先声明的默认档，其次规范顺序最低档
 *
 * @param ladder 思考阶梯
 * @returns 默认档位或 undefined
 */
export function defaultSupportedEffort(
  ladder: ThinkingLadderConfig | undefined,
): string | undefined {
  const levels = normalizeThinkingEfforts(ladder?.efforts);
  if (levels.length === 0) {
    return undefined;
  }
  const preferred = normalizeThinkingEffortToken(ladder?.defaultLevel);
  if (preferred !== undefined && levels.includes(preferred)) {
    return preferred;
  }
  for (const effort of THINKING_EFFORT_ORDER) {
    if (levels.includes(effort)) {
      return effort;
    }
  }
  // info persistent 不参与默认深度推断：仅当没有其他档位时才可能被显式 defaultLevel 选中
  return levels.find((effort) => effort !== THINKING_PERSISTENT_EFFORT);
}

/**
 * 解析请求实际使用的 wire model id
 *
 * @param input 阶梯 / 声明请求模型 id / 模型 id
 * @param effort 生效档位（off/undefined 走 off 路由）
 * @returns wire model id
 */
export function resolveWireModelId(
  input: {
    /** 思考阶梯 */
    ladder?: ThinkingLadderConfig;
    /** 声明的请求模型 id */
    requestModelId?: string;
    /** 模型 id */
    modelId: string;
  },
  effort: string | 'off' | undefined,
): string {
  const key =
    effort === undefined || effort === 'off'
      ? 'off'
      : (normalizeThinkingEffortToken(effort) ?? effort);
  return input.ladder?.effortRouting?.[key] ?? input.requestModelId ?? input.modelId;
}

/**
 * 未验证阶梯降级：剥离 thinking 并关闭推理，避免向不认识思考参数的端点发字段
 *
 * @param model 含 reasoning/thinking 的模型描述
 * @returns 原引用（已验证）或降级后的新对象
 */
export function withoutUnverifiedThinking<
  T extends { reasoning?: boolean; thinking?: ThinkingLadderConfig },
>(model: T): T {
  if (!model.thinking?.unverified) {
    return model;
  }
  const { thinking: _thinking, ...rest } = model;
  return { ...rest, reasoning: false } as T;
}

/**
 * 全局思考档位桥接到开放档位
 *
 * auto/off 透传；其余归一为规范档位（max 保留，extra-high 等别名归一）。
 *
 * @param level 全局思考档位
 * @returns 开放档位字符串
 */
export function bridgeGlobalThinkingLevel(level: string): string {
  if (level === 'auto' || level === 'off') {
    return level;
  }
  return normalizeThinkingEffortToken(level) ?? level.trim().toLowerCase();
}
