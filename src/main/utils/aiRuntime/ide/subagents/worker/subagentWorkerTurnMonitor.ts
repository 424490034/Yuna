/**
 * subagentWorkerTurnMonitor — 轮次事件序号门与心跳看门狗（宿主编排拆出）
 *
 * 职责：
 * - 过滤迟到/重复的轮次事件，只放行本轮严格递增序号；
 * - 心跳停摆超过阈值即判定卡死，reject 竞速 promise 并触发中止回调。
 */

import {
  WORKER_RPC_HEARTBEAT_EVENT,
  WORKER_TURN_HEARTBEAT_INTERVAL_MS,
  WORKER_TURN_HEARTBEAT_TIMEOUT_MS,
} from './workerRpcCore';
import { SubagentWorkerError } from './workerErrorCore';
import type { WorkerTurnEvent } from './subagentWorkerTurnCore';

/** 轮次监视器接口 */
export interface WorkerTurnMonitor {
  /** RPC 事件处理器（心跳与轮次事件共用） */
  handleEvent(name: string, payload: unknown): void;
  /** 卡死竞速 promise（仅在心跳停摆时 reject） */
  readonly stalled: Promise<never>;
  /** 停止看门狗（幂等） */
  stop(): void;
}

/** 监视器创建入参 */
export interface CreateWorkerTurnMonitorInput {
  /** 轮次标识（只接受本轮事件与心跳） */
  turnId: string;
  /** 轮次事件消费回调（序号门过滤后调用） */
  onEvent?: (event: WorkerTurnEvent) => void;
  /** 判定卡死后的中止动作（取消轮次并终止 worker） */
  onStalled: (error: SubagentWorkerError) => void;
  /** 当前时间提供者（测试注入） */
  now?: () => number;
}

/** 创建轮次监视器：事件序号门 + 心跳看门狗 */
export function createWorkerTurnMonitor(input: CreateWorkerTurnMonitorInput): WorkerTurnMonitor {
  /** 当前时间读取 */
  const now = input.now ?? Date.now;
  // info 只接受本轮严格递增事件，避免迟到/重复事件污染消费点
  let lastSeq = 0;
  // info 最近一次心跳时间：事件循环卡死时心跳停摆，超阈值即判定卡死
  let lastHeartbeatAt = now();
  let stalledFired = false;
  let rejectStalled: ((error: Error) => void) | undefined;
  const stalled = new Promise<never>((_, reject) => {
    rejectStalled = reject;
  });
  // info 竞速前也挂空处理：资源创建失败等提前退出时不得留下未处理拒绝
  void stalled.catch(() => undefined);
  const watchdog = setInterval(() => {
    if (stalledFired || now() - lastHeartbeatAt < WORKER_TURN_HEARTBEAT_TIMEOUT_MS) {
      return;
    }
    stalledFired = true;
    clearInterval(watchdog);
    const error = new SubagentWorkerError(
      'WORKER_TURN_STALLED',
      `子代理 worker 轮次 ${input.turnId} 心跳超时（${WORKER_TURN_HEARTBEAT_TIMEOUT_MS}ms）`,
    );
    rejectStalled?.(error);
    input.onStalled(error);
  }, WORKER_TURN_HEARTBEAT_INTERVAL_MS);
  watchdog.unref?.();

  return {
    stalled,
    handleEvent(name, payload) {
      if (name === WORKER_RPC_HEARTBEAT_EVENT) {
        const beat = payload as { turnId?: string };
        if (beat.turnId === input.turnId) {
          lastHeartbeatAt = now();
        }
        return;
      }
      if (name !== 'turn-event' || !input.onEvent) {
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
      const seq = typeof envelope.seq === 'number' ? envelope.seq : lastSeq + 1;
      if (typeof envelope.seq === 'number' && seq <= lastSeq) {
        return;
      }
      lastSeq = seq;
      input.onEvent(envelope.event);
    },
    stop() {
      clearInterval(watchdog);
    },
  };
}
