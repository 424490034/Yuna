/**
 * schedulerTurnDeps — 调度无头轮默认依赖装配
 */

import { subscribeIdeChatThreadEvents } from '../../../aiRuntime/ide/chat/ideChatThreadEventBus';
import { createSchedulerHeadlessGate } from './schedulerGate';
import type { SchedulerTurnDeps } from './schedulerTurnRunner';

/** 构造默认依赖 */
export function createDefaultSchedulerTurnDeps(): SchedulerTurnDeps {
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
    // info 调度器一期纯只读：不开放任何工具调用
    createGate: async () => createSchedulerHeadlessGate(),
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
export function mergeSchedulerTurnDeps(
  partial?: Partial<SchedulerTurnDeps>,
): SchedulerTurnDeps {
  return { ...createDefaultSchedulerTurnDeps(), ...(partial ?? {}) };
}
