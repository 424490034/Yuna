/**
 * channelTurnBridgeDefaults — 事件桥默认依赖装配
 *
 * 订阅进程内线程事件总线、复用出站收集器，并惰性加载聊天 RPC。
 */

import { subscribeIdeChatThreadEvents } from '../../../aiRuntime/ide/chat/ideChatThreadEventBus';
import { outboundChunkCollector } from './OutboundChunkCollector';
import {
  createChannelInteractionRelay,
  type ChannelTurnBridgeDeps,
} from './channelTurnBridgeCore';

/** 构造事件桥默认依赖 */
export function createChannelTurnBridgeDeps(): ChannelTurnBridgeDeps {
  return {
    subscribe: subscribeIdeChatThreadEvents,
    collectAndSend: (chunks, adapter, chatId, options) =>
      outboundChunkCollector.collectAndSend(chunks, adapter, chatId, options),
    runChatRpcAction: async (action, args, yunaWinId) => {
      const { runChatRpcAction } = await import('../ideAsync/chatRpc');
      return runChatRpcAction(action, args, yunaWinId);
    },
    scheduleTick: (fn) => {
      setTimeout(fn, 0);
    },
    scheduleTimeout: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (handle) => {
      clearTimeout(handle as ReturnType<typeof setTimeout>);
    },
    relayInteraction: createChannelInteractionRelay(),
  };
}
