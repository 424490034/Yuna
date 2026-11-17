/**
 * accountPoolCore — 子代理账户池（命名池、上限、健康度选择、运行时统计）
 *
 * 口径：
 * - 池 = 命名账户集合 + 上限（并发 / 每分钟 / 每会话；0 表示不限）；
 * - 选择顺序：池内账户 → 健康度过滤（冷却/禁用不选）→ 负载最低优先；
 * - 命中上限：可回退下一池/主池，不可回退则排队并给出等待时间；
 * - 未配置任何池时零变化（不改变现有全局轮转与白名单语义）；
 * - 未知池 / 未知账户在解析阶段拒绝，不做静默降级。
 *
 * 纯逻辑层：不读设置、不访问磁盘、不依赖具体 provider，便于单测与 worker 复用。
 */

import {
  findAccountPoolMapping,
  isSafeAccountPoolKey,
  normalizeAccountPoolAgentName,
} from '../../../../shared/ide/accountPoolName';

/** 判定状态码是否属于账户池鉴权失败（401/403 认证墙、429 限流墙） */
export function isAccountPoolAuthFailureStatus(status: number | undefined): boolean {
  return status === 401 || status === 403 || status === 429;
}

/** 池上限（0 = 不限） */
export interface AccountPoolLimits {
  /** 并发上限（池内同时在用账户数） */
  maxConcurrent: number;
  /** 每分钟使用次数上限（滑窗 60 秒） */
  maxPerMinute: number;
  /** 每会话累计使用次数上限 */
  maxPerSession: number;
}

/** 命名池定义 */
export interface AccountPoolDefinition {
  /** 池 id（配置键） */
  id: string;
  /** 展示名（缺省回退 id） */
  label: string;
  /** 池内账户 id（去重保序） */
  accounts: string[];
  /** 上限 */
  limits: AccountPoolLimits;
}

/** 账户池设置（`agent.accountPools`） */
export interface AccountPoolsSettings {
  /** 命名池（空对象 = 未配置） */
  pools: Record<string, AccountPoolDefinition>;
  /** 缺省池（子代理未指定且未继承时使用） */
  defaultPoolId?: string;
  /** 子代理名 → 池 id（`inherit` 表示继承主会话） */
  subagentPools: Record<string, string>;
}

/** 解析结论 */
export type AccountPoolsValidation =
  | {
      /** 解析成功 */
      ok: true;
      /** 归一化设置 */
      settings: AccountPoolsSettings;
      /** 非致命提示（未提供已知账户集合时跳过存在性校验等） */
      warnings: string[];
    }
  | {
      /** 解析失败 */
      ok: false;
      /** 拒绝原因（逐条） */
      errors: string[];
    };

/** 解析选项 */
export interface ParseAccountPoolsOptions {
  /** 已知账户 id 集合；提供时池内未知账户直接拒绝，缺省跳过存在性校验 */
  knownAccountIds?: ReadonlySet<string>;
}

/** 账户池模式 */
export type AccountPoolResolveMode = 'explicit' | 'inherit' | 'default' | 'none' | 'unknown';

/** 子代理池解析结论 */
export interface ResolvedSubagentAccountPool {
  /** 解析模式 */
  mode: AccountPoolResolveMode;
  /** 生效池 id */
  poolId?: string;
  /** 生效池定义 */
  definition?: AccountPoolDefinition;
  /** 未知池说明（mode=unknown） */
  error?: string;
}

/** 健康记录最小面（与 authPoolCore.AuthHealthRecord 结构兼容） */
export interface AccountPoolHealth {
  /** 连续失败次数 */
  failures: number;
  /** 冷却截止时间 */
  cooldownUntil: number;
}

/** 池内账户候选 */
export interface AccountPoolCandidate {
  /** 账户 id */
  id: string;
  /** 是否启用（false 不参与选择） */
  enabled?: boolean;
  /** 账户所属厂商（跨厂商选择前用于过滤） */
  vendorId?: string;
}

