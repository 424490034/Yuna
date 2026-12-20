/**
 * subagentWorkerHost — 子代理 worker 主线程宿主（真实 node:worker_threads 接线）
 *
 * 职责：
 * - 按设置创建/复用 worker 池（默认关闭，关闭时不启动任何线程）；
 * - 将 worker 入口（生产打包产物 subagentWorkerEntry.js）拉起为 Worker；
 * - 为主线程与 worker 建立 RPC（请求/响应、流事件、取消），worker 崩溃/退出
 *   时让调用方收到明确错误；
 * - 提供 worker 侧派生决策 / 步预算计算 / 整轮执行入口，供子代理流程按需调用。
 */

import { readIdeYunaAgentSettings } from '../../chat/ideYunaSettingsStore';
import { getHostResourceFacts } from '../../hostEnvironmentSnapshot';
import {
  parseSubagentWorkerSettings,
  type SubagentWorkerSettings,
} from './subagentWorkerSettingsCore';
import {
  createSubagentWorkerPool,
  type SubagentWorkerLease,
  type SubagentWorkerPool,
  type SubagentWorkerPoolStats,
} from './subagentWorkerPoolCore';
import { isAbortLikeWorkerError } from './workerErrorCore';
import { createWorkerTurnMonitor, type WorkerTurnMonitor } from './subagentWorkerTurnMonitor';
import {
  createNodeSubagentWorkerHandle,
  SUBAGENT_WORKER_READY_TIMEOUT_MS,
  type NodeSubagentWorkerHandleOptions,
} from './subagentWorkerNodeHandle';
import {
  resolveSubagentWorkerEntryPath,
  resolveSubagentWorkerEntryPathFrom,
} from './subagentWorkerEntryPath';
import type {
  WorkerTurnEvent,
  WorkerTurnOutcome,
  WorkerTurnRequest,
  WorkerTurnToolBridge,
  WorkerTurnToolCall,
} from './subagentWorkerTurnCore';
import { waitBeforeModelCall } from '../../../core/pause/pauseBoundary';
import { aiLogger } from '../../../../logger';
import { sanitizeWorkerPayload } from './workerPayloadCore';

// info 入口路径与真实句柄拆分到独立模块，宿主只保留池与轮次编排
export { createNodeSubagentWorkerHandle, SUBAGENT_WORKER_READY_TIMEOUT_MS };
export type { NodeSubagentWorkerHandleOptions };
export { resolveSubagentWorkerEntryPath, resolveSubagentWorkerEntryPathFrom };

/** 进程级池单例 */
let poolSingleton: SubagentWorkerPool | undefined;

/** 单例对应的设置指纹（设置变更时重建池） */
let poolFingerprint = '';

/** 读取缓存的系统资源，避免并发设置读取重复查询 CPU 与内存 */
function readSystemResources(): { cpuCount: number; totalMemoryBytes: number } {
  const facts = getHostResourceFacts();
  return { cpuCount: facts.cpuLogicalCount, totalMemoryBytes: facts.totalMemoryBytes };
}

/** 读取 worker 设置（默认关闭；坏值逐项回退） */
export function readSubagentWorkerSettings(): SubagentWorkerSettings {
  const raw = readIdeYunaAgentSettings().subagentWorker;
  return parseSubagentWorkerSettings(raw, readSystemResources());
}

/**
 * 获取 worker 池（设置启用时才会真正启动线程；设置变更按指纹重建）。
 * 禁用状态下返回的池 acquire 一律 reject，调用方据此走原路径。
 */
export function getSubagentWorkerPool(): SubagentWorkerPool {
  const settings = readSubagentWorkerSettings();
  const fingerprint = `${settings.enabled}|${settings.maxWorkers}|${settings.idleTimeoutMs}`;
  if (poolSingleton && poolFingerprint === fingerprint) {
    return poolSingleton;
  }
  if (poolSingleton) {
    void poolSingleton.shutdown('设置已变更，重建 worker 池');
  }
  poolFingerprint = fingerprint;
  poolSingleton = createSubagentWorkerPool({
    settings,
    createWorker: (id) => createNodeSubagentWorkerHandle(id),
  });
  return poolSingleton;
}

/** 池统计（RPC/日志观测用；不触发建池） */
export function getSubagentWorkerPoolStats(): SubagentWorkerPoolStats {
  if (!poolSingleton) {
    const settings = readSubagentWorkerSettings();
    return {
      enabled: settings.enabled,
      workers: 0,
      busy: 0,
      idle: 0,
      queued: 0,
      created: 0,
      crashed: 0,
      shutdown: false,
      activeLeases: 0,
      queuedAcquires: 0,
      queueWaitMsTotal: 0,
      queueWaitMsMax: 0,
      leaseWaitMsTotal: 0,
      leaseWaitMsMax: 0,
      reused: 0,
      reuseRate: 0,
      idleReclaimed: 0,
      healthFailures: 0,
    };
  }
  return poolSingleton.stats();
}

