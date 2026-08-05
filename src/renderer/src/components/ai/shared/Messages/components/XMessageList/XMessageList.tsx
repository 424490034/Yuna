// info XMessageList - 消息虚拟列表组件
// info 基于 MessageVirtualList 封装，替换 Bubble.List，支持虚拟滚动、流式平滑和多选模式
// info 支持通过 siblingsGroupId 将多条消息分组为多模型并排对比布局
// info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props 层层传递
import React, { useCallback, useMemo, useState } from 'react';
import { MessageVirtualList } from '../../../virtualList/MessageVirtualList';
import { XWelcome } from '../XWelcome/XWelcome';
import ChatNavigation from '../../ChatNavigation';
import { Prompt } from '../../Prompt';
import { MultiSelectActionBar } from '../../MultiSelectActionBar';
import { useChatContext } from '../../../context';
import { useSiblings } from '../../../context/SiblingsContext';
import { useV2Chat } from '../../../context/V2ChatContext';
import { useStreamingText } from './useStreamingText';
// 占位状态自动转换 hook
import { usePlaceholderStatus } from '../XPlaceholderBlock/usePlaceholderStatus';
import { MessageItemRenderer } from './MessageItemRenderer';
import { MessageGroup } from '../MessageGroup/MessageGroup';
// Task 4: 消息列表初始加载骨架屏
import { MessageListLoading } from '../MessageListLoading/MessageListLoading';
// Task 8: 消息锚点线
import { MessageAnchorLine } from '../MessageAnchorLine/MessageAnchorLine';
// Task 10: 消息浮动导航面板
import { MessageNavigation } from '../MessageNavigation/MessageNavigation';
// Task 9: 上下文压缩锚点分隔线
import { CompactionAnchorBlock } from '../CompactionAnchorBlock/CompactionAnchorBlock';
// info 操作回调 Context — 嵌套 Provider 用于注入 onEdit（编辑模式本地状态）
import { XBubbleFooterActionProvider, useXBubbleFooterActions } from '../XBubble/XBubbleFooterActionContext';
// Phase 1: 消息进入动画 hook
import { useMessageEnterMotionIds } from '../../motion/messageEnterMotion';
// Phase 1: 编辑上下文 — 管理编辑状态，替代本地 useState
import { EditingProvider } from '../../context/EditingContext';
// Phase 4: 消息流可视化
import { FlowViewPanel } from '../Flow/FlowViewPanel';
import type { XMessageListProps } from './XMessageList.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './XMessageList.styles';