/** 选择失败原因 */
export type AccountPoolLimitReason =
  | 'concurrent'
  | 'per-minute'
  | 'per-session'
  | 'all-cooling'
  | 'no-accounts';

/** 选择结论 */
export interface AccountPoolSelection {
  /** 结论形态 */
  status: 'selected' | 'queued' | 'fallback' | 'unavailable';
  /** 生效池 id */
  poolId: string;
  /** 选中账户 id */
  accountId?: string;
  /** 选中（或回退）说明 */
  message: string;
  /** 是否降级（全部冷却时选最早解冻账户） */
  degraded: boolean;
  /** 失败/排队原因 */
  reason?: AccountPoolLimitReason;
  /** 建议重试等待毫秒（排队语义） */
  retryAfterMs?: number;
}

/** 运行时统计（单池） */
export interface AccountPoolRuntimeStats {
  /** 池 id */
  poolId: string;
  /** 当前并发占用 */
  active: number;
  /** 最近 60 秒使用次数 */
  usedThisMinute: number;
  /** 已产生用量的会话数 */
  sessions: number;
  /** 账户使用明细 */
  accounts: Array<{ accountId: string; active: number; uses: number }>;
}

/** 账户池运行时 */
export interface AccountPoolRuntime {
  /** 选择账户（不占用配额） */
  select(input: AccountPoolSelectInput): AccountPoolSelection;
  /** 选择并占用配额（失败不占用） */
  acquire(input: AccountPoolSelectInput): AccountPoolSelection;
  /** 归还配额 */
  release(input: { poolId: string; accountId: string; sessionId?: string }): void;
  /** 读取统计 */
  stats(poolId: string): AccountPoolRuntimeStats;
  /** 清空运行时状态 */
  clear(): void;
}

/** 选择输入 */
export interface AccountPoolSelectInput {
  /** 目标池 */
  poolId: string;
  /** 候选账户（通常来自 provider 配置） */
  candidates: readonly AccountPoolCandidate[];
  /** 池定义（缺省使用设置中的定义） */
  definition?: AccountPoolDefinition;
  /** 会话标识（每会话上限统计键） */
  sessionId?: string;
  /** 本轮排除账户 */
  excludeAccountIds?: readonly string[];
  /** 健康记录读取（与鉴权池冷却状态联动） */
  healthOf?: (accountId: string) => AccountPoolHealth | undefined;
  /** 命中上限时的回退池（下一池/主池） */
  fallbackPoolId?: string;
  /** 回退池定义（提供后按回退池上限复核） */
  fallbackDefinition?: AccountPoolDefinition;
}

/** 分钟滑窗（毫秒） */
const MINUTE_MS = 60_000;

/** 判断记录对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取非负整数（非法回退 0） */
function readLimit(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/** 读取字符串并去空白 */
function readText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** 归一化账户列表（去空白、去重保序、丢弃空值） */
function readAccountList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const seen = new Set<string>();
  for (const item of value) {
    const id = readText(item);
    if (id) {
      seen.add(id);
    }
  }
  return [...seen];
}

/** 池定义查找结论（未知与非法定义均带可读说明） */
interface PoolLookupResult {
  /** 合法定义 */
  definition?: AccountPoolDefinition;
  /** 未知/非法说明 */
  error?: string;
}

/** 判断池定义结构是否合法（防脏数据导致 limits 解构异常） */
function isValidPoolDefinition(value: unknown): value is AccountPoolDefinition {
  if (!isRecord(value)) {
    return false;
  }
  const limits = value.limits;
  return (
    typeof value.id === 'string' &&
    Array.isArray(value.accounts) &&
    isRecord(limits) &&
    typeof limits.maxConcurrent === 'number' &&
    typeof limits.maxPerMinute === 'number' &&
    typeof limits.maxPerSession === 'number'
  );
}

/**
 * 按自有属性查找池定义。
 * 仅认 Object.hasOwn，避免 toString/valueOf/constructor 等继承键被误判为已配置池。
 */
