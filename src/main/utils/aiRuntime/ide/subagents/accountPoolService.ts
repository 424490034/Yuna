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
import { getIdeYunaSettingsStore } from '../chat/ideYunaSettingsStore';
import { getProviderService } from '../../../openclaw/services/providers/provider-service';
import {
  createAccountPoolRuntime,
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
// info 健康度与鉴权池冷却同源：账户成功/失败记录由 authPoolCore 维护，选择时读取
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

/** 记录账户鉴权成功（租约命中时调用） */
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
  const raw = getIdeYunaSettingsStore().get('agent.accountPools');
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
 */
export async function prepareSubagentAccountPool(input: {
  subagentName: string;
  explicitPoolId?: string | null;
  inheritedPoolId?: string;
}): Promise<PreparedSubagentAccountPool> {
  // info 原始值只读一次：格式错误直接拒绝，未配置直接零变化
  const raw = getIdeYunaSettingsStore().get('agent.accountPools');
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
}

/** 任务 id → 池租约 */
const taskLeases = new Map<string, TaskPoolLease>();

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
  const definition = settings?.pools[defaultId];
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
}): Promise<SubagentAccountPoolLease> {
  const prepared = input.prepared;
  if (prepared.status !== 'ready' || !prepared.resolution?.definition) {
    return { status: 'none' };
  }
  const runtime = getAccountPoolRuntime();
  const definition = prepared.resolution.definition;
  const candidates = prepared.candidates ?? [];
  // info 账户列表不可用：无法做池内选择，直接回落主池（不空等）
  if (candidates.length === 0) {
    return { status: 'fallback-main', poolId: definition.id, reason: '账户列表不可用' };
  }
  const fallback = fallbackOf(prepared.settings, definition.id);
  const deadline = Date.now() + POOL_WAIT_TIMEOUT_MS;
  for (;;) {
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
    if ((selection.status === 'selected' || selection.status === 'fallback') && selection.accountId) {
      taskLeases.set(input.taskId, {
        poolId: selection.poolId,
        accountId: selection.accountId,
        ...(input.sessionId ? { sessionId: input.sessionId } : {}),
      });
      noteAccountPoolSuccess(selection.accountId);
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
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      aiLogger.warn(
        `[account-pool] 任务 ${input.taskId} 等待配额超时，回落主池: ${selection.message}`,
      );
      return { status: 'fallback-main', poolId: definition.id, reason: selection.message };
    }
    await sleep(Math.min(remaining, selection.retryAfterMs ?? 1_000));
  }
}

/** 释放任务池配额（幂等；终态回调调用） */
export function releaseSubagentAccountPool(taskId: string): void {
  const lease = taskLeases.get(taskId);
  if (!lease) {
    return;
  }
  taskLeases.delete(taskId);
  getAccountPoolRuntime().release(lease);
}

/** 任务当前池归属（观测） */
export function getSubagentAccountPoolLease(taskId: string): TaskPoolLease | undefined {
  const lease = taskLeases.get(taskId);
  return lease ? { ...lease } : undefined;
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
