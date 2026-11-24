// info 内置 MCP 按需连接协调器（纯状态机，可独立测试）
// info 负责 idle/connecting/ready/failed 状态迁移、并发首用单飞、失败退避与强制重试

import type { McpBuiltinLazyState, McpBuiltinLazyStateInfo } from './types';

// info 单次连接结果（由调用方注入的 connect 返回）
export interface BuiltinLazyConnectOutcome {
  // info 是否连接成功
  ok: boolean;
  // info 工具数量（成功时有效）
  toolCount?: number;
  // info 失败原因
  error?: string;
}

// info 连接上下文（区分首连与失败重试）
export interface BuiltinLazyConnectContext {
  // info 是否为失败后的重试（重试需重建一次性 transport）
  retry: boolean;
}

// info 按需连接协调器依赖
export interface BuiltinLazyCoordinatorDeps {
  // info 实际连接入口（key 为内置 server id）
  connect: (
    key: string,
    context?: BuiltinLazyConnectContext,
  ) => Promise<BuiltinLazyConnectOutcome>;
  // info 当前时间（测试可注入）
  now?: () => number;
  // info 失败后的自动重试冷却时长
  failureRetryCooldownMs?: number;
}

// info 单次 ensure 结果
export interface BuiltinLazyEnsureResult extends McpBuiltinLazyStateInfo {
  // info 当前状态
  state: McpBuiltinLazyState;
}

// info 有界等待结果（不抛错，超时显式返回，调用方据 state 决策）
export interface BuiltinLazyWaitResult {
  // info 等待结果：ready 已就绪；failed 连接失败；timeout 窗口内未就绪
  state: 'ready' | 'failed' | 'timeout';
  // info 失败原因（failed 时有效）
  error?: string;
  // info 工具数量（ready 时有效）
  toolCount?: number;
}

// info ensure 可选参数
export interface BuiltinLazyEnsureOptions {
  // info 跳过失败冷却，强制重新连接
  force?: boolean;
}

// info 协调器内部状态
interface CoordinatorEntry extends McpBuiltinLazyStateInfo {
  // info 失败冷却截止时间
  retryAt?: number;
}

// info 默认失败冷却时长（30 秒，避免每轮都重复拉起失败 server）
const DEFAULT_FAILURE_RETRY_COOLDOWN_MS = 30_000;

// info 按需连接协调器
export interface BuiltinLazyCoordinator {
  // info 确保按需就绪（并发调用单飞）
  ensure: (
    key: string,
    options?: BuiltinLazyEnsureOptions,
  ) => Promise<BuiltinLazyEnsureResult>;
  // info 在超时窗口内等待就绪（超时显式返回，底层连接继续供后续调用复用）
  ensureWithin: (
    key: string,
    timeoutMs: number,
    options?: BuiltinLazyEnsureOptions,
  ) => Promise<BuiltinLazyWaitResult>;
  // info 读取单个 key 的状态
  getState: (key: string) => BuiltinLazyEnsureResult;
  // info 读取全部状态
  getAllStates: () => Record<string, BuiltinLazyEnsureResult>;
  // info 直接标记就绪（外部已完成连接时使用）
  markReady: (key: string, toolCount?: number) => void;
  // info 直接标记失败（外部连接失败时使用）
  markFailed: (key: string, error: string) => void;
  // info 重置单个 key 或全部状态
  reset: (key?: string) => void;
}

