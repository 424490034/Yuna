/**
 * schedulerTurnRunner — 调度器无头轮派发与完成收敛
 *
 * 复用 chat:send 无头缝与线程事件总线：装配 strict 工具门、订阅正文增量、
 * 自动拒绝交互门，并在完成/失败/超时后清理策略。
 */

import type { HeadlessToolGate } from '../../../aiRuntime/core/types';
import type { HeadlessTurnPolicy } from '../ideAsync/headlessTurnPolicy';
import type { IdeChatRpcResp } from '../ideAsync/chatRpc';
import { subscribeIdeChatThreadEvents } from '../../../aiRuntime/ide/chat/ideChatThreadEventBus';
import {
  asRecord,
  isSubagentEvent,
  readText,
  rejectChannelInteraction,
  CHANNEL_TURN_TIMEOUT_MS,
  type ChannelInteractionEventType,
} from '../channels/channelTurnBridgeCore';

/** 调度轮默认超时 */
export const SCHEDULER_TURN_TIMEOUT_MS = CHANNEL_TURN_TIMEOUT_MS;

/** 调度轮依赖（可注入便于单测） */
export interface SchedulerTurnDeps {
  /** 订阅线程事件 */
  subscribe: (threadId: string, sink: (payload: unknown) => void) => () => void;
  /** 无窗口聊天 RPC 分发 */
  runChatRpcAction: (
    action: string,
    args: unknown[],
    yunaWinId: string,
  ) => Promise<IdeChatRpcResp>;
  /** 装配线程无头策略 */
  setHeadlessTurnPolicy: (
    threadId: string,
    policy: HeadlessTurnPolicy,
  ) => Promise<void>;
  /** 清理线程无头策略 */
  clearHeadlessTurnPolicy: (threadId: string) => Promise<void>;
  /** 构建 strict 工具门 */
  createGate: () => Promise<HeadlessToolGate>;
  /** 延迟一 tick 执行 */
  scheduleTick: (fn: () => void) => void;
  /** 装载超时计时器 */
  scheduleTimeout: (fn: () => void, ms: number) => unknown;
  /** 清理计时器 */
  clearTimer: (handle: unknown) => void;
}

/** 调度轮结果 */
export interface SchedulerTurnResult {
  /** 是否正常完成 */
  ok: boolean;
  /** 最终正文 */
  text: string;
  /** 错误信息 */
  error?: string;
  /** 是否超时 */
  timedOut?: boolean;
}

/** 调度轮入参 */
export interface SchedulerTurnInput {
  /** 目标线程 */
  threadId: string;
  /** 调度窗口 id */
  yunaWinId: string;
  /** 提示词 */
  prompt: string;
  /** 超时毫秒 */
  timeoutMs?: number;
  /** 依赖 */
  deps?: Partial<SchedulerTurnDeps>;
}

/** 交互门类型集合 */
const INTERACTION_TYPES: ReadonlySet<string> = new Set([
  'tool_approval_request',
  'user_input_request',
  'plan_question_request',
]);

/** 构造默认依赖 */
function createDefaultDeps(): SchedulerTurnDeps {
  return {
    subscribe: (threadId, sink) => subscribeIdeChatThreadEvents(threadId, sink),
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    setHeadlessTurnPolicy: async (threadId, policy) => {
      const { setHeadlessTurnPolicy } = await import(
        '../ideAsync/headlessTurnPolicy'
      );
      setHeadlessTurnPolicy(threadId, policy);
    },
    clearHeadlessTurnPolicy: async (threadId) => {
      const { clearHeadlessTurnPolicy } = await import(
        '../ideAsync/headlessTurnPolicy'
      );
      clearHeadlessTurnPolicy(threadId);
    },
    createGate: async () => {
      const { createChannelHeadlessGate } = await import(
        '../../../aiRuntime/ide/chat/channelHeadlessGateCore'
      );
      const { readIdeInteractionSettings } = await import(
        '../../../aiRuntime/ide/chat/ideChatService'
      );
      // info 调度器一期纯只读：固定 strict 档，交互门一律自动拒绝
      return createChannelHeadlessGate(readIdeInteractionSettings(), 'strict');
    },
    scheduleTick: (fn) => {
      setTimeout(fn, 0);
    },
    scheduleTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    },
  };
}

