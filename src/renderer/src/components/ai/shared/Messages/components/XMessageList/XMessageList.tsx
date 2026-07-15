// info XMessageList - 消息虚拟列表组件
// info 基于 MessageVirtualList 封装，替换 Bubble.List，支持虚拟滚动、流式平滑和多选模式
import React, { useCallback, useMemo, useState } from 'react';
import { MessageVirtualList } from '../../../virtualList/MessageVirtualList';
import { XWelcome } from '../XWelcome/XWelcome';
import ChatNavigation from '../../ChatNavigation';
import { Prompt } from '../../Prompt';
import { MultiSelectActionBar } from '../../MultiSelectActionBar';
import { useChatContext } from '../../../context';
import { useStreamingText } from './useStreamingText';
// 占位块组件 - 流式输出无内容时显示骨架屏
import { XPlaceholderBlock } from '../XPlaceholderBlock/XPlaceholderBlock';
// 占位状态自动转换 hook
import { usePlaceholderStatus } from '../XPlaceholderBlock/usePlaceholderStatus';
import { MessageItemRenderer } from './MessageItemRenderer';
import type { XMessageListProps } from './XMessageList.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './XMessageList.styles';

/**
 * XMessageList - 消息虚拟列表组件
 * 基于 MessageVirtualList 封装，替换 Bubble.List
 */
