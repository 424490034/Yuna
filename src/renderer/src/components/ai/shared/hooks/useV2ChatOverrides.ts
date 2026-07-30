/**
 * 构建 V2ChatOverrides 操作包，通过 Context 向下传递。
 *
 *   1. regenerate / resend 基于消息列表查找目标消息并重新发送
 *   2. pause 委托外层 onStopGeneration
 *   3. refresh 来自 useTopicMessages
 *   4. deleteMessage / editMessage / clearTopicMessages — 对接 useTopicMessagesCache
 *      乐观更新 + 失败回滚
 *
 * 此文件独立于 V2ChatContent.tsx，保持 ~180 行操作逻辑分离。
 */

import type { YuanUIMessage } from '../types/message';
import type { V2ChatOverrides } from '../context/V2ChatContext';
import type { UseTopicMessagesCacheResult } from './useTopicMessagesCache';
import { useCallback, useMemo } from 'react';

/** useV2ChatOverrides 的入参 */
interface UseV2ChatOverridesParams {
  /** 当前所有消息 */
  uiMessages: YuanUIMessage[];
  /** 发送消息回调（用于重发 / 重新生成） */
  onSendMessage: (text: string) => void;
  /** 停止生成回调 */
  onStopGeneration?: () => void;
  /** SWR 刷新函数 */
  refresh: () => Promise<YuanUIMessage[]>;
  /** 消息缓存工具集（来自 useTopicMessagesCache） */
  topicMessagesCache: UseTopicMessagesCacheResult;
  /** 本地删除回调（无 SWR 场景使用，优先于 SWR delete） */
  localDeleteMessage?: (messageId: string) => void;
}

/** useV2ChatOverrides 的返回值 */
interface UseV2ChatOverridesResult {
  /** V2 Chat 操作包 */
  overrides: V2ChatOverrides;
}

/**
 * 构建 V2 Chat 操作覆盖器。
 *
 * @param params - 入参对象
 */
