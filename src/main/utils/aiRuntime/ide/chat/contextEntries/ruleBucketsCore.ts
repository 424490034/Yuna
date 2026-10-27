/**
 * 规则分类漏斗内核
 *
 * 目标：把不同来源的上下文条目（技能 / 规则文件 / 子代理索引 / 记忆 / 知识等）
 * 按真实来源类目分类，产出「类目 → 条目集」的漏斗结果供消费方按类目装配；
 * 类目可配置预算上限（护栏）：超额时可观测（降级文案）并按策略降级。
 *
 * 关键口径：
 * - 未配置预算的类目不设上限，条目全量接受（纯分类，不做配额切分）；
 * - 类目预算优先级：条目自带 budget > 类目默认预算（按 kind）；
 * - 接受与降级条目按输入顺序回传（payload 原样透传给消费方装配）；
 * - 本模块为纯函数，不抛异常。
 */

/** 规则漏斗类目（按条目真实来源分类） */
export type RuleBucketKind = 'skill' | 'rule' | 'subagent-index' | 'memory' | 'knowledge' | 'other';

/** 降级策略（类目超额时的处理方式） */
export type RuleBucketStrategy =
  | 'trim-oldest'
  | 'trim-newest'
  | 'trim-largest'
  | 'reject-overflow';

/** 漏斗类目枚举（固定顺序，保证输出顺序稳定） */
export const RULE_BUCKET_KINDS: readonly RuleBucketKind[] = [
  'skill',
  'rule',
  'subagent-index',
  'memory',
  'knowledge',
  'other',
];

/** 缺省降级策略 */
export const RULE_BUCKET_DEFAULT_STRATEGY: RuleBucketStrategy = 'trim-oldest';

/** 单条漏斗输入（payload 携带原始条目，接受后随类目回传） */
export interface RuleBucketInput<T = unknown> {
  /** 漏斗类目（按条目真实来源标注） */
  kind: RuleBucketKind;
  /** 来源标识（文件名 / 技能名等，观测用） */
  source: string;
  /** 该条目的 token 估算 */
  tokens: number;
  /** 原始条目（接受/降级结果中原样透传） */
  payload: T;
  /** 条目级预算上限（该类目首个声明值生效；缺省用类目默认或不设上限） */
  budget?: number;
}

/** 漏斗类目结果（类目 → 条目集） */
export interface RuleBucketCategory<T = unknown> {
  /** 漏斗类目 */
  kind: RuleBucketKind;
  /** 类目预算上限（null = 未设上限，全量接受） */
  budget: number | null;
  /** 类目内已用 token */
  used: number;
  /** 超额 token */
  overflow: number;
  /** 该类目接受的条目数 */
  count: number;
  /** 是否触发降级 */
  degraded: boolean;
  /** 该类目接受的原始条目（输入顺序） */
  entries: T[];
}

/** 分类漏斗结果 */
export interface RuleBucketResult<T = unknown> {
  /** 类目结果集（按类目枚举顺序，仅含有条目的类目） */
  categories: RuleBucketCategory<T>[];
  /** 全部接受条目（输入顺序） */
  accepted: T[];
  /** 降级剔除条目（输入顺序） */
  demoted: T[];
  /** 触发的降级说明（可观测） */
  degradations: string[];
  /** 总已用 token（各类目累加） */
  totalUsed: number;
  /** 总超额 token（各类目累加） */
  overflow: number;
}

/** 漏斗可选项 */
export interface RuleBucketOptions {
  /** 各类目默认预算上限（按 kind；条目自带 budget 优先） */
  defaultBudgets?: Partial<Record<RuleBucketKind, number>>;
  /** 降级策略（缺省 trim-oldest） */
  strategy?: RuleBucketStrategy;
}

/** 桶内条目（带输入序号，保证输出顺序稳定） */
interface BucketItem<T> {
  /** 漏斗类目 */
  kind: RuleBucketKind;
  /** 来源标识 */
  source: string;
  /** token 估算 */
  tokens: number;
  /** 输入序号 */
  order: number;
  /** 原始条目 */
  payload: T;
  /** 条目自带预算 */
  declaredBudget?: number;
}

/** 桶内挑选结果 */
interface BucketPick<T> {
  /** 接受的条目 */
  accepted: BucketItem<T>[];
  /** 被裁掉的条目数 */
  dropped: number;
}