// info 虚拟列表项类型：单条消息 | 多模型组
type VirtualListItem =
  | { type: 'single'; message: YuanUIMessage }
  | { type: 'group'; messages: YuanUIMessage[]; groupId: string };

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
  onCopy: _onCopy,
  onRegenerate: _onRegenerate,
  onTranslate: _onTranslate,
  onEdit,
  onDelete,
  onCustomAction: _onCustomAction,
  onSaveEdit,
  onResendEdit,
  // ========== Task 2: MultiSelectActionBar 增强 ==========
  onSaveSelected,
  onCopySelected,
  // ========== Task 4: MessageListLoading 骨架屏 ==========
  isLoading,
  // ========== Task 8: MessageAnchorLine 锚点线 ==========
  activeAnchorId,
  onAnchorNavigate,
  // ========== Task 9: CompactionAnchorBlock 压缩锚点 ==========
  compactionAnchorLabel,
  // ========== Task 10: MessageNavigation 浮动导航 ==========
  showMessageNavigation,
  onNavScrollToTop,
  onNavScrollToBottom,
  onNavNavigate,
  // ========== Phase 1: 消息进入动画 ==========
  messageStyle = 'bubble',
}) => {
  // info 当前编辑中的消息 ID
  const [editingId, setEditingId] = useState<string | null>(null);
  // info 多选上下文
  const chatCtx = useChatContext();
  // info 多模型兄弟上下文
  const { siblingsMap, activeMessageId, setActiveMessageId } = useSiblings();
  // info V2 Chat 操作覆盖器（用于分支切换时同步后端）
  const v2Chat = useV2Chat();
  // info 是否多选模式
  const isMultiSelect = chatCtx?.isMultiSelectMode ?? false;
  // info 已选消息 ID 集合
  const selectedIds = useMemo(
    () => chatCtx?.selectedMessageIds ?? new Set<string>(),
    [chatCtx?.selectedMessageIds],
  );
  // info 已选数量
  const selectedCount = chatCtx?.selectedCount ?? 0;

  // Phase 1: 消息进入动画 — 检测新消息 ID
  const enteringMessageIds = useMessageEnterMotionIds({
    messages,
    scopeKey: topicId,
  });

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

  // info 对 items 按 siblingsMap 分组，构建虚拟列表项
  const virtualItems = useMemo<VirtualListItem[]>(() => {
    const grouped: VirtualListItem[] = [];
    // 使用 Set<YuanUIMessage[]> 引用去重，避免同组多次添加
    const processedGroups = new Set<YuanUIMessage[]>();

    for (const msg of items) {
      const groupMsgs = siblingsMap[msg.id];
      if (groupMsgs && groupMsgs.length > 1) {
        // 引用去重：同一组数组引用只处理一次
        if (!processedGroups.has(groupMsgs)) {
          processedGroups.add(groupMsgs);
          const groupId = String(msg.metadata?.siblingsGroupId ?? msg.id);
          grouped.push({ type: 'group', messages: groupMsgs, groupId });
        }
      } else {
        grouped.push({ type: 'single', message: msg });
      }
    }
    return grouped;
  }, [items, siblingsMap]);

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

  // info 从父级 Context 获取基础操作回调（regenerate / delete / translate 等）
  const parentFooterActions = useXBubbleFooterActions();

  // info 构建嵌套的 XBubbleFooterActions — 合并父级回调 + 本地 onEdit
  const mergedFooterActions = useMemo(
    () => ({
      ...parentFooterActions,
      // info 编辑按钮进入编辑模式 — 由 XMessageList 本地状态管理
      onEdit: (msg: YuanUIMessage) => {
        setEditingId(msg.id);
        onEdit?.(msg);
      },
    }),
    [parentFooterActions, onEdit],
  );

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
  const getItemKey = useCallback(
    (item: VirtualListItem) =>
      item.type === 'group' ? `group-${item.groupId}` : item.message.id,
    [],
  );

  // info 多模型组选中消息切换
  const handleSelectMessage = useCallback(
    (messageId: string) => {
      setActiveMessageId(messageId);
      // info 同步后端分支状态（静默调用，失败不阻塞 UI）
      v2Chat?.setActiveBranch?.(messageId);
    },
    [setActiveMessageId, v2Chat],
  );

  // info 渲染单个虚拟列表项 - 单条消息或消息组
  // info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props 传递
  const renderItem = useCallback(
    (item: VirtualListItem) => {
      // info 渲染消息项（单条或组内消息），使用嵌套 Provider 注入 onEdit
      const renderMessageItem = (msg: YuanUIMessage, isLast: boolean) => (
        <XBubbleFooterActionProvider actions={mergedFooterActions}>
          <MessageItemRenderer
            message={msg}
            isStreaming={isStreaming && msg.id === lastAssistantId}
            isLastAssistant={isLast}
            editingId={editingId}
            isMultiSelect={isMultiSelect}
            selectedIds={selectedIds}
            smoothedContent={smoothedContent}
            extraActions={extraActions}
            onSaveEdit={handleSaveEdit}
            onResendEdit={handleResendEdit}
            onCancelEdit={handleCancelEdit}
            onToggleSelection={handleToggleSelection}
            // info 流式输出无内容时在气泡内容区显示骨架屏
            showPlaceholder={!!placeholderStatus}
            // Phase 1: 消息进入动画
            enteringMessageIds={enteringMessageIds}
            messageStyle={messageStyle}
          />
        </XBubbleFooterActionProvider>
      );

      if (item.type === 'group') {
        return (
          <MessageGroup
            messages={item.messages}
            layout="fold"
            activeMessageId={activeMessageId}
            onSelectMessage={handleSelectMessage}
            isStreaming={isStreaming}
            isMultiSelectMode={isMultiSelect}
            renderMessage={(msg, _isActive) =>
              renderMessageItem(msg, msg.id === lastAssistantId)
            }
          />
        );
      }

      return renderMessageItem(item.message, item.message.id === lastAssistantId);
    },
    [
      editingId,
      isStreaming,
      smoothedContent,
      lastAssistantId,
      isMultiSelect,
      selectedIds,
      extraActions,
      activeMessageId,
      handleSaveEdit,
      handleResendEdit,
      handleCancelEdit,
      handleToggleSelection,
      handleSelectMessage,
      mergedFooterActions,
      placeholderStatus,
      enteringMessageIds,
      messageStyle,
    ],
  );

  // info 消息 ID 列表（用于锚点线和导航）
  const messageIds = useMemo(() => items.map((m) => m.id), [items]);

  // info 锚点导航点击回调
  const handleAnchorNavigate = useCallback(
    (messageId: string) => {
      onAnchorNavigate?.(messageId);
    },
    [onAnchorNavigate],
  );

  // info 导航消息点击跳转回调
  const handleNavNavigate = useCallback(
    (messageId: string) => {
      onNavNavigate?.(messageId);
    },
    [onNavNavigate],
  );

  // info 初始加载中 — 显示骨架屏
  if (isLoading) {
    return <MessageListLoading />;
  }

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
          {/* Task 9: 上下文压缩锚点 — 标记上下文压缩位置 */}
          {compactionAnchorLabel && <CompactionAnchorBlock label={compactionAnchorLabel} />}
          <EditingProvider>
            <MessageVirtualList
              items={virtualItems}
              getItemKey={getItemKey}
              renderItem={renderItem}
              preserveScrollAnchor={isStreaming}
              forceScrollToBottomKey={lastUserMsgId}
              topicId={topicId}
              showScrollToBottomButton
              onReachTop={loadOlder}
              hasMoreTop={hasOlder}
            />
          </EditingProvider>
          {/* Task 8: 消息锚点线 — 右侧悬浮锚点 */}
          <MessageAnchorLine
            messageIds={messageIds}
            activeMessageId={activeAnchorId ?? null}
            onNavigate={handleAnchorNavigate}
          />
          {/* Task 10: 消息浮动导航面板 */}
          {showMessageNavigation && (
            <MessageNavigation
              messageIds={messageIds}
              activeMessageId={activeAnchorId ?? null}
              onScrollToTop={onNavScrollToTop ?? (() => {})}
              onScrollToBottom={onNavScrollToBottom ?? (() => {})}
              onNavigate={handleNavNavigate}
            />
          )}
          {/* Phase 4: 消息流可视化浮层面板 */}
          <FlowViewPanel
            messages={items}
            onNavigate={handleAnchorNavigate}
          />
        </>
      )}
      {/* 多选模式操作栏 */}
      {isMultiSelect && (
        <MultiSelectActionBar
          selectedCount={selectedCount}
          onDelete={handleDeleteSelected}
          onCancel={handleCancelMultiSelect}
          // Task 2: 传递增强回调
          onSaveSelected={onSaveSelected}
          onCopySelected={onCopySelected}
        />
      )}
    </S.XMessageListRoot>
  );
};