export function useV2ChatOverrides(params: UseV2ChatOverridesParams): UseV2ChatOverridesResult {
  const { uiMessages, onSendMessage, onStopGeneration, refresh, topicMessagesCache, localDeleteMessage } = params;

  // info 重新生成：找到目标 assistant 消息的上一条 user 消息，
  // info 移除该 assistant 消息及其后续消息，再重新发送 user 消息内容
  const handleRegenerate = useCallback<V2ChatOverrides['regenerate']>(
    async (messageId) => {
      let target: YuanUIMessage | undefined;
      let assistantIdx = -1;

      if (messageId) {
        // info 找到目标消息在列表中的位置
        assistantIdx = uiMessages.findIndex((m) => m.id === messageId);
        if (assistantIdx === -1) return;
        const targetMsg = uiMessages[assistantIdx];
        if (targetMsg.role === 'user') {
          // info 目标本身就是 user 消息，直接重发
          target = targetMsg;
        } else {
          // info 目标是 assistant 消息，向前查找上一条 user 消息
          for (let i = assistantIdx - 1; i >= 0; i--) {
            if (uiMessages[i].role === 'user') {
              target = uiMessages[i];
              break;
            }
          }
        }
      } else {
        // info 默认最后一条 user 消息
        assistantIdx = uiMessages.length - 1;
        for (let i = uiMessages.length - 1; i >= 0; i--) {
          if (uiMessages[i].role === 'user') {
            target = uiMessages[i];
            break;
          }
        }
      }

      if (!target?.content) return;

      // info 移除 assistant 消息及其后续所有消息，再重发 user 消息
      if (assistantIdx !== -1 && uiMessages[assistantIdx].role === 'assistant') {
        const idsToRemove = new Set(uiMessages.slice(assistantIdx).map((m) => m.id));
        if (localDeleteMessage) {
          // info 本地路径：逐个删除
          for (const id of idsToRemove) {
            localDeleteMessage(id);
          }
        } else {
          // info SWR 路径：乐观移除 + API 调用 + 失败回滚
          await topicMessagesCache.seedOptimisticBranch(
            (items) => topicMessagesCache.branchWithoutIds(items, idsToRemove),
          );
          try {
            await topicMessagesCache.deleteMessageTrigger(uiMessages[assistantIdx].id);
            void refresh();
          } catch (_err) {
            await topicMessagesCache.rollbackBranch();
          }
        }
      }

      // info 重发 user 消息
      onSendMessage(target.content);
    },
    [uiMessages, onSendMessage, topicMessagesCache, refresh, localDeleteMessage],
  );

  // info 重发：与 regenerate 语义相同
  const handleResend = useCallback<V2ChatOverrides['resend']>(
    async (messageId) => {
      let target: YuanUIMessage | undefined;
      if (messageId) {
        target = uiMessages.find((m) => m.id === messageId);
      } else {
        for (let i = uiMessages.length - 1; i >= 0; i--) {
          if (uiMessages[i].role === 'user') {
            target = uiMessages[i];
            break;
          }
        }
      }
      if (target?.content) {
        onSendMessage(target.content);
      }
    },
    [uiMessages, onSendMessage],
  );

  // info 停止生成
  const handlePause = useCallback<V2ChatOverrides['pause']>(() => {
    onStopGeneration?.();
  }, [onStopGeneration]);

  // info 删除消息 — 优先使用本地回调，否则走 SWR 乐观移除 + API
  const handleDeleteMessage = useCallback<V2ChatOverrides['deleteMessage']>(
    async (id: string) => {
      // info 有本地回调时直接调用（终端 AI 等无 SWR 场景）
      if (localDeleteMessage) {
        localDeleteMessage(id);
        return;
      }
      // info SWR 路径：乐观移除 + API 调用 + 失败回滚
      const idsToRemove = new Set([id]);
      await topicMessagesCache.seedOptimisticBranch(
        (items) => topicMessagesCache.branchWithoutIds(items, idsToRemove),
      );
      try {
        await topicMessagesCache.deleteMessageTrigger(id);
        void refresh();
      } catch (_err) {
        await topicMessagesCache.rollbackBranch();
      }
    },
    [localDeleteMessage, topicMessagesCache, refresh],
  );

  // info 删除消息组 — 乐观移除目标消息及其后续所有消息
  const handleDeleteMessageGroup = useCallback<V2ChatOverrides['deleteMessageGroup']>(
    async (id: string) => {
      // info 有本地回调时直接调用（无 SWR 场景）
      if (localDeleteMessage) {
        localDeleteMessage(id);
        return;
      }
      const targetIdx = uiMessages.findIndex((m) => m.id === id);
      if (targetIdx === -1) return;
      const idsToRemove = new Set(uiMessages.slice(targetIdx).map((m) => m.id));
      await topicMessagesCache.seedOptimisticBranch(
        (items) => topicMessagesCache.branchWithoutIds(items, idsToRemove),
      );
      try {
        await topicMessagesCache.deleteMessageTrigger(id);
        void refresh();
      } catch (_err) {
        await topicMessagesCache.rollbackBranch();
      }
    },
    [localDeleteMessage, uiMessages, topicMessagesCache, refresh],
  );

  // info 编辑消息 — 乐观 patch + API 调用 + 失败回滚
  const handleEditMessage = useCallback<V2ChatOverrides['editMessage']>(
    async (messageId: string, newContent: string) => {
      // info 乐观 patch：更新缓存中目标消息的 content 和 parts
      await topicMessagesCache.patchMessageInBranch(messageId, {
        content: newContent,
        parts: [{ type: 'text', text: newContent, id: `${messageId}-text`, timestamp: Date.now() }],
      });
      try {
        await topicMessagesCache.patchMessageTrigger(messageId, {
          parts: [{ type: 'text', text: newContent, id: `${messageId}-text`, timestamp: Date.now() }],
        });
        void refresh();
      } catch (_err) {
        await topicMessagesCache.rollbackBranch();
      }
    },
    [topicMessagesCache, refresh],
  );

  // info 清空话题消息 — 乐观清空缓存 + API 调用 + 失败回滚
  const handleClearTopicMessages = useCallback<V2ChatOverrides['clearTopicMessages']>(
    async () => {
      // info 乐观清空 SWR 缓存
      await topicMessagesCache.clearBranchCache();
      try {
        await topicMessagesCache.clearTopicTrigger();
      } catch (_err) {
        // info 失败回滚
        await topicMessagesCache.rollbackBranch();
      }
    },
    [topicMessagesCache],
  );

  // info 组装操作包
  const overrides = useMemo<V2ChatOverrides>(
    () => ({
      regenerate: handleRegenerate,
      resend: handleResend,
      deleteMessage: handleDeleteMessage,
      deleteMessageGroup: handleDeleteMessageGroup,
      pause: handlePause,
      refresh,
      editMessage: handleEditMessage,
      clearTopicMessages: handleClearTopicMessages,
    }),
    [handleRegenerate, handleResend, handleDeleteMessage, handleDeleteMessageGroup, handlePause, refresh, handleEditMessage, handleClearTopicMessages],
  );

  return { overrides };
}