/** 合并依赖 */
function mergeDeps(partial?: Partial<SchedulerTurnDeps>): SchedulerTurnDeps {
  return { ...createDefaultDeps(), ...(partial ?? {}) };
}

/** 执行一次调度无头轮 */
export async function runSchedulerTurn(
  input: SchedulerTurnInput,
): Promise<SchedulerTurnResult> {
  const deps = mergeDeps(input.deps);
  const timeoutMs = input.timeoutMs ?? SCHEDULER_TURN_TIMEOUT_MS;
  let text = '';
  let error = '';
  let settled = false;
  let unsubscribe: (() => void) | null = null;
  let timeoutHandle: unknown = null;
  let resolveCompletion: (result: SchedulerTurnResult) => void = () => undefined;
  const completion = new Promise<SchedulerTurnResult>((resolve) => {
    resolveCompletion = resolve;
  });

  /** 结算并清理资源 */
  const finalize = (result: SchedulerTurnResult): void => {
    if (settled) {
      return;
    }
    settled = true;
    if (unsubscribe) {
      unsubscribe();
      unsubscribe = null;
    }
    if (timeoutHandle !== null) {
      deps.clearTimer(timeoutHandle);
      timeoutHandle = null;
    }
    resolveCompletion(result);
  };

  /** 自动拒绝交互门 */
  const rejectInteraction = (
    record: Record<string, unknown>,
    type: ChannelInteractionEventType,
  ): void => {
    void rejectChannelInteraction({
      record,
      type,
      yunaWinId: input.yunaWinId,
      runChatRpcAction: deps.runChatRpcAction,
    }).catch(() => undefined);
  };

  /** 处理单条线程事件 */
  const handlePayload = (payload: unknown): void => {
    const record = asRecord(payload);
    if (!record || settled) {
      return;
    }
    const type = readText(record, 'type');
    if (type === 'delta') {
      if (!isSubagentEvent(record)) {
        text += readText(record, 'text');
      }
      return;
    }
    if (type === 'done') {
      if (!text.trim()) {
        text = readText(record, 'text');
      }
      finalize({ ok: !error, text, ...(error ? { error } : {}) });
      return;
    }
    if (type === 'error') {
      error = readText(record, 'message') || '运行失败';
      deps.scheduleTick(() => {
        finalize({ ok: false, text, error });
      });
      return;
    }
    if (INTERACTION_TYPES.has(type)) {
      deps.scheduleTick(() => {
        if (!settled) {
          rejectInteraction(record, type as ChannelInteractionEventType);
        }
      });
    }
  };

  try {
    const gate = await deps.createGate();
    await deps.setHeadlessTurnPolicy(input.threadId, {
      headlessToolGate: gate,
      suppressAutoContinuation: true,
    });
    unsubscribe = deps.subscribe(input.threadId, handlePayload);
    timeoutHandle = deps.scheduleTimeout(() => {
      finalize({ ok: false, text, error: '运行超时', timedOut: true });
    }, timeoutMs);

    let response: IdeChatRpcResp | null = null;
    try {
      response = await deps.runChatRpcAction(
        'chat:send',
        [
          {
            threadId: input.threadId,
            text: input.prompt,
            featureType: 'app',
          },
        ],
        input.yunaWinId,
      );
    } catch (dispatchError) {
      const message =
        dispatchError instanceof Error ? dispatchError.message : String(dispatchError);
      finalize({ ok: false, text, error: message });
      return await completion;
    }
    if (!response.ok) {
      finalize({
        ok: false,
        text,
        error: response.error ?? 'chat:send 失败',
      });
      return await completion;
    }
    return await completion;
  } catch (errorValue) {
    const message = errorValue instanceof Error ? errorValue.message : String(errorValue);
    finalize({ ok: false, text, error: message });
    return await completion;
  } finally {
    await deps.clearHeadlessTurnPolicy(input.threadId);
  }
}