// info 创建按需连接协调器
export function createBuiltinLazyCoordinator(
  deps: BuiltinLazyCoordinatorDeps,
): BuiltinLazyCoordinator {
  const entries = new Map<string, CoordinatorEntry>();
  const inflight = new Map<string, Promise<BuiltinLazyEnsureResult>>();
  const now = deps.now ?? (() => Date.now());
  const cooldownMs = deps.failureRetryCooldownMs ?? DEFAULT_FAILURE_RETRY_COOLDOWN_MS;

  // info 读取条目，缺省视为 idle
  const readEntry = (key: string): CoordinatorEntry =>
    entries.get(key) ?? { state: 'idle' };

  // info 写入条目
  const writeEntry = (key: string, entry: CoordinatorEntry): void => {
    entries.set(key, entry);
  };

  // info 构造对外结果（剔除内部字段）
  const toResult = (entry: CoordinatorEntry): BuiltinLazyEnsureResult => ({
    state: entry.state,
    ...(entry.error ? { error: entry.error } : {}),
    ...(typeof entry.toolCount === 'number' ? { toolCount: entry.toolCount } : {}),
  });

  // info 执行一次连接并落定状态
  const run = async (
    key: string,
    context: BuiltinLazyConnectContext,
  ): Promise<BuiltinLazyEnsureResult> => {
    writeEntry(key, { state: 'connecting' });
    try {
      const outcome = await deps.connect(key, context);
      if (outcome.ok) {
        const ready: CoordinatorEntry = {
          state: 'ready',
          ...(typeof outcome.toolCount === 'number' ? { toolCount: outcome.toolCount } : {}),
        };
        writeEntry(key, ready);
        return toResult(ready);
      }
      const failed: CoordinatorEntry = {
        state: 'failed',
        error: outcome.error ?? '内置 server 连接失败',
        retryAt: now() + cooldownMs,
      };
      writeEntry(key, failed);
      return toResult(failed);
    } catch (error) {
      const failed: CoordinatorEntry = {
        state: 'failed',
        error: error instanceof Error ? error.message : String(error),
        retryAt: now() + cooldownMs,
      };
      writeEntry(key, failed);
      return toResult(failed);
    }
  };

  // info 确保就绪（并发首用单飞、失败冷却、force 强制重试）
  const ensure = async (
    key: string,
    options: BuiltinLazyEnsureOptions = {},
  ): Promise<BuiltinLazyEnsureResult> => {
    const current = readEntry(key);
    if (current.state === 'ready') {
      return toResult(current);
    }
    const pending = inflight.get(key);
    if (pending) {
      return pending;
    }
    // info 冷却期内跳过自动重试；force 允许人工/显式重试
    if (
      !options.force &&
      current.state === 'failed' &&
      typeof current.retryAt === 'number' &&
      now() < current.retryAt
    ) {
      return toResult(current);
    }
    // info 先登记状态与在途 Promise，保证并发首用只发起一次连接
    writeEntry(key, { state: 'connecting' });
    const promise = run(key, { retry: current.state === 'failed' }).finally(() => {
      inflight.delete(key);
    });
    inflight.set(key, promise);
    return promise;
  };

  // info 把 ensure 结果转换为有界等待结果
  const toWaitResult = (result: BuiltinLazyEnsureResult): BuiltinLazyWaitResult => {
    if (result.state === 'ready') {
      return {
        state: 'ready',
        ...(typeof result.toolCount === 'number' ? { toolCount: result.toolCount } : {}),
      };
    }
    return { state: 'failed', error: result.error ?? '内置 server 未就绪' };
  };

  // info 在超时窗口内等待就绪：超时不取消底层连接，单飞保留给后续调用
  const ensureWithin = async (
    key: string,
    timeoutMs: number,
    options: BuiltinLazyEnsureOptions = {},
  ): Promise<BuiltinLazyWaitResult> => {
    const awaiting = ensure(key, options);
    // info 非法或非正超时按 0 处理（已就绪立即返回，否则立即超时）
    const boundedMs = Number.isFinite(timeoutMs) ? Math.max(0, Math.floor(timeoutMs)) : 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    try {
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), boundedMs);
        timer.unref?.();
      });
      const settled = await Promise.race([awaiting, timeout]);
      if (settled !== null) {
        return toWaitResult(settled);
      }
      // info 超时仅结束本次等待，底层连接继续（单飞），后续调用可复用
      void awaiting.catch(() => undefined);
      return { state: 'timeout' };
    } finally {
      if (timer) clearTimeout(timer);
    }
  };

  return {
    ensure,
    ensureWithin,
    getState: (key) => toResult(readEntry(key)),
    getAllStates: () => {
      const result: Record<string, BuiltinLazyEnsureResult> = {};
      for (const [key, entry] of entries) {
        result[key] = toResult(entry);
      }
      return result;
    },
    markReady: (key, toolCount) => {
      writeEntry(key, {
        state: 'ready',
        ...(typeof toolCount === 'number' ? { toolCount } : {}),
      });
    },
    markFailed: (key, error) => {
      writeEntry(key, { state: 'failed', error, retryAt: now() + cooldownMs });
    },
    reset: (key) => {
      if (key === undefined) {
        entries.clear();
        return;
      }
      entries.delete(key);
    },
  };
}