/** 归一化 token 数（非有限数或负数按 0 处理） */
function normalizeTokens(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

/** 归一化预算值（非有限数按 0 处理） */
function normalizeBudget(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    return 0;
  }
  return value;
}

/** 解析类目预算（条目自带 > 类目默认 > 不设上限） */
function resolveCategoryBudget<T>(items: BucketItem<T>[], options: RuleBucketOptions): number | null {
  for (const item of items) {
    if (item.declaredBudget !== undefined) {
      return normalizeBudget(item.declaredBudget);
    }
  }
  const fallback = options.defaultBudgets?.[items[0].kind];
  return fallback !== undefined ? normalizeBudget(fallback) : null;
}

/** 按策略挑选类目内可接受条目（budget 为 null 时不设上限全量接受） */
function pickBucketItems<T>(
  items: BucketItem<T>[],
  budget: number | null,
  strategy: RuleBucketStrategy,
): BucketPick<T> {
  if (budget === null) {
    return { accepted: [...items], dropped: 0 };
  }
  const demand = items.reduce((sum, item) => sum + item.tokens, 0);
  if (strategy === 'reject-overflow' && demand > budget) {
    return { accepted: [], dropped: items.length };
  }
  if (demand <= budget) {
    return { accepted: [...items], dropped: 0 };
  }
  const ordered =
    strategy === 'trim-largest'
      ? [...items].sort((left, right) => left.tokens - right.tokens || left.order - right.order)
      : strategy === 'trim-newest'
        ? [...items].sort((left, right) => left.order - right.order)
        : [...items].sort((left, right) => right.order - left.order);
  const accepted: BucketItem<T>[] = [];
  let remaining = budget;
  for (const item of ordered) {
    if (item.tokens <= remaining) {
      accepted.push(item);
      remaining -= item.tokens;
    }
  }
  accepted.sort((left, right) => left.order - right.order);
  return { accepted, dropped: items.length - accepted.length };
}

/**
 * 解析规则分类漏斗
 *
 * @param inputs 漏斗条目输入（按真实来源标注类目，payload 原样透传）
 * @param options 可选项（各类目默认预算上限 / 降级策略）
 * @returns 漏斗结果（类目→条目集 + 接受/降级条目 + 降级文案）
 */
export function resolveRuleBuckets<T>(
  inputs: readonly RuleBucketInput<T>[],
  options: RuleBucketOptions = {},
): RuleBucketResult<T> {
  const strategy = options.strategy ?? RULE_BUCKET_DEFAULT_STRATEGY;
  const buckets = new Map<RuleBucketKind, BucketItem<T>[]>();
  inputs.forEach((input, order) => {
    const list = buckets.get(input.kind) ?? [];
    list.push({
      kind: input.kind,
      source: input.source,
      tokens: normalizeTokens(input.tokens),
      order,
      payload: input.payload,
      declaredBudget: input.budget,
    });
    buckets.set(input.kind, list);
  });
  // info 按输入序号标记接受结果，保证 accepted/demoted 与输入顺序一致
  const acceptedFlags = new Array<boolean>(inputs.length).fill(false);
  const categories: RuleBucketCategory<T>[] = [];
  const degradations: string[] = [];
  let totalUsed = 0;
  let totalOverflow = 0;
  for (const kind of RULE_BUCKET_KINDS) {
    const items = buckets.get(kind);
    if (!items || items.length === 0) {
      continue;
    }
    const budget = resolveCategoryBudget(items, options);
    const pick = pickBucketItems(items, budget, strategy);
    const used = pick.accepted.reduce((sum, item) => sum + item.tokens, 0);
    const demand = items.reduce((sum, item) => sum + item.tokens, 0);
    const overflow = Math.max(0, demand - used);
    const degraded = overflow > 0;
    if (degraded) {
      degradations.push(
        `规则漏斗 ${kind} 超额 ${overflow} token，已按 ${strategy} 降级（丢弃 ${pick.dropped} 条）`,
      );
    }
    categories.push({
      kind,
      budget,
      used,
      overflow,
      count: pick.accepted.length,
      degraded,
      entries: pick.accepted.map((item) => item.payload),
    });
    for (const item of pick.accepted) {
      acceptedFlags[item.order] = true;
    }
    totalUsed += used;
    totalOverflow += overflow;
  }
  const accepted: T[] = [];
  const demoted: T[] = [];
  inputs.forEach((input, order) => {
    if (acceptedFlags[order]) {
      accepted.push(input.payload);
    } else {
      demoted.push(input.payload);
    }
  });
  return { categories, accepted, demoted, degradations, totalUsed, overflow: totalOverflow };
}

