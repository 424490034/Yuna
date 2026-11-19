/**
 * subagentWorkerEntry — 子代理 worker 线程入口（生产打包入口）
 *
 * 职责：
 * - 在 worker 线程内建立 RPC 链路（parentPort）；
 * - 承载子代理执行循环：模型单步在 worker 内流式执行，工具调用经 RPC 交主线程执行；
 * - 复用纯逻辑核心（派生策略 / 步预算 / 请求预算 / 模型工厂），不复制判定代码；
 * - 流事件带单调序号回传主线程，取消可中断模型流与工具等待；
 * - 未捕获异常上报崩溃事件后退出，主线程据退出事件清理租约并收到明确错误。
 *
 * 该文件只作为 Worker 入口被主线程按路径拉起，不被主进程 bundle 静态引用。
 */

import { parentPort, workerData } from 'node:worker_threads';
import {
  createWorkerRpcLink,
  WORKER_RPC_HEARTBEAT_EVENT,
  WORKER_RPC_READY_EVENT,
  WORKER_TURN_HEARTBEAT_INTERVAL_MS,
  type WorkerRpcFrame,
  type WorkerRpcLink,
} from './workerRpcCore';
import { sanitizeWorkerError } from './workerErrorCore';
import {
  runWorkerTurn,
  type WorkerTurnEvent,
  type WorkerTurnHostBridge,
  type WorkerTurnMessage,
  type WorkerTurnModelStepResult,
  type WorkerTurnRequest,
  type WorkerTurnToolCall,
  type WorkerTurnToolResult,
} from './subagentWorkerTurnCore';
import { streamWorkerModelStep } from './subagentWorkerModelCore';
import { assertSubagentProviderPin } from '../../chat/subagentProviderPinCore';
import { resolveSpawnDecision, type SpawnPolicyInput } from '../spawnPolicyCore';
import { resolveSubagentStepBudget } from '../subagentBudgetCore';
import { redactCredentials } from '../../../core/credentialPatternsCore';
import { setCustomFetchRuntime } from '../../../observability/customFetch';
import { setProxyFetchRuntime } from '../../../core/proxyFetch';
import {
  applySubagentWorkerBootstrap,
  readSubagentWorkerBootstrap,
} from './subagentWorkerBootstrap';

/** runTurn 请求体（主线程 → worker） */
export interface WorkerRunTurnRequest {
  /** 轮次标识（事件与取消键） */
  turnId: string;
  /** 循环请求 */
  request: WorkerTurnRequest;
}

/** 流事件外层载荷（seq 为单调递增序号） */
export interface WorkerTurnEventEnvelope {
  /** 轮次标识 */
  turnId: string;
  /** 单调递增事件序号（从 1 开始） */
  seq: number;
  /** 循环事件 */
  event: WorkerTurnEvent;
}

/** 在途轮次 */
interface ActiveTurn {
  /** 取消控制器 */
  controller: AbortController;
  /** 循环真正退出后 resolve（cancelTurn 等待它，避免租约提前复用） */
  finished: Promise<void>;
  /** 结束回调 */
  resolveFinished: () => void;
}

/** 入口守卫：非 worker 环境下直接报错 */
if (!parentPort) {
  throw new Error('subagentWorkerEntry 必须在 worker_threads 中运行');
}

// info 启动引导：把主线程注入的 userData 写入环境变量，线程链存储据此落盘
applySubagentWorkerBootstrap(readSubagentWorkerBootstrap(workerData));

// info worker 线程无法访问 Electron net/session：强制走 Node fetch 与 undici 代理
setCustomFetchRuntime('node');
setProxyFetchRuntime('node');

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

/** 错误文本凭证脱敏（错误帧同样不得携带密钥片段） */
function sanitizeErrorMessage(error: unknown): string {
  return redactCredentials(error instanceof Error ? error.message : String(error)).text;
}

