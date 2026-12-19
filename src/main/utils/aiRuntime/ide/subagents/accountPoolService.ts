/**
 * accountPoolService — 子代理账户池接线（设置读取、校验、配额租约、统计）
 *
 * 与纯核心分工：
 * - accountPoolCore 负责池语义（解析/选择/上限/统计）；
 * - 本模块负责设置来源、已知账户校验、运行时单例与任务生命周期租约。
 *
 * 未配置池时 prepare 返回 none，调用方完全走原路径（零变化）。
 */

import { aiLogger } from '../../../logger';
import { readIdeYunaAgentSettings } from '../chat/ideYunaSettingsStore';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import {
  createAccountPoolRuntime,
  isAccountPoolAuthFailureStatus,
  parseAccountPoolsSettings,
  resolveSubagentAccountPool,
  type AccountPoolCandidate,
  type AccountPoolDefinition,
  type AccountPoolRuntime,
  type AccountPoolRuntimeStats,
  type AccountPoolSelection,
  type AccountPoolsSettings,
  type ResolvedSubagentAccountPool,
} from '../../core/accountPoolCore';
// info 健康度与鉴权池冷却同口径：账户成功/失败记录由 authPoolCore 维护，选择时读取
import { createAuthPool, type AuthPool } from '../../core/authPoolCore';

/** 池配额租约开启等待上限（毫秒；超时回退主池并记录告警） */
const POOL_WAIT_TIMEOUT_MS = 15_000;

/** 账户列表缓存有效期（毫秒；避免每次派发全量读取 provider 账户） */
const ACCOUNT_CACHE_TTL_MS = 30_000;

/** 运行时单例 */
let runtimeSingleton: AccountPoolRuntime | undefined;

/** 账户健康池（与选择逻辑共享冷却状态） */
let healthPoolSingleton: AuthPool | undefined;

/** 账户列表缓存 */
let accountCache: { at: number; accounts: AccountPoolCandidate[] } | undefined;

/** 不可在轮内等待恢复的排队原因（会话上限/无账户需立即回落主池） */
const NON_RETRYABLE_REASONS = new Set(['per-session', 'no-accounts']);

/** 按厂商过滤候选账户（未指定厂商时保持原候选） */
function filterCandidatesByVendor(
  candidates: readonly AccountPoolCandidate[],
  vendorId: string | undefined,
): AccountPoolCandidate[] {
  const targetVendor = vendorId?.trim();
  if (!targetVendor) {
    return [...candidates];
  }
  return candidates.filter((candidate) => candidate.vendorId === targetVendor);
}

/** 获取账户池运行时（单例） */
export function getAccountPoolRuntime(): AccountPoolRuntime {
  if (!runtimeSingleton) {
    runtimeSingleton = createAccountPoolRuntime();
  }
  return runtimeSingleton;
}

/** 获取账户健康池（单例；与鉴权池同语义的冷却记录） */
function getHealthPool(): AuthPool {
  if (!healthPoolSingleton) {
    healthPoolSingleton = createAuthPool();
  }
  return healthPoolSingleton;
}

/** 记录账户请求成功（真实请求成功后调用；租约阶段不调用，避免恢复刚冷却的账户） */
export function noteAccountPoolSuccess(accountId: string): void {
  getHealthPool().markSuccess(accountId);
}

/** 记录账户鉴权失败（401/403/429 等调用方检测到后调用；进入冷却） */
export function noteAccountPoolAuthFailure(accountId: string): void {
  getHealthPool().markFailure(accountId);
}

/** 清空运行时状态（测试/设置重置） */
export function resetAccountPoolRuntime(): void {
  runtimeSingleton?.clear();
  runtimeSingleton = undefined;
  healthPoolSingleton?.clear();
  healthPoolSingleton = undefined;
  accountCache = undefined;
}

/** 读取池设置（未配置返回空设置；格式错误返回明确错误） */
export function readAccountPoolsSettings():
  | { ok: true; settings: AccountPoolsSettings }
  | { ok: false; errors: string[] } {
  const raw = readIdeYunaAgentSettings().accountPools;
  const parsed = parseAccountPoolsSettings(raw);
  return parsed.ok ? { ok: true, settings: parsed.settings } : { ok: false, errors: parsed.errors };
}