// ─── 规则过滤与分桶 ───

/** 内置规则来源标识 */
export const BUILTIN_DEFAULTS_PROVIDER_ID = 'builtin-defaults';

/** 规则最小形状 */
export interface RuleLike {
  /** 规则名（唯一） */
  name: string;
  /** 描述（有描述才进规则手册桶） */
  description?: string;
  /** 是否每次注入 */
  alwaysApply?: boolean;
  /** 条件触发表达式 */
  condition?: string;
  /** AST 条件触发表达式 */
  astCondition?: string;
  /** 提问式触发 */
  question?: unknown;
  /** 生效代理（glob 或名单） */
  agents?: string | readonly string[];
  /** 来源提供方 */
  sourceProvider?: string;
}

/** 条件注入规则登记器（注入实现，保持纯逻辑可测） */
export interface TtsrRegistrar {
  /** 登记规则，返回是否被接受为条件注入规则 */
  addRule(rule: RuleLike): boolean;
  /** 批量替换登记（可选） */
  replaceRules?(rules: readonly RuleLike[]): ReadonlySet<string>;
}

/** 规则分桶选项 */
export interface BucketRulesOptions {
  /** 整体禁用的规则名 */
  disabledRules?: readonly string[];
  /** 为 false 时丢弃内置默认规则 */
  builtinRules?: boolean;
  /** 当前会话代理名（缺省不做作用域过滤） */
  agentName?: string;
  /** 分桶前替换既有条件注入登记 */
  replaceTtsrRules?: boolean;
}

/** 分桶结果 */
export interface RuleBuckets {
  /** 规则手册桶（按需检索） */
  rulebookRules: RuleLike[];
  /** 每次注入桶 */
  alwaysApplyRules: RuleLike[];
}

/** 简易 glob 匹配（仅支持 `*`） */
function matchesGlob(pattern: string, value: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`).test(value);
}

/**
 * 判定规则是否作用于指定代理
 *
 * @param rule 规则
 * @param agentName 代理名（缺省不做过滤）
 * @returns 是否作用
 */
export function ruleAppliesToAgent(rule: RuleLike, agentName?: string): boolean {
  if (!agentName || rule.agents === undefined) {
    return true;
  }
  const patterns = typeof rule.agents === 'string' ? [rule.agents] : [...rule.agents];
  return patterns.some((pattern) => matchesGlob(pattern, agentName));
}

/**
 * 过滤并分桶规则
 *
 * 优先级：禁用名单 → 内置默认 → 代理作用域 → 条件注入（TTSR）→ alwaysApply → rulebook。
 *
 * @param rules 规则快照
 * @param ttsr 条件注入登记器
 * @param options 分桶选项
 * @returns 双桶结果
 */
export function bucketRules(
  rules: readonly RuleLike[],
  ttsr: TtsrRegistrar,
  options: BucketRulesOptions = {},
): RuleBuckets {
  const includeBuiltin = options.builtinRules !== false;
  const disabled = new Set<string>();
  for (const raw of options.disabledRules ?? []) {
    const name = raw.trim();
    if (name.length > 0) {
      disabled.add(name);
    }
  }

  const included: RuleLike[] = [];
  for (const rule of rules) {
    if (disabled.has(rule.name)) {
      continue;
    }
    if (!includeBuiltin && rule.sourceProvider === BUILTIN_DEFAULTS_PROVIDER_ID) {
      continue;
    }
    if (!ruleAppliesToAgent(rule, options.agentName)) {
      continue;
    }
    included.push(rule);
  }

  const replaced = options.replaceTtsrRules ? ttsr.replaceRules?.(included) : undefined;
  const rulebookRules: RuleLike[] = [];
  const alwaysApplyRules: RuleLike[] = [];

  for (const rule of included) {
    const hasCondition =
      (rule.condition !== undefined && rule.condition.length > 0) ||
      (rule.astCondition !== undefined && rule.astCondition.length > 0) ||
      rule.question !== undefined;
    const isTtsr = hasCondition ? (replaced?.has(rule.name) ?? ttsr.addRule(rule)) : false;
    if (isTtsr) {
      continue;
    }
    if (rule.alwaysApply === true) {
      alwaysApplyRules.push(rule);
      continue;
    }
    if (rule.description) {
      rulebookRules.push(rule);
    }
  }

  return { rulebookRules, alwaysApplyRules };
}
