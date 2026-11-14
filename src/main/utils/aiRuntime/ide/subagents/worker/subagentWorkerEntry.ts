/**
 * subagentWorkerEntry — 子代理 worker 线程入口（生产打包入口）
 *
 * 职责：
 * - 在 worker 线程内建立 RPC 链路（parentPort）；
 * - 承载子代理执行循环：runTurn 通过宿主桥逐步调用主线程的模型与工具；
 * - 复用纯逻辑核心（派生策略 / 步预算 / 请求预算），不复制判定代码；
 * - 未捕获异常上报崩溃事件后退出，主线程据退出事件清理租约并收到明确错误。
 *
 * 该文件只作为 Worker 入口被主线程按路径拉起，不被主进程 bundle 静态引用。
 */

import { parentPort } from 'node:worker_threads';
import {
  createWorkerRpcLink,
  type WorkerRpcFrame,
  type WorkerRpcLink,
} from './workerRpcCore';
import {
  runWorkerTurn,
  type WorkerTurnEvent,
  type WorkerTurnHostBridge,
  type WorkerTurnMessage,
  type WorkerTurnModelStepResult,
  type WorkerTurnRequest,
  type WorkerTurnToolResult,
} from './subagentWorkerTurnCore';
import { resolveSpawnDecision, type SpawnPolicyInput } from '../spawnPolicyCore';
import { resolveSubagentStepBudget } from '../subagentBudgetCore';

/** runTurn 请求体（主线程 → worker） */
export interface WorkerRunTurnRequest {
  /** 轮次标识（事件与取消键） */
  turnId: string;
  /** 循环请求 */
  request: WorkerTurnRequest;
}

/** 流事件外层载荷 */
export interface WorkerTurnEventEnvelope {
  /** 轮次标识 */
  turnId: string;
  /** 循环事件 */
  event: WorkerTurnEvent;
}

/** 在途轮次 */
interface ActiveTurn {
  /** 取消控制器 */
  controller: AbortController;
}

/** 入口守卫：非 worker 环境下直接报错 */
if (!parentPort) {
  throw new Error('subagentWorkerEntry 必须在 worker_threads 中运行');
}

/** worker 侧 RPC 链路 */
const link: WorkerRpcLink = createWorkerRpcLink(
  {
    send: (frame: WorkerRpcFrame) => parentPort?.postMessage(frame),
    listen: (handler) => {
      parentPort?.on('message', handler);
      return () => {
        parentPort?.off('message', handler);
      };
    },
  },
  { name: 'subagent-worker' },
);

/** 在途轮次表 */
const activeTurns = new Map<string, ActiveTurn>();

/** 宿主 RPC 调用桥（转发到主线程实现） */
const hostBridge: WorkerTurnHostBridge = {
  modelStep(input): Promise<WorkerTurnModelStepResult> {
    return link.call<WorkerTurnModelStepResult>('host.modelStep', {
      messages: input.messages,
      step: input.step,
      activeToolNames: input.activeToolNames,
      forceTextOnly: input.forceTextOnly,
    });
  },
  executeTool(input): Promise<WorkerTurnToolResult> {
    return link.call<WorkerTurnToolResult>('host.executeTool', {
      call: input.call,
      step: input.step,
    });
  },
};

/** 通知主线程 worker 已就绪 */
link.handle('ping', (nonce: unknown) => nonce);

/** 复用派生策略核心（派生决策在主线程之外计算） */
link.handle('planSpawn', (input: unknown) => {
  const record = (input ?? {}) as Partial<SpawnPolicyInput>;
  return resolveSpawnDecision({
    depth: typeof record.depth === 'number' ? record.depth : 0,
    maxDepth: typeof record.maxDepth === 'number' ? record.maxDepth : 3,
    requested: typeof record.requested === 'number' ? record.requested : 0,
    activeCount: typeof record.activeCount === 'number' ? record.activeCount : 0,
    maxConcurrency: typeof record.maxConcurrency === 'number' ? record.maxConcurrency : 4,
    ...(typeof record.remainingBudget === 'number' ? { remainingBudget: record.remainingBudget } : {}),
    ...(typeof record.perTaskBudget === 'number' ? { perTaskBudget: record.perTaskBudget } : {}),
    ...(typeof record.enabled === 'boolean' ? { enabled: record.enabled } : {}),
  });
});

/** 复用步预算核心 */
link.handle('planBudget', (maxSteps: unknown) =>
  resolveSubagentStepBudget(typeof maxSteps === 'number' ? maxSteps : 0),
);

/** 执行一轮子代理循环（宿主桥经 RPC 回调主线程） */
link.handle('runTurn', async (raw: unknown) => {
  const request = raw as WorkerRunTurnRequest;
  if (!request || typeof request.turnId !== 'string' || !request.request) {
    throw new Error('runTurn 缺少 turnId/request');
  }
  const turnId = request.turnId;
  if (activeTurns.has(turnId)) {
    throw new Error(`轮次 ${turnId} 已在执行`);
  }
  const controller = new AbortController();
  activeTurns.set(turnId, { controller });
  try {
    const outcome = await runWorkerTurn({
      request: request.request,
      bridge: hostBridge,
      signal: controller.signal,
      emit: (event) => {
        link.emitEvent('turn-event', { turnId, event } satisfies WorkerTurnEventEnvelope);
      },
    });
    return outcome;
  } finally {
    activeTurns.delete(turnId);
  }
});

/** 取消在途轮次 */
link.handle('cancelTurn', (turnId: unknown, reason: unknown) => {
  if (typeof turnId !== 'string') {
    return false;
  }
  const turn = activeTurns.get(turnId);
  if (!turn) {
    return false;
  }
  turn.controller.abort(
    new Error(typeof reason === 'string' && reason ? reason : '子代理轮次已取消'),
  );
  return true;
});

/** 关闭 worker（主线程主动回收） */
link.handle('shutdown', (reason: unknown) => {
  link.close(typeof reason === 'string' ? reason : 'shutdown');
  setImmediate(() => process.exit(0));
});

/** 崩溃上报：尽力通知主线程后退出，避免静默悬挂 */
function reportCrash(error: unknown): void {
  const message = error instanceof Error ? error.message : String(error);
  try {
    link.notify('workerCrash', message);
  } catch {
    // info 通道已断时只能退出，主线程靠 exit 事件感知
  }
  process.exit(1);
}

process.on('uncaughtException', reportCrash);
process.on('unhandledRejection', reportCrash);

/** 初始化消息类型（工具名/消息可由主线程预置，当前从 runTurn 请求携带） */
export type WorkerTurnInitMessage = WorkerTurnMessage;