/** 关闭 worker 池（进程退出/设置重建） */
export async function shutdownSubagentWorkerPool(reason?: string): Promise<void> {
  if (!poolSingleton) {
    return;
  }
  const pool = poolSingleton;
  poolSingleton = undefined;
  poolFingerprint = '';
  await pool.shutdown(reason ?? '宿主关闭');
}

/** 整轮执行入参 */
export interface RunSubagentTurnOnWorkerInput {
  /** 轮次标识 */
  turnId: string;
  /** 循环请求（模型配置随任务序列化传入 worker） */
  request: WorkerTurnRequest;
  /** 工具执行桥（模型调用在 worker 内完成） */
  bridge: WorkerTurnToolBridge;
  /** 流事件回调（按发生顺序） */
  onEvent?: (event: WorkerTurnEvent) => void;
  /** 取消信号 */
  signal?: AbortSignal;
  /** 已持有的任务租约（复用时轮末不归还，支持 keepAlive 续跑） */
  lease?: SubagentWorkerLease;
  /** 暂停门会话标识 */
  threadId?: string;
}

/** 单个轮次的宿主方法名（同一 worker 串行使用，租约内注册/注销） */
const HOST_EXECUTE_TOOL_METHOD = 'host.executeTool';
const HOST_BEFORE_MODEL_METHOD = 'host.beforeModel';

/**
 * 安全化轮次请求（structuredClone 兼容），并汇总记录被剔除字段。
 * 该步骤先于任何资源创建执行：Proxy/getter 抛异常时不会遗留定时器或监听。
 */
function sanitizeTurnRequest(request: WorkerTurnRequest): WorkerTurnRequest {
  let strippedCount = 0;
  const strippedSamples: string[] = [];
  const sanitized = sanitizeWorkerPayload(request, {
    onStripped: (field) => {
      strippedCount += 1;
      if (strippedSamples.length < 5) {
        strippedSamples.push(`${field.path}(${field.kind})`);
      }
    },
  });
  if (strippedCount > 0) {
    aiLogger.warn(
      `[subagent-worker] 请求含 ${strippedCount} 个不可克隆字段，已剔除；示例: ${strippedSamples.join(', ')}`,
    );
  }
  return sanitized;
}

/**
 * 在 worker 线程内执行一轮子代理循环（模型在 worker 内流式执行，工具回主线程执行）。
 * worker 崩溃/退出时调用方收到 reject；取消经 cancelTurn 传递到 worker 循环。
 */
export async function runSubagentTurnOnWorker(
  input: RunSubagentTurnOnWorkerInput,
): Promise<WorkerTurnOutcome> {
  const ownsLease = input.lease === undefined;
  // info 先安全化请求：若 Proxy/getter 抛异常，此时尚未创建定时器/监听/宿主桥
  const request = sanitizeTurnRequest(input.request);
  const lease: SubagentWorkerLease = input.lease ?? (await getSubagentWorkerPool().acquire());
  const onAbort = (): void => {
    void lease.call('cancelTurn', input.turnId, 'aborted').catch(() => undefined);
  };
  let detachEvent: (() => void) | undefined;
  let monitor: WorkerTurnMonitor | undefined;
  try {
    // info 卡死看门狗：心跳正常的长任务不触发，只有连续无心跳才中止并终止 worker
    monitor = createWorkerTurnMonitor({
      turnId: input.turnId,
      ...(input.onEvent ? { onEvent: input.onEvent } : {}),
      onStalled: () => {
        void lease.call('cancelTurn', input.turnId, '心跳超时').catch(() => undefined);
        void lease.terminate('心跳超时').catch(() => undefined);
      },
    });
    detachEvent = lease.onEvent((name, payload) => monitor?.handleEvent(name, payload));
    input.signal?.addEventListener('abort', onAbort, { once: true });
    lease.handle(HOST_BEFORE_MODEL_METHOD, () =>
      waitBeforeModelCall({
        ...(input.threadId ? { threadId: input.threadId } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      }),
    );
    lease.handle(HOST_EXECUTE_TOOL_METHOD, (request: unknown) => {
      const parsed = request as { call: WorkerTurnToolCall; step: number };
      return input.bridge.executeTool({
        call: parsed.call,
        step: parsed.step,
        signal: input.signal ?? new AbortController().signal,
      });
    });
    const turnPromise = lease.call<WorkerTurnOutcome>('runTurn', {
      turnId: input.turnId,
      request,
    });
    // info 卡死竞速后原请求可能迟到 reject：挂空处理避免未处理拒绝逃逸
    void turnPromise.catch(() => undefined);
    return await Promise.race([turnPromise, monitor.stalled]);
  } catch (error) {
    // info 非中止失败立即终止 worker：同一轮失败后绝不复用同一 worker
    if (!isAbortLikeWorkerError(error)) {
      await lease.terminate('轮次失败').catch(() => undefined);
    }
    throw error;
  } finally {
    monitor?.stop();
    input.signal?.removeEventListener('abort', onAbort);
    lease.unhandle(HOST_BEFORE_MODEL_METHOD);
    lease.unhandle(HOST_EXECUTE_TOOL_METHOD);
    detachEvent?.();
    // info 共享任务租约由任务终态统一归还，轮末只解绑方法
    if (ownsLease) {
      lease.release();
    }
  }
}
