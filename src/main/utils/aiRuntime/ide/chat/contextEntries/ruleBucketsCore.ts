/**
 * 规则分桶与配额内核
 *
 * 目标：不同来源的规则（技能 / 规则文件 / 子代理索引 / 记忆注入等）各占一份上下文预算；
 * 某桶超额时可观测（降级文案）并可降级（桶内裁剪或整桶拒绝）。
 *
 * 关键口径：
 * - 每桶独立预算，桶内按策略决定接受哪些条目；
 * - 桶预算优先级：条目自带 budget > 各桶默认预算（按 kind） > kind 默认占比 × 总额预算；
 * - 结果只输出「实际接受的条目」，被裁掉的条目不进入 accepted；
 * - 本模块为纯函数，不抛异常。
 */

/** 规则桶种类（按来源分桶） */
export type RuleBucketKind = 'skill' | 'rule' | 'subagent-index' | 'memory' | 'knowledge' | 'other';

/** 降级策略（桶内超额时的处理方式） */
export type RuleBucketStrategy =
  | 'trim-oldest'
  | 'trim-newest'
  | 'trim-largest'
  | 'reject-overflow';

/** 桶种类枚举（固定顺序，保证输出顺序稳定） */
export const RULE_BUCKET_KINDS: readonly RuleBucketKind[] = [
  'skill',
  'rule',
  'subagent-index',
  'memory',
  'knowledge',
  'other',
];

/** 各桶默认预算占比（合计 1） */
export const RULE_BUCKET_DEFAULT_BUDGET_RATIO: Readonly<Record<RuleBucketKind, number>> = Object.freeze({
  skill: 0.3,
  rule: 0.3,
  'subagent-index': 0.15,
  memory: 0.15,
  knowledge: 0.05,
  other: 0.05,
});

/** 缺省总额外预算（token） */
export const RULE_BUCKET_DEFAULT_TOTAL_BUDGET = 1000;

/** 缺省降级策略 */
export const RULE_BUCKET_DEFAULT_STRATEGY: RuleBucketStrategy = 'trim-oldest';

/** 单条规则输入 */
export interface RuleBucketInput {
  /** 桶种类 */
  kind: RuleBucketKind;
  /** 来源标识（文件名 / 技能名等） */
  source: string;
  /** 该条规则的 token 估算 */
  tokens: number;
  /** 该桶的预算上限（缺省用全局默认） */
  budget?: number;
}

/** 单桶状态 */
export interface RuleBucketState {
  /** 桶种类 */
  kind: RuleBucketKind;
  /** 桶预算 */
  budget: number;
  /** 桶内已用 token */
  used: number;
  /** 超额 token */
  overflow: number;
  /** 该桶接受的条目数 */
  count: number;
  /** 是否触发降级 */
  degraded: boolean;
}

/** 分桶结果 */
export interface RuleBucketResult {
  /** 各桶状态（按桶种类固定顺序） */
  states: RuleBucketState[];
  /** 总额外预算（各参与桶预算之和） */
  totalBudget: number;
  /** 总额外已用 token */
  totalUsed: number;
  /** 全局超额 token */
  overflow: number;
  /** 触发的降级说明（可观测） */
  degradations: string[];
  /** 实际接受的条目（降级后被裁掉的条目不在其中） */
  accepted: Array<{ kind: RuleBucketKind; source: string; tokens: number }>;
}

/** 分桶可选项 */
export interface RuleBucketOptions {
  /** 总额外预算（缺省 1000 token） */
  totalBudget?: number;
  /** 各桶默认预算（按 kind，缺省按占比切分总额预算） */
  defaultBudgets?: Partial<Record<RuleBucketKind, number>>;
  /** 降级策略（缺省 trim-oldest） */
  strategy?: RuleBucketStrategy;
}

/** 桶内条目（带输入序号，保证输出顺序稳定） */
interface BucketItem {
  /** 桶种类 */
  kind: RuleBucketKind;
  /** 来源标识 */
  source: string;
  /** token 估算 */
  tokens: number;
  /** 输入序号 */
  order: number;
}