/** 为单轮构造宿主桥（模型本地执行，工具 RPC 回主线程） */
function createHostBridge(request: WorkerTurnRequest): WorkerTurnHostBridge {
  /** 单次工具执行：转发主线程工具执行器 */
  const executeTool = (input: {
    call: WorkerTurnToolCall;
    step: number;
    signal: AbortSignal;
  }): Promise<WorkerTurnToolResult> =>
    link.call<WorkerTurnToolResult>('host.executeTool', {
      call: input.call,
      step: input.step,
    });

  return {
    async modelStep(input): Promise<WorkerTurnModelStepResult> {
      // info provider 钉住：运行时配置与上游钉住不一致时显式失败，不静默换 provider
      assertSubagentProviderPin({
        ...(request.model.pinnedProviderKey
          ? {
              pin: {
                providerKey: request.model.pinnedProviderKey,
                ...(request.model.pinnedVendorId
                  ? { vendorId: request.model.pinnedVendorId }
                  : {}),
              },
            }
          : {}),
        resolvedProviderKey: request.model.runtimeConfig.providerKey,
        resolvedVendorId: request.model.runtimeConfig.vendorId,
        accountPoolRotation: request.model.pinnedAccountPoolRotation === true,
      });
      // info 模型调用前驻留：主线程暂停门未挂载时该方法快速失败并继续
      await link.call('host.beforeModel', { step: input.step }).catch(() => undefined);
      return streamWorkerModelStep({
        runtimeConfig: request.model.runtimeConfig,
        systemPrompt: request.model.systemPrompt,
        messages: input.messages,
        toolDefinitions: request.model.toolDefinitions,
        activeToolNames: input.activeToolNames,
        forceTextOnly: input.forceTextOnly,
        ...(request.model.transport ? { transport: request.model.transport } : {}),
        ...(request.model.generation ? { generation: request.model.generation } : {}),
        signal: input.signal,
        onDelta: input.onDelta,
      });
    },
    executeTool,
  };
}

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

/** 执行一轮子代理循环（模型在 worker 内，工具经 RPC 回主线程） */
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
  let resolveFinished: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    resolveFinished = resolve;
  });
  activeTurns.set(turnId, { controller, finished, resolveFinished });
  let seq = 0;
  // info 心跳只在轮次执行期间上报：模型/工具正常等待不会停跳，事件循环卡死才停
  const heartbeat = setInterval(() => {
    link.emitEvent(WORKER_RPC_HEARTBEAT_EVENT, { turnId });
  }, WORKER_TURN_HEARTBEAT_INTERVAL_MS);
  heartbeat.unref?.();
  try {
    const outcome = await runWorkerTurn({
      request: request.request,
      bridge: createHostBridge(request.request),
      signal: controller.signal,
      emit: (event) => {
        seq += 1;
        link.emitEvent('turn-event', { turnId, seq, event } satisfies WorkerTurnEventEnvelope);
      },
    });
    return outcome;
  } catch (error) {
    // info 失败帧统一脱敏并保留结构化元数据，主线程账户池分类不丢证据
    throw sanitizeWorkerError(error);
  } finally {
    clearInterval(heartbeat);
    // info 先通知等待者再移除，确保 cancelTurn 的 ack 与循环退出严格有序
    resolveFinished();
    activeTurns.delete(turnId);
  }
});

/** 取消在途轮次（等待循环真正退出后再返回，避免同一 worker 被提前复用） */
link.handle('cancelTurn', async (turnId: unknown, reason: unknown) => {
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
  await turn.finished;
  return true;
});

/** 关闭 worker（主线程主动回收） */
link.handle('shutdown', (reason: unknown) => {
  link.close(typeof reason === 'string' ? reason : 'shutdown');
  setImmediate(() => process.exit(0));
});

/** 崩溃上报：尽力通知主线程后退出，避免静默悬挂 */
function reportCrash(error: unknown): void {
  try {
    link.notify('workerCrash', sanitizeErrorMessage(error));
  } catch {
    // info 通道已断时只能退出，主线程靠 exit 事件感知
  }
  process.exit(1);
}

process.on('uncaughtException', reportCrash);
process.on('unhandledRejection', reportCrash);

// info 所有 RPC 方法注册完成后再发就绪握手：主线程不会把请求投给尚未注册的 worker
link.emitEvent(WORKER_RPC_READY_EVENT, { worker: 'subagent-worker', pid: process.pid });

/** 初始化消息类型（工具名/消息可由主线程预置，当前从 runTurn 请求携带） */
export type WorkerTurnInitMessage = WorkerTurnMessage;