/** 读取已知账户（带短缓存；读取失败返回空数组并告警） */
async function loadKnownAccounts(force = false): Promise<AccountPoolCandidate[]> {
  const now = Date.now();
  if (!force && accountCache && now - accountCache.at < ACCOUNT_CACHE_TTL_MS) {
    return accountCache.accounts;
  }
  try {
    const accounts = await getProviderService().listAccounts();
    const candidates = accounts.map((account) => ({
      id: account.id,
      enabled: account.enabled !== false,
      vendorId: account.vendorId,
    }));
    accountCache = { at: now, accounts: candidates };
    return candidates;
  } catch (error) {
    aiLogger.warn(
      `[account-pool] 账户列表读取失败，池校验跳过存在性检查: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return [];
  }
}

/** 子代理池准备结论 */
export interface PreparedSubagentAccountPool {
  /** none = 未配置池（零变化）；invalid = 配置错误（拒绝派发）；ready = 可租用 */
  status: 'none' | 'invalid' | 'ready';
  /** 配置错误说明 */
  error?: string;
  /** 解析结论（ready） */
  resolution?: ResolvedSubagentAccountPool;
  /** 候选账户（ready） */
  candidates?: AccountPoolCandidate[];
  /** 设置在 ready 时的快照（回退池定义用） */
  settings?: AccountPoolsSettings;
}

/**
 * 准备子代理账户池：读取设置 → 严格校验（未知池/未知账户拒绝）→ 解析生效池。
 * 读取失败与未配置都返回 none（不影响派发），仅显式配置错误返回 invalid。
 *
 * 账户池为全局设置（账号/凭据不按工作区分叉），workspace 覆盖层不参与选择；这是有意设计，
 * 避免同一账户在不同项目下出现不一致的配额/冷却语义。
 */
export async function prepareSubagentAccountPool(input: {
  subagentName: string;
  explicitPoolId?: string | null;
  inheritedPoolId?: string;
}): Promise<PreparedSubagentAccountPool> {
  // info 原始值只读一次：格式错误直接拒绝，未配置直接零变化
  const raw = readIdeYunaAgentSettings().accountPools;
  const read = parseAccountPoolsSettings(raw);
  if (!read.ok) {
    return { status: 'invalid', error: read.errors.join('；') };
  }
  if (Object.keys(read.settings.pools).length === 0) {
    return { status: 'none' };
  }
  const accounts = await loadKnownAccounts();
  // info 已知账户集合可用时严格校验；读取失败（空列表）跳过存在性检查，仅保留池引用校验
  const strict = accounts.length > 0
    ? parseAccountPoolsSettings(raw, {
        knownAccountIds: new Set(accounts.map((account) => account.id)),
      })
    : undefined;
  if (strict && !strict.ok) {
    return { status: 'invalid', error: strict.errors.join('；') };
  }
  const settings = strict?.ok ? strict.settings : read.settings;
  const resolution = resolveSubagentAccountPool({
    subagentName: input.subagentName,
    explicitPoolId: input.explicitPoolId,
    inheritedPoolId: input.inheritedPoolId,
    settings,
  });
  if (resolution.mode === 'unknown') {
    return { status: 'invalid', error: resolution.error ?? '未知账户池' };
  }
  if (!resolution.definition) {
    return { status: 'none' };
  }
  return { status: 'ready', resolution, candidates: accounts, settings };
}

/** 任务租约记录 */
interface TaskPoolLease {
  /** 池 id */
  poolId: string;
  /** 账户 id */
  accountId: string;
  /** 会话 id */
  sessionId?: string;
  /** 生效池定义（鉴权失败后按同池切换账户） */
  definition?: AccountPoolDefinition;
  /** 候选账户快照（切换复用，避免重新读取 provider） */
  candidates?: readonly AccountPoolCandidate[];
  /** 设置快照（回退池解析） */
  settings?: AccountPoolsSettings;
}

/** 任务 id → 池租约 */
const taskLeases = new Map<string, TaskPoolLease>();

/** 任务 id → 正在排队占用池配额（覆盖 maxConcurrent/maxPerMinute 等待窗口） */
const pendingPoolLeases = new Set<string>();

/** 任务 id → 等待窗口内已被释放（登记租约前据此归还配额） */
const settledPoolLeases = new Set<string>();

/** 等待一段时间（可被 signal 中止的简单 sleep） */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, Math.max(1, ms));
    timer.unref?.();
  });
}

/** 池租约结论 */
export interface SubagentAccountPoolLease {
  /** none = 未配置池；leased = 已占用；fallback-main = 排队超时回落主池 */
  status: 'none' | 'leased' | 'fallback-main';
  /** 生效池 id */
  poolId?: string;
  /** 账户 id */
  accountId?: string;
  /** 选择说明 */
  message?: string;
  /** 回退原因（fallback-main） */
  reason?: string;
}

/** 读取回退池定义（缺省池；与目标池相同则不回退） */
function fallbackOf(
  settings: AccountPoolsSettings | undefined,
  poolId: string,
): { id?: string; definition?: AccountPoolDefinition } {
  const defaultId = settings?.defaultPoolId;
  if (!defaultId || defaultId === poolId) {
    return {};
  }
  // info 仅按自有属性取缺省池，避免 toString 等继承键被误判为已配置池
  const definition =
    settings && Object.hasOwn(settings.pools, defaultId) ? settings.pools[defaultId] : undefined;
  return definition ? { id: defaultId, definition } : {};
}

/**
 * 为任务占用池配额（命中上限先回退缺省池，仍不可用则短等待，超时回落主池）。
 * 未知池与配置错误已在 prepare 阶段拒绝，此处不再产生 invalid。
 */
export async function leaseSubagentAccountPool(input: {
  taskId: string;
  sessionId?: string;
  prepared: PreparedSubagentAccountPool;
  /** 子代理实际模型厂商（提供时只选同厂商账户，避免先占配额后告警） */
  vendorId?: string;
}): Promise<SubagentAccountPoolLease> {
  const prepared = input.prepared;
  if (prepared.status !== 'ready' || !prepared.resolution?.definition) {
    return { status: 'none' };
  }
  const runtime = getAccountPoolRuntime();
  const definition = prepared.resolution.definition;
  const allCandidates = prepared.candidates ?? [];
  // info 账户列表不可用：无法做池内选择，直接回落主池（不空等）
  if (allCandidates.length === 0) {
    return { status: 'fallback-main', poolId: definition.id, reason: '账户列表不可用' };
  }
  const candidates = filterCandidatesByVendor(allCandidates, input.vendorId);
  // info 池内没有当前模型厂商的账户：不占用任何配额，直接回落主池并说明原因
  if (candidates.length === 0) {
    aiLogger.warn(
      `[account-pool] 任务 ${input.taskId} 池 ${definition.id} 无厂商 ${input.vendorId} 的账户，回落主池`,
    );
    return {
      status: 'fallback-main',
      poolId: definition.id,
      reason: `池内无厂商 ${input.vendorId ?? ''} 的账户`,
    };
  }
  const fallback = fallbackOf(prepared.settings, definition.id);
  const deadline = Date.now() + POOL_WAIT_TIMEOUT_MS;
  pendingPoolLeases.add(input.taskId);
  settledPoolLeases.delete(input.taskId);
  try {
    for (;;) {
      // info 等待期间任务已结束：不占用配额、不登记租约，直接回落主池
      if (settledPoolLeases.has(input.taskId)) {
        aiLogger.info(`[account-pool] 任务 ${input.taskId} 在配额等待期间结束，跳过租约登记`);
        return { status: 'fallback-main', poolId: definition.id, reason: '任务已结束' };
      }
      const selection: AccountPoolSelection = runtime.acquire({
        poolId: definition.id,
        definition,
        candidates,
        sessionId: input.sessionId,
        // info 冷却状态与鉴权池联动：冷却中的账户不参与选择
        healthOf: (accountId) => getHealthPool().health(accountId),
        ...(fallback.id ? { fallbackPoolId: fallback.id } : {}),
        ...(fallback.definition ? { fallbackDefinition: fallback.definition } : {}),
      });
      if (
        (selection.status === 'selected' || selection.status === 'fallback') &&
        selection.accountId
      ) {
        // info 登记前复核：等待窗口内已结束的任务必须立即归还刚占用的配额
        if (settledPoolLeases.has(input.taskId)) {
          runtime.release({
            poolId: selection.poolId,
            accountId: selection.accountId,
            ...(input.sessionId ? { sessionId: input.sessionId } : {}),
          });
          aiLogger.info(`[account-pool] 任务 ${input.taskId} 在配额等待期间结束，立即归还配额`);
          return { status: 'fallback-main', poolId: definition.id, reason: '任务已结束' };
        }
        // info 回退到缺省池时必须记录缺省池定义，后续同池切换才不会用错上限
        const effectiveDefinition =
          selection.poolId === fallback.id && fallback.definition
            ? fallback.definition
            : definition;
        taskLeases.set(input.taskId, {
          poolId: selection.poolId,
          accountId: selection.accountId,
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
          definition: effectiveDefinition,
          candidates,
          ...(prepared.settings ? { settings: prepared.settings } : {}),
        });
        // info 租约阶段不清冷却/失败计数；成功标记只在真实请求成功路径上报
        if (selection.status === 'fallback') {
          aiLogger.info(`[account-pool] ${selection.message}`);
        }
        return {
          status: 'leased',
          poolId: selection.poolId,
          accountId: selection.accountId,
          message: selection.message,
        };
      }
      // info 会话上限/无账户在轮内不会恢复，立即回落主池（不空等 15s）
      if (selection.status === 'unavailable' || NON_RETRYABLE_REASONS.has(selection.reason ?? '')) {
        aiLogger.warn(
          `[account-pool] 任务 ${input.taskId} 池 ${definition.id} 不可排队（${selection.reason ?? 'unavailable'}），立即回落主池: ${selection.message}`,
        );
        return { status: 'fallback-main', poolId: definition.id, reason: selection.message };
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) {
        aiLogger.warn(
          `[account-pool] 任务 ${input.taskId} 等待配额超时，回落主池: ${selection.message}`,
        );
        return { status: 'fallback-main', poolId: definition.id, reason: selection.message };
      }
      await sleep(Math.min(remaining, selection.retryAfterMs ?? 1_000));
    }
  } finally {
    pendingPoolLeases.delete(input.taskId);
    settledPoolLeases.delete(input.taskId);
  }
}

/** 释放任务池配额（幂等；终态回调调用） */
export function releaseSubagentAccountPool(taskId: string): void {
  // info 覆盖等待窗口：租约尚未登记时先打墓碑，排队返回后据此归还配额
  if (pendingPoolLeases.has(taskId)) {
    settledPoolLeases.add(taskId);
  }
  const lease = taskLeases.get(taskId);
  if (!lease) {
    return;
  }
  taskLeases.delete(taskId);
  getAccountPoolRuntime().release(lease);
}

/** 任务当前池归属（观测；不暴露内部快照引用） */
export function getSubagentAccountPoolLease(taskId: string): TaskPoolLease | undefined {
  const lease = taskLeases.get(taskId);
  if (!lease) {
    return undefined;
  }
  return {
    poolId: lease.poolId,
    accountId: lease.accountId,
    ...(lease.sessionId ? { sessionId: lease.sessionId } : {}),
  };
}

/**
 * 同池切换账户（鉴权失败后调用）：排除失败账户重新占用，原租约释放。
 * 无法映射到池租约或池内无其他账户时安全跳过并记 debug。
 */
export function rotateSubagentAccountPoolAccount(input: {
  /** 任务 id */
  taskId: string;
  /** 失败账户 id（必须来自池选择结果） */
  failedAccountId: string;
  /** 当前模型厂商（提供时只在同厂商账户间切换） */
  vendorId?: string;
}): SubagentAccountPoolLease | undefined {
  const lease = taskLeases.get(input.taskId);
  if (!lease) {
    aiLogger.debug(`[account-pool] 任务 ${input.taskId} 无池租约，跳过账户切换`);
    return undefined;
  }
  if (lease.accountId !== input.failedAccountId) {
    aiLogger.debug(
      `[account-pool] 任务 ${input.taskId} 当前账户 ${lease.accountId} 与失败账户 ${input.failedAccountId} 不一致，跳过切换`,
    );
    return undefined;
  }
  if (!lease.definition || !lease.candidates || lease.candidates.length === 0) {
    aiLogger.debug(`[account-pool] 任务 ${input.taskId} 缺少池定义或候选账户，跳过账户切换`);
    return undefined;
  }
  const candidates = filterCandidatesByVendor(lease.candidates, input.vendorId);
  // info 没有同厂商候选时不释放租约、不占用配额，保持原账户等待下一次真实请求
  if (candidates.length === 0) {
    aiLogger.warn(
      `[account-pool] 任务 ${input.taskId} 池内无厂商 ${input.vendorId ?? ''} 的其他账户，保持 ${lease.accountId}`,
    );
    return undefined;
  }
  const runtime = getAccountPoolRuntime();
  const fallback = fallbackOf(lease.settings, lease.poolId);
  const acquireInput = {
    poolId: lease.poolId,
    definition: lease.definition,
    candidates,
    ...(lease.sessionId ? { sessionId: lease.sessionId } : {}),
    healthOf: (accountId: string) => getHealthPool().health(accountId),
    ...(fallback.id ? { fallbackPoolId: fallback.id } : {}),
    ...(fallback.definition ? { fallbackDefinition: fallback.definition } : {}),
  };
  // info 先释放旧租约再占用新账户：并发上限=1 时仅释放后切换才不会被本任务自身配额挡住
  runtime.release(lease);
  const acquired = runtime.acquire({
    ...acquireInput,
    excludeAccountIds: [input.failedAccountId],
  });
  if (
    (acquired.status === 'selected' || acquired.status === 'fallback') &&
    acquired.accountId &&
    acquired.accountId !== input.failedAccountId
  ) {
    // info 回退到缺省池时同步替换池定义，避免后续轮次沿用目标池上限
    const effectiveDefinition =
      acquired.poolId === fallback.id && fallback.definition
        ? fallback.definition
        : lease.definition;
    taskLeases.set(input.taskId, {
      ...lease,
      poolId: acquired.poolId,
      accountId: acquired.accountId,
      definition: effectiveDefinition,
      candidates,
    });
    aiLogger.warn(
      `[account-pool] 任务 ${input.taskId} 鉴权失败后切换账户 ${input.failedAccountId} → ${acquired.accountId}（池 ${acquired.poolId}）`,
    );
    return {
      status: 'leased',
      poolId: acquired.poolId,
      accountId: acquired.accountId,
      message: acquired.message,
    };
  }
  // info 无其他可用账户：尝试恢复原租约（失败账户已冷却，可能降级回原账户），避免配额占用丢失
  const restored = runtime.acquire(acquireInput);
  if (
    (restored.status === 'selected' || restored.status === 'fallback') &&
    restored.accountId
  ) {
    const restoredDefinition =
      restored.poolId === fallback.id && fallback.definition
        ? fallback.definition
        : lease.definition;
    taskLeases.set(input.taskId, {
      ...lease,
      poolId: restored.poolId,
      accountId: restored.accountId,
      definition: restoredDefinition,
      candidates,
    });
    aiLogger.debug(
      `[account-pool] 任务 ${input.taskId} 无其他可用账户，保持租约 ${restored.accountId}（${acquired.message}）`,
    );
    return undefined;
  }
  taskLeases.delete(input.taskId);
  aiLogger.debug(
    `[account-pool] 任务 ${input.taskId} 无其他可用账户且无法恢复租约（${acquired.message}）`,
  );
  return undefined;
}

/**
 * 回填子代理账户池鉴权失败：仅 401/403/429 生效，账户 id 取自池租约；
 * 冷却记录后尝试同池切换到其他账户供下一次请求使用。
 */
export function handleSubagentAccountPoolAuthFailure(input: {
  /** 任务 id */
  taskId: string;
  /** 分类后的 HTTP 状态码 */
  statusCode?: number;
  /** 当前模型厂商（提供时只在同厂商账户间切换） */
  vendorId?: string;
}): SubagentAccountPoolLease | undefined {
  const lease = taskLeases.get(input.taskId);
  if (!lease) {
    aiLogger.debug(`[account-pool] 任务 ${input.taskId} 无池租约，跳过鉴权失败回填`);
    return undefined;
  }
  if (!isAccountPoolAuthFailureStatus(input.statusCode)) {
    return undefined;
  }
  noteAccountPoolAuthFailure(lease.accountId);
  aiLogger.warn(
    `[account-pool] 任务 ${input.taskId} 账户 ${lease.accountId} 鉴权失败（HTTP ${input.statusCode ?? 'unknown'}），进入冷却`,
  );
  return rotateSubagentAccountPoolAccount({
    taskId: input.taskId,
    failedAccountId: lease.accountId,
    ...(input.vendorId ? { vendorId: input.vendorId } : {}),
  });
}

/** 全部池运行时统计（RPC 查询） */
export function getAccountPoolsSnapshot(): {
  pools: AccountPoolRuntimeStats[];
  leases: number;
} {
  const read = readAccountPoolsSettings();
  const settings = read.ok ? read.settings : { pools: {}, subagentPools: {} };
  const runtime = getAccountPoolRuntime();
  return {
    pools: Object.keys(settings.pools).map((poolId) => runtime.stats(poolId)),
    leases: taskLeases.size,
  };
}
