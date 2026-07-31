/**
 * 构建 V2ChatOverrides 操作包，通过 Context 向下传递。
 *
 *   1. regenerate — 创建 sibling 分支 + 注入 reservedMessages + 重新发送
 *   2. setActiveBranch — 切换活跃分支
 *   3. resend — 编辑重发时创建 sibling 分支
 *   4. pause 委托外层 onStopGeneration
 *   5. refresh 来自 useTopicMessages
 *   6. deleteMessage / editMessage / clearTopicMessages — 对接 useTopicMessagesCache
 *      乐观更新 + 失败回滚
 *
 * 此文件独立于 V2ChatContent.tsx，保持操作逻辑分离。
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
  /** 话题 ID（用于分支切换 API） */
  topicId?: string;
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
  const { uiMessages, onSendMessage, onStopGeneration, refresh, topicMessagesCache, localDeleteMessage, topicId } = params;

  // info 重新生成：找到目标 user 消息，创建 sibling 分支，注入 reservedMessages，再发送 SSE 流
  // info 对齐 Cherry Studio 分支模型：不删除旧消息，创建新分支
  const handleRegenerate = useCallback<V2ChatOverrides['regenerate']>(
    async (messageId) => {
      let target: YuanUIMessage | undefined;

      if (messageId) {
        // info 找到目标消息在列表中的位置
        const msgIdx = uiMessages.findIndex((m) => m.id === messageId);
        if (msgIdx === -1) return;
        const targetMsg = uiMessages[msgIdx];
        if (targetMsg.role === 'user') {
          // info 目标本身就是 user 消息，直接使用
          target = targetMsg;
        } else {
          // info 目标是 assistant 消息，向前查找上一条 user 消息
          for (let i = msgIdx - 1; i >= 0; i--) {
            if (uiMessages[i].role === 'user') {
              target = uiMessages[i];
              break;
            }
          }
        }
      } else {
        // info 默认最后一条 user 消息
        for (let i = uiMessages.length - 1; i >= 0; i--) {
          if (uiMessages[i].role === 'user') {
            target = uiMessages[i];
            break;
          }
        }
      }

      if (!target?.content) return;

      try {
        // info 1. 调用 POST /messages/:id/siblings 创建 sibling 分支
        const response = await fetch(`/api/ai/messages/${target.id}/siblings`, {
          method: 'POST',
        });

        if (!response.ok) {
          throw new Error(`Create sibling failed: ${response.status}`);
        }

        const { message: newMessage, siblingsGroup } = await response.json();

        // info 2. 注入 reservedMessages 到 SWR 缓存
        topicMessagesCache.seedReservedMessages([newMessage, ...(siblingsGroup ?? [])]);

        // info 3. 发送 SSE 流请求（父组件负责将 parentAnchorId 传递给 SSE 传输层）
        // TODO: 将 target.id 作为 parentAnchorId 传递给 SSE transport
        onSendMessage(target.content);

        // info 4. 刷新消息列表
        void refresh();
      } catch (error) {
        console.error('Regenerate failed:', error);
        // info 失败时回滚缓存
        await topicMessagesCache.rollbackBranch();
      }
    },
    [uiMessages, onSendMessage, topicMessagesCache, refresh],
  );

  // info 切换活跃分支：调用后端 API 切换话题的活跃分支路径
  const handleSetActiveBranch = useCallback(
    async (throughNodeId: string) => {
      if (!topicId) {
        console.warn('[useV2ChatOverrides] setActiveBranch: topicId is required');
        return;
      }
      try {
        const response = await fetch(`/api/ai/topics/${topicId}/setActiveBranch`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ nodeId: throughNodeId }),
        });

        if (!response.ok) {
          throw new Error(`Set active branch failed: ${response.status}`);
        }

        // info 刷新消息列表以获取新的活跃分支数据
        void refresh();
      } catch (error) {
        console.error('Set active branch failed:', error);
      }
    },
    [topicId, refresh],
  );

  // info 重发：与 regenerate 语义相同（创建 sibling 分支后发送 SSE 流）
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
      if (!target?.content) return;

      try {
        // info 1. 调用 POST /messages/:id/siblings 创建 sibling 分支（携带编辑后的内容）
        // info 无编辑内容时传空 body，后端使用源消息内容
        const response = await fetch(`/api/ai/messages/${target.id}/siblings`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({}),
        });

        if (!response.ok) {
          throw new Error(`Resend sibling failed: ${response.status}`);
        }

        const { message: newMessage, siblingsGroup } = await response.json();

        // info 2. 注入 reservedMessages 到 SWR 缓存
        topicMessagesCache.seedReservedMessages([newMessage, ...(siblingsGroup ?? [])]);

        // info 3. 发送 SSE 流请求
        onSendMessage(target.content);

        // info 4. 刷新消息列表
        void refresh();
      } catch (error) {
        console.error('Resend failed:', error);
        await topicMessagesCache.rollbackBranch();
      }
    },
    [uiMessages, onSendMessage, topicMessagesCache, refresh],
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
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        parts: [{ type: 'text', text: newContent, id: `${messageId}-text`, timestamp: Date.now() }] as any,
      });
      try {
        await topicMessagesCache.patchMessageTrigger(messageId, {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          parts: [{ type: 'text', text: newContent, id: `${messageId}-text`, timestamp: Date.now() }] as any,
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
      setActiveBranch: handleSetActiveBranch,
      deleteMessage: handleDeleteMessage,
      deleteMessageGroup: handleDeleteMessageGroup,
      pause: handlePause,
      refresh,
      editMessage: handleEditMessage,
      clearTopicMessages: handleClearTopicMessages,
    }),
    [handleRegenerate, handleResend, handleSetActiveBranch, handleDeleteMessage, handleDeleteMessageGroup, handlePause, refresh, handleEditMessage, handleClearTopicMessages],
  );

  return { overrides };
}