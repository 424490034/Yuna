/**
 * spawnPolicyCore — 子任务派生策略与并发闸（纯逻辑层）
 *
 * 语义：把「能不能派生、派生几个、为什么」固化为一次可解释决策：
 * 派生深度上限、并发闸、剩余预算逐级判定；超限走回压（等待重试而不是报错），
 * 决策说明携带关键数字，供界面展示与日志解释。
 */

/** 派生决策原因码 */
export type SpawnDecisionReason =
  | 'within-limit'
  | 'depth-exceeded'
  | 'budget-exceeded'
  | 'concurrency-exceeded'
  | 'disabled';

/** 派生决策 */
export interface SpawnDecision {
  /** 是否允许派生（放行数量大于 0） */
  allowed: boolean;
  /** 实际可派生数量 */
  granted: number;
  /** 请求派生数量 */
  requested: number;
  /** 决策原因码 */
  reason: SpawnDecisionReason;
  /** 人类可读说明（可解释） */
  explanation: string;
  /** 是否触发回压（调用方应等待而非报错） */
  backpressure: boolean;
}

/** 派生策略输入 */
export interface SpawnPolicyInput {
  /** 当前派生深度 */
  depth: number;
  /** 最大深度 */
  maxDepth: number;
  /** 请求派生数量 */
  requested: number;
  /** 当前并发占用 */
  activeCount: number;
  /** 最大并发 */
  maxConcurrency: number;
  /** 剩余预算（token 或步数；缺省不限） */
  remainingBudget?: number;
  /** 每个子任务的预算估算 */
  perTaskBudget?: number;
  /** 开关 */
  enabled?: boolean;
}

/** 派生策略核心 */
export interface SpawnPolicyCore {
  /** 判定派生决策（缺省字段取核心配置） */
  decide(input: Partial<SpawnPolicyInput> & { requested: number }): SpawnDecision;
}

/** 缺省最大派生深度 */
const DEFAULT_MAX_DEPTH = 3;

/** 缺省最大并发 */
const DEFAULT_MAX_CONCURRENCY = 4;

/** 预留并发槽数：并发池默认不满载，给前台/紧急派发留 1 个槽位 */
export const SUBAGENT_RESERVED_SLOTS = 1;

/**
 * 解析子代理有效并发上限：配置值（env 等）减去预留槽，至少保留 1。
 * @param configured 原始配置值（未配置回退缺省 4）
 * @returns 有效子代理并发上限
 */
export function resolveSubagentMaxConcurrency(configured?: number): number {
  const base =
    typeof configured === 'number' && Number.isFinite(configured) && configured > 0
      ? Math.floor(configured)
      : DEFAULT_MAX_CONCURRENCY;
  return Math.max(1, base - SUBAGENT_RESERVED_SLOTS);
}

/** 各原因码的说明文案与回压标记 */
const REASON_TEXT: Record<SpawnDecisionReason, { suffix: string; backpressure: boolean }> = {
  'within-limit': { suffix: '派生在上限内，可立即开始。', backpressure: false },
  'depth-exceeded': { suffix: '已达最大派生深度，不能继续派生。', backpressure: false },
  'budget-exceeded': {
    suffix: '剩余预算不足，等待预算释放或缩小子任务规模后再派生（回压，非错误）。',
    backpressure: true,
  },
  'concurrency-exceeded': {
    suffix: '并发已满或槽位不足，等待在跑的子任务结束后再派生（回压，非错误）。',
    backpressure: true,
  },
  disabled: { suffix: '子任务派生开关已关闭。', backpressure: false },
};

/** 归一化为非负整数（非法值回退缺省） */
function toCount(value: number | undefined, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(0, Math.trunc(value));
}