export const XMessageList: React.FC<XMessageListProps> = ({
  messages,
  isStreaming,
  topicId,
  loadOlder,
  hasOlder,
  placeholder,
  onPromptClick,
  extraActions,
  onCopy,
  onRegenerate,
  onTranslate,
  onEdit,
  onDelete,
  onCustomAction,
  onSaveEdit,
  onResendEdit,
}) => {
  // info 当前编辑中的消息 ID
  const [editingId, setEditingId] = useState<string | null>(null);
  // info 多选上下文
  const chatCtx = useChatContext();
  // info 是否多选模式
  const isMultiSelect = chatCtx?.isMultiSelectMode ?? false;
  // info 已选消息 ID 集合
  const selectedIds = useMemo(
    () => chatCtx?.selectedMessageIds ?? new Set<string>(),
    [chatCtx?.selectedMessageIds],
  );
  // info 已选数量
  const selectedCount = chatCtx?.selectedCount ?? 0;

  // info 分离 system 消息，非 system 消息按 createdAt 排序
  const { sysMsgs, items } = useMemo(() => {
    const sys: YuanUIMessage[] = [];
    const list: YuanUIMessage[] = [];
    const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);
    for (const msg of sorted) {
      if (msg.role === 'system') {
        sys.push(msg);
      } else {
        list.push(msg);
      }
    }
    return { sysMsgs: sys, items: list };
  }, [messages]);

  // info 最后一条 assistant 消息 ID
  const lastAssistantId = useMemo(() => {
    const assistants = items.filter((m) => m.role === 'assistant');
    return assistants.length > 0 ? assistants[assistants.length - 1].id : null;
  }, [items]);

  // info 最后一条 assistant 消息（用于流式平滑）
  const lastAssistantMsg = useMemo(() => {
    if (!lastAssistantId) return null;
    return items.find((m) => m.id === lastAssistantId) ?? null;
  }, [items, lastAssistantId]);

  // info 流式文本平滑 - 仅最后一条 assistant 消息在流式时使用
  const smoothedContent = useStreamingText(
    lastAssistantMsg?.content ?? '',
    isStreaming,
    lastAssistantId ?? undefined,
  );

  // info 占位状态 — 流式且最后一条 assistant 消息无文本内容时自动转换 connecting -> thinking
  const placeholderStatus = usePlaceholderStatus(
    isStreaming && !!lastAssistantMsg,
    smoothedContent.trim().length > 0,
  );

  // info 最后一条 user 消息 ID（用于 forceScrollToBottomKey）
  const lastUserMsgId = useMemo(() => {
    const users = items.filter((m) => m.role === 'user');
    return users.length > 0 ? users[users.length - 1].id : undefined;
  }, [items]);

  // info 编辑点击回调
  const handleEdit = useCallback(
    (msg: YuanUIMessage) => {
      setEditingId(msg.id);
      onEdit?.(msg);
    },
    [onEdit],
  );

  // info 编辑保存回调
  const handleSaveEdit = useCallback(
    async (id: string, content: string) => {
      await onSaveEdit?.(id, content);
      setEditingId(null);
    },
    [onSaveEdit],
  );

  // info 编辑保存并重发回调
  const handleResendEdit = useCallback(
    async (id: string, content: string) => {
      await onResendEdit?.(id, content);
      setEditingId(null);
    },
    [onResendEdit],
  );

  // info 取消编辑
  const handleCancelEdit = useCallback(() => setEditingId(null), []);

  // info 切换消息选中状态
  const handleToggleSelection = useCallback(
    (id: string) => chatCtx?.toggleMessageSelection(id),
    [chatCtx],
  );

  // info prompt 点击回调（确保引用稳定，避免每次渲染创建新函数）
  const handlePromptClick = useMemo(
    () => onPromptClick ?? (() => {}),
    [onPromptClick],
  );

  // info 批量删除已选消息
  const handleDeleteSelected = useCallback(async () => {
    if (!chatCtx) return;
    await chatCtx.deleteSelectedMessages(async (ids) => {
      for (const id of ids) {
        const msg = items.find((m) => m.id === id);
        if (msg) onDelete?.(msg);
      }
    });
  }, [chatCtx, items, onDelete]);

  // info 取消多选
  const handleCancelMultiSelect = useCallback(
    () => chatCtx?.exitMultiSelectMode(),
    [chatCtx],
  );

  // info 获取数据项 key
  const getItemKey = useCallback((msg: YuanUIMessage) => msg.id, []);

  // info 渲染单条消息 - 委托给 MessageItemRenderer
  const renderItem = useCallback(
    (msg: YuanUIMessage) => (
      <MessageItemRenderer
        message={msg}
        isStreaming={isStreaming}
        isLastAssistant={msg.id === lastAssistantId}
        editingId={editingId}
        isMultiSelect={isMultiSelect}
        selectedIds={selectedIds}
        smoothedContent={smoothedContent}
        extraActions={extraActions}
        onCopy={onCopy}
        onRegenerate={onRegenerate}
        onTranslate={onTranslate}
        onEdit={handleEdit}
        onDelete={onDelete}
        onCustomAction={onCustomAction}
        onSaveEdit={handleSaveEdit}
        onResendEdit={handleResendEdit}
        onCancelEdit={handleCancelEdit}
        onToggleSelection={handleToggleSelection}
      />
    ),
    [
      editingId,
      isStreaming,
      smoothedContent,
      lastAssistantId,
      isMultiSelect,
      selectedIds,
      extraActions,
      onCopy,
      onRegenerate,
      onTranslate,
      onDelete,
      onCustomAction,
      handleEdit,
      handleSaveEdit,
      handleResendEdit,
      handleCancelEdit,
      handleToggleSelection,
    ],
  );

  return (
    <S.XMessageListRoot>
      {/* 对话导航 - 加载更多旧消息 */}
      <ChatNavigation
        hasOlder={hasOlder}
        isLoading={false}
        onLoadOlder={loadOlder}
      />
      {/* 系统提示消息 */}
      {sysMsgs.map((msg) => (
        <Prompt key={msg.id} message={msg} />
      ))}
      {/* 消息列表 - 空消息时渲染欢迎页，否则渲染虚拟列表 */}
      {items.length === 0 && placeholder ? (
        <XWelcome
          title={placeholder.welcomeTitle}
          description={placeholder.welcomeDescription}
          promptGroups={placeholder.promptGroups}
          onPromptClick={handlePromptClick}
          extractPromptText={placeholder.extractPromptText}
        />
      ) : (
        <>
          <MessageVirtualList
            items={items}
            getItemKey={getItemKey}
            renderItem={renderItem}
            preserveScrollAnchor={isStreaming}
            forceScrollToBottomKey={lastUserMsgId}
            topicId={topicId}
            showScrollToBottomButton
            onReachTop={loadOlder}
            hasMoreTop={hasOlder}
          />
          {/* 流式占位块 — 最后一条 assistant 消息无内容时显示骨架屏 */}
          {placeholderStatus && <XPlaceholderBlock status={placeholderStatus} />}
        </>
      )}
      {/* 多选模式操作栏 */}
      {isMultiSelect && (
        <MultiSelectActionBar
          selectedCount={selectedCount}
          onDelete={handleDeleteSelected}
          onCancel={handleCancelMultiSelect}
        />
      )}
    </S.XMessageListRoot>
  );
};