function lookupPoolDefinition(
  pools: Readonly<Record<string, unknown>>,
  poolId: string,
): PoolLookupResult {
  if (!Object.hasOwn(pools, poolId)) {
    return { error: `未知账户池: ${poolId}` };
  }
  const definition = pools[poolId];
  if (!isValidPoolDefinition(definition)) {
    return { error: `账户池定义非法: ${poolId}` };
  }
  return { definition };
}

/**
 * 解析账户池设置。
 * 未配置（undefined/null/{ }）返回 ok 且空池（零变化）。
 */
export function parseAccountPoolsSettings(
  raw: unknown,
  options?: ParseAccountPoolsOptions,
): AccountPoolsValidation {
  if (raw === undefined || raw === null) {
    return { ok: true, settings: { pools: {}, subagentPools: {} }, warnings: [] };
  }
  if (!isRecord(raw)) {
    return { ok: false, errors: ['agent.accountPools 必须为对象'] };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  // info 用 Map 暂存池定义，避免 __proto__ 等键改写对象原型；落盘时再安全转回普通记录
  const pools = new Map<string, AccountPoolDefinition>();
  const rawPools = raw.pools;
  if (rawPools !== undefined) {
    if (!isRecord(rawPools)) {
      return { ok: false, errors: ['agent.accountPools.pools 必须为对象'] };
    }
    for (const [poolId, value] of Object.entries(rawPools)) {
      const id = readText(poolId);
      if (!id) {
        errors.push('agent.accountPools.pools 存在空池 id');
        continue;
      }
      if (!isSafeAccountPoolKey(id)) {
        errors.push(`账户池 id 不允许使用保留键: ${id}`);
        continue;
      }
      if (!isRecord(value)) {
        errors.push(`账户池 ${id} 必须为对象`);
        continue;
      }
      const accounts = readAccountList(value.accounts);
      if (accounts.length === 0) {
        errors.push(`账户池 ${id} 未配置任何账户`);
        continue;
      }
      if (options?.knownAccountIds) {
        for (const accountId of accounts) {
          if (!options.knownAccountIds.has(accountId)) {
            errors.push(`账户池 ${id} 引用未知账户: ${accountId}`);
          }
        }
      }
      const limitsRaw = isRecord(value.limits) ? value.limits : {};
      pools.set(id, {
        id,
        label: readText(value.label) || id,
        accounts,
        limits: {
          maxConcurrent: readLimit(limitsRaw.maxConcurrent),
          maxPerMinute: readLimit(limitsRaw.maxPerMinute),
          maxPerSession: readLimit(limitsRaw.maxPerSession),
        },
      });
    }
  }
  const subagentPools: Record<string, string> = {};
  const seenAgentNames = new Set<string>();
  const rawSubagents = raw.subagentPools;
  if (rawSubagents !== undefined) {
    if (!isRecord(rawSubagents)) {
      errors.push('agent.accountPools.subagentPools 必须为对象');
    } else {
      for (const [name, poolIdRaw] of Object.entries(rawSubagents)) {
        const agentName = readText(name);
        const poolId = readText(poolIdRaw);
        if (!agentName || !poolId) {
          errors.push('agent.accountPools.subagentPools 存在空名称或空池 id');
          continue;
        }
        if (!isSafeAccountPoolKey(agentName)) {
          errors.push(`子代理名称不允许使用保留键: ${agentName}`);
          continue;
        }
        // info 写入侧按归一键去重，但保留用户输入原值用于展示
        const normalizedAgentName = normalizeAccountPoolAgentName(agentName);
        if (seenAgentNames.has(normalizedAgentName)) {
          errors.push(`子代理映射重复（忽略大小写/空格）: ${agentName}`);
          continue;
        }
        seenAgentNames.add(normalizedAgentName);
        if (poolId !== 'inherit' && !pools.has(poolId)) {
          errors.push(`子代理 ${agentName} 引用未知账户池: ${poolId}`);
          continue;
        }
        subagentPools[agentName] = poolId;
      }
    }
  }
  const defaultPoolId = readText(raw.defaultPoolId) || undefined;
  if (defaultPoolId && !pools.has(defaultPoolId)) {
    errors.push(`defaultPoolId 引用未知账户池: ${defaultPoolId}`);
  }
  if (options?.knownAccountIds === undefined) {
    warnings.push('未提供已知账户集合，跳过池内账户存在性校验');
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    settings: {
      // info fromEntries 以数据属性写入，__proto__ 等键不会改写原型
      pools: Object.fromEntries(pools),
      ...(defaultPoolId ? { defaultPoolId } : {}),
      subagentPools,
    },
    warnings,
  };
}

/**
 * 解析子代理生效账户池：
 * 显式 pool > 子代理映射 > 继承主会话 > 设置缺省池 > 无池。
 * 显式或映射引用未知池时返回 mode=unknown（调用方拒绝，不静默放宽）。
 */
export function resolveSubagentAccountPool(input: {
  /** 子代理名 */
  subagentName: string;
  /** 定义显式池（空/null 表示继承） */
  explicitPoolId?: string | null;
  /** 主会话池（继承来源） */
  inheritedPoolId?: string;
  /** 账户池设置 */
  settings: AccountPoolsSettings;
}): ResolvedSubagentAccountPool {
  const { settings } = input;
  // info 池表仅按自有属性读取，杜绝原型链继承键绕过未知池校验
  const pools = isRecord(settings.pools) ? settings.pools : {};
  const explicit = readText(input.explicitPoolId);
  const mapped = findAccountPoolMapping(settings.subagentPools, input.subagentName);
  const explicitInherit = explicit === 'inherit';
  const mappedInherit = mapped === 'inherit';
  // info 显式 inherit 优先于子代理映射：显式配置必须可达且语义明确
  const requested = explicitInherit
    ? ''
    : explicit
      ? explicit
      : mapped && !mappedInherit
        ? mapped
        : '';
  if (requested) {
    const lookup = lookupPoolDefinition(pools, requested);
    if (!lookup.definition) {
      return {
        mode: 'unknown',
        poolId: requested,
        error: lookup.error,
      };
    }
    return { mode: 'explicit', poolId: requested, definition: lookup.definition };
  }
  // info 继承主会话池：显式 inherit 与映射 inherit 共用同一解析，主会话池缺失时回落缺省池
  const inherited = readText(input.inheritedPoolId);
  const inheritedDefinition = inherited
    ? lookupPoolDefinition(pools, inherited).definition
    : undefined;
  if (inheritedDefinition) {
    return { mode: 'inherit', poolId: inherited, definition: inheritedDefinition };
  }
  const fallback = readText(settings.defaultPoolId);
  const fallbackDefinition = fallback
    ? lookupPoolDefinition(pools, fallback).definition
    : undefined;
  if (fallback && fallbackDefinition) {
    return { mode: 'default', poolId: fallback, definition: fallbackDefinition };
  }
  return { mode: 'none' };
}

/** 池运行时内部状态 */
interface PoolState {
  /** 池级并发占用 */
  active: number;
  /** 账户并发占用 */
  activeByAccount: Map<string, number>;
  /** 分钟滑窗时间戳 */
  minuteStamps: number[];
  /** 会话累计用量 */
  sessionUses: Map<string, number>;
  /** 账户累计用量 */
  accountUses: Map<string, number>;
}

/** 创建池运行时 */
export function createAccountPoolRuntime(options?: { now?: () => number }): AccountPoolRuntime {
  const now = options?.now ?? (() => Date.now());
  const pools = new Map<string, PoolState>();

  /** 读取或创建池状态 */
  const stateOf = (poolId: string): PoolState => {
    const existing = pools.get(poolId);
    if (existing) {
      return existing;
    }
    const created: PoolState = {
      active: 0,
      activeByAccount: new Map(),
      minuteStamps: [],
      sessionUses: new Map(),
      accountUses: new Map(),
    };
    pools.set(poolId, created);
    return created;
  };

  /** 清理滑窗过期时间戳 */
  const trimMinute = (state: PoolState, at: number): void => {
    const cutoff = at - MINUTE_MS;
    while (state.minuteStamps.length > 0 && state.minuteStamps[0] <= cutoff) {
      state.minuteStamps.shift();
    }
  };

  /** 账户活跃度 */
  const activeOf = (state: PoolState, accountId: string): number =>
    state.activeByAccount.get(accountId) ?? 0;

  /** 判定上限，返回首个命中的原因与等待时间 */
  const limitHit = (
    state: PoolState,
    definition: AccountPoolDefinition,
    sessionId: string | undefined,
    at: number,
  ): { reason: AccountPoolLimitReason; retryAfterMs?: number } | undefined => {
    // info 兼容运行时脏定义：limits 缺失/非法时按“不限”处理，避免解构异常中断选择
    const rawLimits: unknown = definition.limits;
    const limits = isRecord(rawLimits) ? rawLimits : {};
    const maxConcurrent = readLimit(limits.maxConcurrent);
    const maxPerMinute = readLimit(limits.maxPerMinute);
    const maxPerSession = readLimit(limits.maxPerSession);
    if (maxConcurrent > 0 && state.active >= maxConcurrent) {
      return { reason: 'concurrent' };
    }
    if (maxPerMinute > 0 && state.minuteStamps.length >= maxPerMinute) {
      const oldest = state.minuteStamps[0] ?? at;
      return { reason: 'per-minute', retryAfterMs: Math.max(1, oldest + MINUTE_MS - at) };
    }
    if (maxPerSession > 0 && sessionId) {
      const used = state.sessionUses.get(sessionId) ?? 0;
      if (used >= maxPerSession) {
        return { reason: 'per-session' };
      }
    }
    return undefined;
  };

  /** 单选一次（不占配额） */
  const selectOnce = (input: AccountPoolSelectInput): AccountPoolSelection => {
    const definition = input.definition;
    if (!definition || !isValidPoolDefinition(definition)) {
      return {
        status: 'unavailable',
        poolId: input.poolId,
        reason: 'no-accounts',
        degraded: false,
        message: `账户池 ${input.poolId} 未定义或定义非法`,
      };
    }
    const at = now();
    const state = stateOf(definition.id);
    trimMinute(state, at);
    const excluded = new Set(input.excludeAccountIds ?? []);
    const allowed = new Set(definition.accounts);
    // info 池内候选：同时满足池成员、provider 候选、未排除、启用
    const inPool = input.candidates.filter(
      (candidate) =>
        allowed.has(candidate.id) && !excluded.has(candidate.id) && candidate.enabled !== false,
    );
    if (inPool.length === 0) {
      return {
        status: 'unavailable',
        poolId: definition.id,
        reason: 'no-accounts',
        degraded: false,
        message: `账户池 ${definition.id} 无可用候选账户`,
      };
    }
    const limit = limitHit(state, definition, input.sessionId, at);
    if (limit) {
      return queueOrFallback(input, definition, limit);
    }
    // info 健康度过滤：冷却未结束的账户不参与
    const healthy = inPool.filter((candidate) => {
      const health = input.healthOf?.(candidate.id);
      return !health || health.cooldownUntil <= at;
    });
    const pool = healthy.length > 0 ? healthy : inPool;
    const degraded = healthy.length === 0;
    const ranked = [...pool].sort((left, right) => {
      const byActive = activeOf(state, left.id) - activeOf(state, right.id);
      if (byActive !== 0) {
        return byActive;
      }
      const byUses = (state.accountUses.get(left.id) ?? 0) - (state.accountUses.get(right.id) ?? 0);
      if (byUses !== 0) {
        return byUses;
      }
      const leftHealth = input.healthOf?.(left.id);
      const rightHealth = input.healthOf?.(right.id);
      return (leftHealth?.cooldownUntil ?? 0) - (rightHealth?.cooldownUntil ?? 0);
    });
    const chosen = ranked[0];
    return {
      status: 'selected',
      poolId: definition.id,
      accountId: chosen.id,
      degraded,
      message: degraded
        ? `账户池 ${definition.id} 全部冷却，降级使用 ${chosen.id}`
        : `账户池 ${definition.id} 命中健康账户 ${chosen.id}`,
    };
  };

  /** 上限命中：回退下一池，否则排队 */
  const queueOrFallback = (
    input: AccountPoolSelectInput,
    definition: AccountPoolDefinition,
    limit: { reason: AccountPoolLimitReason; retryAfterMs?: number },
  ): AccountPoolSelection => {
    if (input.fallbackPoolId && input.fallbackPoolId !== definition.id) {
      const fallback = selectOnce({
        ...input,
        poolId: input.fallbackPoolId,
        definition: input.fallbackDefinition,
        fallbackPoolId: undefined,
        fallbackDefinition: undefined,
      });
      if (fallback.status === 'selected') {
        return {
          ...fallback,
          status: 'fallback',
          message: `账户池 ${definition.id} 命中上限（${limit.reason}），回退 ${fallback.poolId} / ${fallback.accountId ?? ''}`,
          reason: limit.reason,
          ...(limit.retryAfterMs ? { retryAfterMs: limit.retryAfterMs } : {}),
        };
      }
    }
    return {
      status: 'queued',
      poolId: definition.id,
      reason: limit.reason,
      degraded: false,
      message: `账户池 ${definition.id} 命中上限（${limit.reason}），等待配额释放`,
      ...(limit.retryAfterMs ? { retryAfterMs: limit.retryAfterMs } : {}),
    };
  };

  /** 记录一次占用（原子：先判定上限再写） */
  const acquire = (input: AccountPoolSelectInput): AccountPoolSelection => {
    const selection = selectOnce(input);
    if (selection.status !== 'selected' && selection.status !== 'fallback') {
      return selection;
    }
    if (!selection.accountId) {
      return selection;
    }
    const definition = input.definition ?? undefined;
    const at = now();
    const state = stateOf(selection.poolId);
    const target =
      definition && definition.id === selection.poolId
        ? definition
        : input.fallbackDefinition && input.fallbackDefinition.id === selection.poolId
          ? input.fallbackDefinition
          : undefined;
    // info 回退到另一池时需按目标池定义复核上限（避免绕过目标池配额）
    if (target) {
      trimMinute(state, at);
      const limit = limitHit(state, target, input.sessionId, at);
      if (limit) {
        return queueOrFallback(input, target, limit);
      }
    }
    state.active += 1;
    state.activeByAccount.set(
      selection.accountId,
      activeOf(state, selection.accountId) + 1,
    );
    state.minuteStamps.push(at);
    state.accountUses.set(selection.accountId, (state.accountUses.get(selection.accountId) ?? 0) + 1);
    if (input.sessionId) {
      state.sessionUses.set(input.sessionId, (state.sessionUses.get(input.sessionId) ?? 0) + 1);
    }
    return selection;
  };

  return {
    select: selectOnce,
    acquire,
    release(input) {
      const state = pools.get(input.poolId);
      if (!state) {
        return;
      }
      state.active = Math.max(0, state.active - 1);
      const active = Math.max(0, activeOf(state, input.accountId) - 1);
      state.activeByAccount.set(input.accountId, active);
    },
    stats(poolId) {
      const state = pools.get(poolId);
      const at = now();
      if (!state) {
        return { poolId, active: 0, usedThisMinute: 0, sessions: 0, accounts: [] };
      }
      trimMinute(state, at);
      return {
        poolId,
        active: state.active,
        usedThisMinute: state.minuteStamps.length,
        sessions: state.sessionUses.size,
        accounts: [...state.accountUses.entries()].map(([accountId, uses]) => ({
          accountId,
          active: activeOf(state, accountId),
          uses,
        })),
      };
    },
    clear() {
      pools.clear();
    },
  };
}