/** 计算剩余预算可承载的子任务数（不限时为正无穷） */
function affordableTaskCount(
  remainingBudget: number | undefined,
  perTaskBudget: number | undefined,
): number {
  if (remainingBudget === undefined || !Number.isFinite(remainingBudget)) {
    return Number.POSITIVE_INFINITY;
  }
  if (perTaskBudget === undefined || !Number.isFinite(perTaskBudget) || perTaskBudget <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  if (remainingBudget <= 0) {
    return 0;
  }
  return Math.floor(remainingBudget / perTaskBudget);
}

/** 预算展示文本（不限时标注「不限」） */
function budgetTextOf(remainingBudget: number | undefined): string {
  return remainingBudget === undefined || !Number.isFinite(remainingBudget)
    ? '不限'
    : String(remainingBudget);
}

/** 单任务预算展示文本（不限时标注「不限」） */
function perTaskTextOf(perTaskBudget: number | undefined): string {
  return perTaskBudget === undefined || !Number.isFinite(perTaskBudget) || perTaskBudget <= 0
    ? '不限'
    : String(perTaskBudget);
}

/** 判定一次派生决策（纯函数，不持有状态） */
export function resolveSpawnDecision(input: SpawnPolicyInput): SpawnDecision {
  /** 请求派生数量 */
  const requested = toCount(input.requested, 0);
  /** 当前派生深度 */
  const depth = toCount(input.depth, 0);
  /** 最大派生深度 */
  const maxDepth = toCount(input.maxDepth, DEFAULT_MAX_DEPTH);
  /** 当前并发占用 */
  const activeCount = toCount(input.activeCount, 0);
  /** 最大并发 */
  const maxConcurrency = toCount(input.maxConcurrency, DEFAULT_MAX_CONCURRENCY);
  /** 剩余并发槽位 */
  const capacity = Math.max(0, maxConcurrency - activeCount);
  /** 预算可承载的子任务数 */
  const affordable = affordableTaskCount(input.remainingBudget, input.perTaskBudget);

  /** 构造决策说明（携带深度 / 并发 / 预算关键数字） */
  function describe(reason: SpawnDecisionReason, granted: number): string {
    const affordableText = Number.isFinite(affordable) ? String(affordable) : '不限';
    return (
      `派生决策[${reason}]：请求 ${requested} 个，放行 ${granted} 个；` +
      `深度 ${depth}/${maxDepth}、并发 ${activeCount}/${maxConcurrency}（剩余槽位 ${capacity}）、` +
      `预算 ${budgetTextOf(input.remainingBudget)}（单任务 ${perTaskTextOf(input.perTaskBudget)}，` +
      `可承载 ${affordableText} 个）。${REASON_TEXT[reason].suffix}`
    );
  }

  /** 组装最终决策 */
  function build(reason: SpawnDecisionReason, granted: number): SpawnDecision {
    return {
      allowed: granted > 0,
      granted,
      requested,
      reason,
      explanation: describe(reason, granted),
      backpressure: REASON_TEXT[reason].backpressure,
    };
  }

  if (input.enabled === false) {
    return build('disabled', 0);
  }
  if (!canSpawnAtDepth(maxDepth, depth)) {
    return build('depth-exceeded', 0);
  }
  const granted = Math.min(requested, capacity, affordable);
  if (granted >= requested) {
    return build('within-limit', granted);
  }
  // 预算比并发更紧时以预算为瓶颈原因，两者同紧时归因并发（结构性上限优先）
  const budgetBound = affordable < capacity;
  return build(budgetBound ? 'budget-exceeded' : 'concurrency-exceeded', granted);
}

/** 创建派生策略核心（承载缺省深度与并发上限） */
export function createSpawnPolicyCore(options?: {
  maxDepth?: number;
  maxConcurrency?: number;
}): SpawnPolicyCore {
  /** 核心缺省最大深度 */
  const baseMaxDepth = toCount(options?.maxDepth, DEFAULT_MAX_DEPTH);
  /** 核心缺省最大并发 */
  const baseMaxConcurrency = toCount(options?.maxConcurrency, DEFAULT_MAX_CONCURRENCY);
  return {
    decide(input) {
      return resolveSpawnDecision({
        depth: toCount(input.depth, 0),
        maxDepth: toCount(input.maxDepth, baseMaxDepth),
        requested: toCount(input.requested, 0),
        activeCount: toCount(input.activeCount, 0),
        maxConcurrency: toCount(input.maxConcurrency, baseMaxConcurrency),
        remainingBudget: input.remainingBudget,
        perTaskBudget: input.perTaskBudget,
        enabled: input.enabled,
      });
    },
  };
}

// ─── 派生允许名单 ───

/** 无限制派生时使用的默认子代理 */
export const DEFAULT_SPAWN_AGENT = 'task';

/** 派生允许名单解析结果 */
export interface ResolvedSpawnPolicy {
  /** 是否允许派生 */
  enabled: boolean;
  /** 调用方缺省 agent 时使用的子代理 */
  defaultAgent: string;
  /** 显式允许的子代理；`null` 表示不限制 */
  allowedAgents: readonly string[] | null;
  /** 拒绝文案中展示的允许范围 */
  allowedErrorText: string;
  /** 提示词中展示的允许范围 */
  allowedPromptText?: string;
}

/**
 * 解析派生允许名单
 *
 * 口径：`false` → 禁止；`true` / 缺省 → 不限；字符串 → 逗号分隔的允许名单
 * （空名单视为禁止）。
 *
 * @param parentSpawns 父代理的派生声明
 * @returns 允许名单
 */
export function resolveSpawnPolicy(
  parentSpawns: string | boolean | null | undefined,
): ResolvedSpawnPolicy {
  let normalized: string;
  if (parentSpawns === false) {
    normalized = '';
  } else if (parentSpawns === true || parentSpawns === null || parentSpawns === undefined) {
    normalized = '*';
  } else {
    normalized = parentSpawns.trim();
  }

  if (normalized === '*') {
    return {
      enabled: true,
      defaultAgent: DEFAULT_SPAWN_AGENT,
      allowedAgents: null,
      allowedErrorText: '*',
    };
  }

  const allowedAgents = normalized
    .split(',')
    .map((agent) => agent.trim())
    .filter(Boolean);
  if (allowedAgents.length === 0) {
    return {
      enabled: false,
      defaultAgent: DEFAULT_SPAWN_AGENT,
      allowedAgents,
      allowedErrorText: 'none (spawns disabled for this agent)',
    };
  }

  return {
    enabled: true,
    defaultAgent: allowedAgents[0] ?? DEFAULT_SPAWN_AGENT,
    allowedAgents,
    allowedErrorText: allowedAgents.join(','),
    allowedPromptText: allowedAgents.map((agent) => `\`${agent}\``).join(', '),
  };
}

/**
 * 判定 scout 子代理是否可派生
 *
 * @param disabledAgents 被禁用的子代理名单
 * @param spawns 派生声明
 * @returns 是否可派生
 */
export function isScoutSpawnable(
  disabledAgents: readonly string[] | undefined,
  spawns: string | boolean | null | undefined,
): boolean {
  if (disabledAgents?.includes('scout')) {
    return false;
  }
  const policy = resolveSpawnPolicy(spawns);
  if (!policy.enabled) {
    return false;
  }
  return policy.allowedAgents === null || policy.allowedAgents.includes('scout');
}

// ─── 递归深度与自递归防护 ───

/** 派生拒绝原因码 */
export type SpawnDenialReason = 'depth-exceeded' | 'self-recursion' | 'allowlist-denied';

/** 派生血缘条目（祖先代理 id 与类型/名称） */
export interface SpawnLineageEntry {
  /** 祖先代理任务 id（同 agent 递归判定） */
  agentId?: string;
  /** 祖先代理类型/名称（同类型递归判定） */
  agentType?: string;
}

/** 递归派生拒绝决策 */
export interface SpawnDenialDecision {
  /** 是否拒绝派生 */
  denied: boolean;
  /** 拒绝原因码（允许派生时为 undefined） */
  reason?: SpawnDenialReason;
  /** 人类可读说明（允许派生时为 undefined） */
  explanation?: string;
}

/** 血缘回溯节点最小形状 */
export interface SpawnLineageNode {
  /** 代理任务 id */
  id: string;
  /** 代理类型/名称 */
  subagentType?: string;
  /** 派发该任务的父代理 id（顶层会话缺省） */
  spawnerAgentId?: string;
}

/** 递归派生拒绝输入 */
export interface SpawnDenialInput {
  /** 请求派生的子代理名 */
  agent: string;
  /** 请求派生的代理任务 id（用于同 agent 递归判定；缺省不判定） */
  agentId?: string;
  /** 当前父代理名（用于自递归阻断；缺省不阻断） */
  parentAgent?: string;
  /** 祖先代理链（父代理自身在首位，由近及远；用于跨层同类型递归判定） */
  ancestorLineage?: readonly SpawnLineageEntry[];
  /** 当前派生深度 */
  depth: number;
  /** 最大递归深度（小于 0 表示不限） */
  maxRecursionDepth: number;
  /** 父代理的派生声明（缺省视为不限制） */
  spawns: string | boolean | null | undefined;
}

/** 子代理名归一化：去首尾空白、转小写、空白与下划线统一为连字符 */
function normalizeAgentKey(value: string): string {
  return value.trim().toLowerCase().replace(/[\s_]+/g, '-');
}

/**
 * 从父代理任务沿 spawnerAgentId 向上回溯祖先链（父代理自身在首位，由近及远）。
 * 复用任务数据模型已有字段，无需额外持久化；遇到环路时提前终止。
 * @param parent 当前父代理任务
 * @param resolve 按任务 id 读取任务
 * @returns 祖先链（同类型/同 agent 递归判定数据源）
 */
export function collectSpawnLineage(
  parent: SpawnLineageNode | undefined,
  resolve: (agentId: string) => SpawnLineageNode | undefined,
): SpawnLineageEntry[] {
  /** 祖先链结果 */
  const lineage: SpawnLineageEntry[] = [];
  /** 已访问任务 id（环路防护） */
  const visited = new Set<string>();
  /** 当前回溯节点 */
  let current: SpawnLineageNode | undefined = parent;
  while (current && !visited.has(current.id)) {
    visited.add(current.id);
    /** 当前节点类型/名称 */
    const agentType = current.subagentType?.trim();
    lineage.push({
      agentId: current.id,
      ...(agentType ? { agentType } : {}),
    });
    /** 上一层父代理 id */
    const nextId = current.spawnerAgentId?.trim();
    current = nextId ? resolve(nextId) : undefined;
  }
  return lineage;
}

/**
 * 从祖先链中查找与请求代理冲突的条目（同类型或同 agent id）。
 * @param input 递归派生拒绝输入
 * @param requestedKey 已归一化的请求代理名
 * @returns 命中的祖先条目；未命中时 undefined
 */
function findRecursiveLineageEntry(
  input: SpawnDenialInput,
  requestedKey: string,
): SpawnLineageEntry | undefined {
  /** 请求代理任务 id（缺省不参与同 agent 判定） */
  const requestedId = input.agentId?.trim();
  return input.ancestorLineage?.find((entry) => {
    /** 祖先代理类型/名称 */
    const ancestorType = entry.agentType?.trim();
    if (ancestorType && normalizeAgentKey(ancestorType) === requestedKey) {
      return true;
    }
    /** 祖先代理任务 id */
    const ancestorId = entry.agentId?.trim();
    return Boolean(requestedId && ancestorId && ancestorId === requestedId);
  });
}

/**
 * 判定给定深度是否仍可继续派生。
 * @param maxRecursionDepth 最大递归深度（小于 0 表示不限）
 * @param taskDepth 当前派生深度
 * @returns 是否可继续派生
 */
export function canSpawnAtDepth(maxRecursionDepth: number, taskDepth: number): boolean {
  return maxRecursionDepth < 0 || taskDepth < maxRecursionDepth;
}

/**
 * 计算一次派生被拒绝的决策；允许派生时 denied 为 false。
 * 依次判定深度上限、父代理/祖先链自递归阻断与允许名单。
 * @param input 递归派生拒绝输入
 * @returns 拒绝决策（含原因码与说明）
 */
export function resolveSpawnDenial(input: SpawnDenialInput): SpawnDenialDecision {
  /** 归一化后的当前深度 */
  const depth =
    Number.isFinite(input.depth) && input.depth > 0 ? Math.trunc(input.depth) : 0;
  /** 归一化后的最大递归深度 */
  const maxRecursionDepth = Number.isFinite(input.maxRecursionDepth)
    ? Math.trunc(input.maxRecursionDepth)
    : 0;
  if (!canSpawnAtDepth(maxRecursionDepth, depth)) {
    return {
      denied: true,
      reason: 'depth-exceeded',
      explanation: `无法在深度 ${depth} 继续派生子代理；最大递归深度为 ${maxRecursionDepth}。`,
    };
  }
  /** 已归一化的请求代理名 */
  const requestedKey = normalizeAgentKey(input.agent);
  /** 用于自递归比对的父代理名 */
  const blockedAgent = input.parentAgent?.trim();
  if (blockedAgent && normalizeAgentKey(blockedAgent) === requestedKey) {
    return {
      denied: true,
      reason: 'self-recursion',
      explanation: `无法从 ${blockedAgent} 自身派生同类型子代理（递归防护，self-recursion）；请改用其他子代理类型。`,
    };
  }
  /** 祖先链中命中的同类型/同 agent 条目 */
  const recursiveAncestor = findRecursiveLineageEntry(input, requestedKey);
  if (recursiveAncestor) {
    /** 冲突祖先展示名（优先类型，回退任务 id） */
    const ancestorLabel =
      recursiveAncestor.agentType?.trim() || recursiveAncestor.agentId?.trim() || '祖先代理';
    return {
      denied: true,
      reason: 'self-recursion',
      explanation: `无法派生子代理 '${input.agent}'（self-recursion）：祖先链中已存在同类型/同 agent 的 ${ancestorLabel}，禁止自递归；请改用其他子代理类型。`,
    };
  }
  const policy = resolveSpawnPolicy(input.spawns);
  const allowed =
    policy.allowedAgents === null ||
    policy.allowedAgents.some(
      (allowedAgent) => normalizeAgentKey(allowedAgent) === requestedKey,
    );
  if (!policy.enabled || !allowed) {
    return {
      denied: true,
      reason: 'allowlist-denied',
      explanation: `无法派生 '${input.agent}'；允许范围：${policy.allowedErrorText}。`,
    };
  }
  return { denied: false };
}

/**
 * 计算一次派生被拒绝的原因；允许派生时返回 undefined。
 * 依次判定深度上限、父代理/祖先链自递归阻断与允许名单。
 * @param input 递归派生拒绝输入
 * @returns 拒绝说明；允许派生时 undefined
 */
export function spawnDenial(input: SpawnDenialInput): string | undefined {
  return resolveSpawnDenial(input).explanation;
}
