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

import { Worker } from 'node:worker_threads';
import os from 'node:os';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { app } from 'electron';
import { readIdeYunaAgentSettings } from '../../chat/ideYunaSettingsStore';
import { createSubagentWorkerBootstrap } from './subagentWorkerBootstrap';
import {
  parseSubagentWorkerSettings,
  type SubagentWorkerSettings,
} from './subagentWorkerSettingsCore';
import {
  createSubagentWorkerPool,
  type SubagentWorkerHandle,
  type SubagentWorkerLease,
  type SubagentWorkerPool,
  type SubagentWorkerPoolStats,
} from './subagentWorkerPoolCore';
import {
  createWorkerRpcLink,
  type WorkerRpcFrame,
  type WorkerRpcLink,
} from './workerRpcCore';
import type {
  WorkerTurnEvent,
  WorkerTurnOutcome,
  WorkerTurnRequest,
  WorkerTurnToolBridge,
  WorkerTurnToolCall,
} from './subagentWorkerTurnCore';
import { waitBeforeModelCall } from '../../../core/pause/pauseBoundary';

/** worker 入口产物文件名（主进程 bundle 同目录） */
const SUBAGENT_WORKER_ENTRY_FILE = 'subagentWorkerEntry.js';

/** 进程级池单例 */
let poolSingleton: SubagentWorkerPool | undefined;

/** 单例对应的设置指纹（设置变更时重建池） */
let poolFingerprint = '';

/** 读取系统资源（每次解析设置时读取，成本可忽略） */
function readSystemResources(): { cpuCount: number; totalMemoryBytes: number } {
  return {
    cpuCount: typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length,
    totalMemoryBytes: os.totalmem(),
  };
}

/** 读取 worker 设置（默认关闭；坏值逐项回退） */
export function readSubagentWorkerSettings(): SubagentWorkerSettings {
  const raw = readIdeYunaAgentSettings().subagentWorker;
  return parseSubagentWorkerSettings(raw, readSystemResources());
}

/**
 * 解析 worker 入口路径（主进程产物目录）。
 * 开发态主进程入口位于 chunks 子目录，生产打包位于 main 根目录：两处依次探测。
 */
export function resolveSubagentWorkerEntryPath(): string {
  return resolveSubagentWorkerEntryPathFrom(__dirname);
}

/** 从指定主进程产物目录解析 worker 入口（存在性判定可注入，便于测试） */
export function resolveSubagentWorkerEntryPathFrom(
  baseDir: string,
  exists: (candidate: string) => boolean = existsSync,
): string {
  const direct = path.join(baseDir, SUBAGENT_WORKER_ENTRY_FILE);
  if (exists(direct)) {
    return direct;
  }
  const parent = path.join(baseDir, '..', SUBAGENT_WORKER_ENTRY_FILE);
  return exists(parent) ? parent : direct;
}

/** 读取应用 userData 目录（未就绪/异常时返回 undefined，不阻断 worker 启动） */
function readAppUserDataDir(): string | undefined {
  try {
    return app.getPath('userData');
  } catch {
    return undefined;
  }
}

/** 真实 worker 句柄：包装 Worker 与 RPC 链路 */
export function createNodeSubagentWorkerHandle(id: string): SubagentWorkerHandle {
  const entryPath = resolveSubagentWorkerEntryPath();
  // info 启动即注入 userData：worker 内线程链落盘优先使用显式目录，禁止回落 cwd
  const userDataDir = readAppUserDataDir();
  const worker = new Worker(entryPath, {
    ...(userDataDir
      ? {
          workerData: createSubagentWorkerBootstrap(userDataDir),
          env: { ...process.env, YUNA_USER_DATA_DIR: userDataDir },
        }
      : {}),
  });
  const exitHandlers = new Set<(reason: string) => void>();
  let closedReason: string | undefined;
  const link: WorkerRpcLink = createWorkerRpcLink(
    {
      send: (frame: WorkerRpcFrame) => worker.postMessage(frame),
      listen: (handler) => {
        worker.on('message', handler);
        return () => {
          worker.off('message', handler);
        };
      },
    },
    { name: id },
  );

  /** 统一退出处理：先关闭链路让在途请求 reject，再通知退出监听者 */
  const handleExit = (reason: string): void => {
    if (closedReason !== undefined) {
      return;
    }
    closedReason = reason;
    link.close(reason);
    for (const handler of [...exitHandlers]) {
      handler(reason);
    }
    exitHandlers.clear();
  };

  worker.on('error', (error) => {
    handleExit(error instanceof Error ? error.message : String(error));
  });
  worker.on('exit', (code) => {
    handleExit(`worker 退出，code=${code}`);
  });

  return {
    id,
    call: (method, ...args) => link.call(method, ...args),
    notify: (method, ...args) => link.notify(method, ...args),
    handle: (method, handler) => link.handle(method, handler),
    unhandle: (method) => link.unhandle(method),
    onEvent: (handler) => link.onEvent(handler),
    onExit: (handler) => {
      exitHandlers.add(handler);
      return () => {
        exitHandlers.delete(handler);
      };
    },
    terminate: async (reason) => {
      handleExit(typeof reason === 'string' ? reason : 'worker 被终止');
      await worker.terminate();
    },
  };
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
 * 在 worker 线程内执行一轮子代理循环（模型在 worker 内流式执行，工具回主线程执行）。
 * worker 崩溃/退出时调用方收到 reject；取消经 cancelTurn 传递到 worker 循环。
 */
export async function runSubagentTurnOnWorker(
  input: RunSubagentTurnOnWorkerInput,
): Promise<WorkerTurnOutcome> {
  const ownsLease = input.lease === undefined;
  const lease: SubagentWorkerLease = input.lease ?? (await getSubagentWorkerPool().acquire());
  // info 事件序号门：只接受本轮的严格递增事件，避免迟到/重复事件污染消费点
  let lastSeq = 0;
  const detachEvent = input.onEvent
    ? lease.onEvent((name, payload) => {
        if (name !== 'turn-event') {
          return;
        }
        const envelope = payload as {
          turnId?: string;
          seq?: number;
          event?: WorkerTurnEvent;
        };
        if (envelope.turnId !== input.turnId || !envelope.event) {
          return;
        }
        const seq =
          typeof envelope.seq === 'number' ? envelope.seq : lastSeq + 1;
        if (typeof envelope.seq === 'number' && seq <= lastSeq) {
          return;
        }
        lastSeq = seq;
        input.onEvent?.(envelope.event);
      })
    : () => undefined;
  const onAbort = (): void => {
    void lease.call('cancelTurn', input.turnId, 'aborted').catch(() => undefined);
  };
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
  try {
    return await lease.call<WorkerTurnOutcome>('runTurn', {
      turnId: input.turnId,
      request: input.request,
    });
  } finally {
    input.signal?.removeEventListener('abort', onAbort);
    lease.unhandle(HOST_BEFORE_MODEL_METHOD);
    lease.unhandle(HOST_EXECUTE_TOOL_METHOD);
    detachEvent();
    // info 共享任务租约由任务终态统一归还，轮末只解绑方法
    if (ownsLease) {
      lease.release();
    }
  }
}