/** 桶内挑选结果 */
interface BucketPick {
  /** 接受的条目 */
  accepted: BucketItem[];
  /** 被裁掉的条目数 */
  dropped: number;
}

/** 桶预算解析参数 */
interface BucketBudgetParams {
  /** 桶种类 */
  kind: RuleBucketKind;
  /** 条目自带预算（首个声明值生效） */
  declared?: number;
  /** 可选项 */
  options: RuleBucketOptions;
  /** 总额外预算 */
  totalBudget: number;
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

/** 解析桶预算（条目自带 > 各桶默认 > 占比切分总额预算） */
function resolveBucketBudget(params: BucketBudgetParams): number {
  const { kind, declared, options, totalBudget } = params;
  if (declared !== undefined) {
    return normalizeBudget(declared);
  }
  const fallback = options.defaultBudgets?.[kind];
  if (fallback !== undefined) {
    return normalizeBudget(fallback);
  }
  return Math.max(0, Math.floor(RULE_BUCKET_DEFAULT_BUDGET_RATIO[kind] * totalBudget));
}

/** 按策略挑选桶内可接受条目 */
function pickBucketItems(items: BucketItem[], budget: number, strategy: RuleBucketStrategy): BucketPick {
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
  const accepted: BucketItem[] = [];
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
 * 解析规则分桶与配额
 *
 * @param inputs 规则条目输入（可混合多种来源）
 * @param options 可选项（总额预算 / 各桶默认预算 / 降级策略）
 * @returns 分桶结果（各桶状态 + 降级文案 + 实际接受条目）
 */
export function resolveRuleBuckets(
  inputs: readonly RuleBucketInput[],
  options: RuleBucketOptions = {},
): RuleBucketResult {
  const totalBudget = normalizeBudget(options.totalBudget ?? RULE_BUCKET_DEFAULT_TOTAL_BUDGET);
  const strategy = options.strategy ?? RULE_BUCKET_DEFAULT_STRATEGY;
  const buckets = new Map<RuleBucketKind, BucketItem[]>();
  const declaredBudgets = new Map<RuleBucketKind, number>();
  for (const input of inputs) {
    const list = buckets.get(input.kind) ?? [];
    list.push({
      kind: input.kind,
      source: input.source,
      tokens: normalizeTokens(input.tokens),
      order: list.length,
    });
    buckets.set(input.kind, list);
    if (input.budget !== undefined && !declaredBudgets.has(input.kind)) {
      declaredBudgets.set(input.kind, input.budget);
    }
  }
  const states: RuleBucketState[] = [];
  const degradations: string[] = [];
  const accepted: Array<{ kind: RuleBucketKind; source: string; tokens: number }> = [];
  let totalUsed = 0;
  let totalOverflow = 0;
  let totalAllocated = 0;
  for (const kind of RULE_BUCKET_KINDS) {
    const items = buckets.get(kind);
    if (!items || items.length === 0) {
      continue;
    }
    const budget = resolveBucketBudget({
      kind,
      declared: declaredBudgets.get(kind),
      options,
      totalBudget,
    });
    const pick = pickBucketItems(items, budget, strategy);
    const used = pick.accepted.reduce((sum, item) => sum + item.tokens, 0);
    const demand = items.reduce((sum, item) => sum + item.tokens, 0);
    const overflow = Math.max(0, demand - used);
    const degraded = overflow > 0;
    if (degraded) {
      degradations.push(
        `规则桶 ${kind} 超额 ${overflow} token，已按 ${strategy} 降级（丢弃 ${pick.dropped} 条）`,
      );
    }
    states.push({ kind, budget, used, overflow, count: pick.accepted.length, degraded });
    totalUsed += used;
    totalOverflow += overflow;
    totalAllocated += budget;
    for (const item of pick.accepted) {
      accepted.push({ kind: item.kind, source: item.source, tokens: item.tokens });
    }
  }
  return {
    states,
    totalBudget: totalAllocated,
    totalUsed,
    overflow: totalOverflow,
    degradations,
    accepted,
  };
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
