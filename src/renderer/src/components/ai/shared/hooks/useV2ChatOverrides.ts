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
import type {
  PersistentMessage,
  PersistentMessagePart,
} from '../../../../../../main/utils/aiRuntime/core/session/types';
import type { YuanMessagePart } from '../types/parts';
import { useCallback, useMemo } from 'react';
import {
  useEdgeAIMessagesCreateSibling,
  useEdgeAIMessagesSetActiveBranch,
} from '../../../../apis/aiRuntime/edge';

/** useV2ChatOverrides 的入参 */
interface UseV2ChatOverridesParams {
  /** 当前所有消息 */
  uiMessages: YuanUIMessage[];
  /** 发送消息回调（用于重发 / 重新生成，capabilities 可携带 parentAnchorId 供 SSE 传输层使用） */
  onSendMessage: (
    text: string,
    modelId?: string,
    capabilities?: Record<string, unknown>,
  ) => void;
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
  /**
   * 重新生成分支策略（默认 'sibling' 保持既有行为）：
   * - 'sibling'：渲染端先调 createSibling 创建 user 分支再重发（DB 消息列表模式）
   * - 'anchor'：对齐 cherry-studio regenerate-message 语义，直接以目标 user 消息为锚点重发，
   *   由主进程在锚点下创建 assistant 兄弟占位（本地消息模式，依赖渲染端 ID == DB ID）
   */
  regenerateMode?: 'sibling' | 'anchor';
  /**
   * 原位重发回调（anchor 模式优先使用）：由 useAiChat.regenerateFrom 提供，
   * 修剪本地列表到锚点 user 并原位重发，避免 UI 出现重复 user 气泡；缺省时退化为 onSendMessage + parentAnchorId
   */
  onRegenerateFrom?: (anchorMessageId: string) => void;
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
export function useV2ChatOverrides(
  params: UseV2ChatOverridesParams,
): UseV2ChatOverridesResult {
  const {
    uiMessages,
    onSendMessage,
    onStopGeneration,
    refresh,
    topicMessagesCache,
    localDeleteMessage,
    topicId,
    regenerateMode = 'sibling',
    onRegenerateFrom,
  } = params;

  // info 使用 API hooks 替代原始 fetch
  const { createSibling: createSiblingApi } = useEdgeAIMessagesCreateSibling();
  const { setActiveBranch: setActiveBranchApi } =
    useEdgeAIMessagesSetActiveBranch();

  // info 重新生成：找到目标 user 消息，创建 sibling 分支，注入 reservedMessages，再发送 SSE 流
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

      // info anchor 模式（对齐 cherry-studio regenerate-message 语义）：不创建 user 分支，
      // 直接以目标 user 消息为锚点重发，主进程在锚点下创建 assistant 兄弟占位
      if (regenerateMode === 'anchor') {
        // info 优先使用 useAiChat 的原位重发（修剪本地列表，UI 无重复气泡）
        if (onRegenerateFrom) {
          onRegenerateFrom(target.id);
        } else {
          onSendMessage(target.content, undefined, {
            parentAnchorId: target.id,
          });
        }
        void refresh();
        return;
      }

      try {
        // info 1. 调用 createSibling API 创建 sibling 分支
        const response = await createSiblingApi({ id: target.id });
        const { message: newMessage, siblingsGroup } = response.data.data;

        // info 2. 注入 reservedMessages 到 SWR 缓存
        topicMessagesCache.seedReservedMessages([
          newMessage,
          ...(siblingsGroup ?? []),
        ] as PersistentMessage[]);

        // info 3. 发送 SSE 流请求，携带新 sibling 消息 ID 作为 parentAnchorId
        // info 将 parentAnchorId 传递给 SSE transport，确保后端将新响应关联到新分支
        onSendMessage(target.content, undefined, {
          parentAnchorId: newMessage.id,
        });

        // info 4. 刷新消息列表
        void refresh();
      } catch (error) {
        console.error('Regenerate failed:', error);
        // info 失败时回滚缓存
        await topicMessagesCache.rollbackBranch();
      }
    },
    [
      uiMessages,
      onSendMessage,
      topicMessagesCache,
      refresh,
      createSiblingApi,
      regenerateMode,
      onRegenerateFrom,
    ],
  );

  // info 切换活跃分支：调用后端 API 切换话题的活跃分支路径
  const handleSetActiveBranch = useCallback(
    async (throughNodeId: string) => {
      if (!topicId) {
        console.warn(
          '[useV2ChatOverrides] setActiveBranch: topicId is required',
        );
        return;
      }
      try {
        await setActiveBranchApi({ topicId, nodeId: throughNodeId });

        // info 刷新消息列表以获取新的活跃分支数据
        void refresh();
      } catch (error) {
        console.error('Set active branch failed:', error);
      }
    },
    [topicId, refresh, setActiveBranchApi],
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
        // info 1. 调用 createSibling API 创建 sibling 分支
        const response = await createSiblingApi({ id: target.id });
        const { message: newMessage, siblingsGroup } = response.data.data;

        // info 2. 注入 reservedMessages 到 SWR 缓存
        topicMessagesCache.seedReservedMessages([
          newMessage,
          ...(siblingsGroup ?? []),
        ] as PersistentMessage[]);

        // info 3. 发送 SSE 流请求，携带新 sibling 消息 ID 作为 parentAnchorId
        onSendMessage(target.content, undefined, {
          parentAnchorId: newMessage.id,
        });

        // info 4. 刷新消息列表
        void refresh();
      } catch (error) {
        console.error('Resend failed:', error);
        await topicMessagesCache.rollbackBranch();
      }
    },
    [uiMessages, onSendMessage, topicMessagesCache, refresh, createSiblingApi],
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
      await topicMessagesCache.seedOptimisticBranch((items) =>
        topicMessagesCache.branchWithoutIds(items, idsToRemove),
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
  const handleDeleteMessageGroup = useCallback<
    V2ChatOverrides['deleteMessageGroup']
  >(
    async (id: string) => {
      // info 有本地回调时直接调用（无 SWR 场景）
      if (localDeleteMessage) {
        localDeleteMessage(id);
        return;
      }
      const targetIdx = uiMessages.findIndex((m) => m.id === id);
      if (targetIdx === -1) return;
      const idsToRemove = new Set(uiMessages.slice(targetIdx).map((m) => m.id));
      await topicMessagesCache.seedOptimisticBranch((items) =>
        topicMessagesCache.branchWithoutIds(items, idsToRemove),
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
        parts: [
          {
            type: 'text',
            text: newContent,
          },
        ] as PersistentMessagePart[],
      });
      try {
        await topicMessagesCache.patchMessageTrigger(messageId, {
          parts: [
            {
              type: 'text',
              text: newContent,
              id: `${messageId}-text`,
              timestamp: Date.now(),
            },
          ] as YuanMessagePart[],
        });
        void refresh();
      } catch (_err) {
        await topicMessagesCache.rollbackBranch();
      }
    },
    [topicMessagesCache, refresh],
  );

  // info 清空话题消息 — 乐观清空缓存 + API 调用 + 失败回滚
  const handleClearTopicMessages = useCallback<
    V2ChatOverrides['clearTopicMessages']
  >(async () => {
    // info 乐观清空 SWR 缓存
    await topicMessagesCache.clearBranchCache();
    try {
      await topicMessagesCache.clearTopicTrigger();
    } catch (_err) {
      // info 失败回滚
      await topicMessagesCache.rollbackBranch();
    }
  }, [topicMessagesCache]);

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
    [
      handleRegenerate,
      handleResend,
      handleSetActiveBranch,
      handleDeleteMessage,
      handleDeleteMessageGroup,
      handlePause,
      refresh,
      handleEditMessage,
      handleClearTopicMessages,
    ],
  );

  return { overrides };
}
