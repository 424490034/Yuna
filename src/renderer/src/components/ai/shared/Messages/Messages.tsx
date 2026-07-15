// info 消息列表主容器 — 使用 XMessageList（基于 MessageVirtualList）渲染消息列表
import React, { useCallback } from 'react';
// 消息列表 Props 类型
import type { MessagesProps } from './types';
// 消息数据类型
import type { YuanUIMessage } from '../types/message';
// XMessageList 组件
import { XMessageList } from './components/XMessageList/XMessageList';
// 上下文 hooks
import { useV2Chat, useTranslationOverlaySetter } from '../context';

/**
 * Messages 组件 — 消息列表主容器
 * 构建 callback 并委托 XMessageList 渲染
 */
const Messages: React.FC<MessagesProps> = ({
  messages,
  isStreaming,
  loadOlder,
  hasOlder,
  topicId,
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
  // Task 1: XBubbleFooter 增强
  onExport,
  onLike,
  onSplit,
  onPause,
  onModelSelect,
  // Task 2: MultiSelectActionBar 增强
  onSaveSelected,
  onCopySelected,
  // Task 4: MessageListLoading 骨架屏
  isLoading,
  // Task 8: MessageAnchorLine 锚点线
  activeAnchorId,
  onAnchorNavigate,
  // Task 9: CompactionAnchorBlock 压缩锚点
  compactionAnchorLabel,
  // Task 10: MessageNavigation 浮动导航
  showMessageNavigation,
  onNavScrollToTop,
  onNavScrollToBottom,
  onNavNavigate,
}) => {
  // info V2 聊天写侧操作句柄
  const overrides = useV2Chat();
  // info 翻译覆盖层 setter
  const translationSetter = useTranslationOverlaySetter();

  // info 编辑保存回调
  const onSaveEditCallback = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
    },
    [overrides],
  );

  // info 编辑保存并重发回调
  const onResendEditCallback = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
      await overrides?.resend(id);
    },
    [overrides],
  );

  // info 重新生成回调
  const onRegenerateCallback = useCallback(
    (msg: YuanUIMessage) => {
      overrides?.regenerate(msg.id);
    },
    [overrides],
  );

  // info 翻译回调
  const onTranslateCallback = useCallback(
    (msg: YuanUIMessage) => {
      if (!msg.content || !translationSetter) return;
      translationSetter.setTranslationOverlay(msg.id, {
        sourceText: msg.content,
        translatedText: '',
        targetLang: 'zh',
      });
    },
    [translationSetter],
  );

  // info 删除回调
  const onDeleteCallback = useCallback(
    (msg: YuanUIMessage) => {
      overrides?.deleteMessage(msg.id);
    },
    [overrides],
  );

  return (
    <XMessageList
      messages={messages}
      isStreaming={isStreaming}
      topicId={topicId}
      loadOlder={loadOlder}
      hasOlder={hasOlder}
      placeholder={placeholder}
      onPromptClick={onPromptClick}
      extraActions={extraActions}
      onCopy={onCopy}
      onRegenerate={onRegenerate ?? onRegenerateCallback}
      onTranslate={onTranslate ?? onTranslateCallback}
      onEdit={onEdit}
      onDelete={onDelete ?? onDeleteCallback}
      onCustomAction={onCustomAction}
      onSaveEdit={onSaveEdit ?? onSaveEditCallback}
      onResendEdit={onResendEdit ?? onResendEditCallback}
      // Task 1: XBubbleFooter 增强
      onExport={onExport}
      onLike={onLike}
      onSplit={onSplit}
      onPause={onPause}
      onModelSelect={onModelSelect}
      // Task 2: MultiSelectActionBar 增强
      onSaveSelected={onSaveSelected}
      onCopySelected={onCopySelected}
      // Task 4: MessageListLoading 骨架屏
      isLoading={isLoading}
      // Task 8: MessageAnchorLine 锚点线
      activeAnchorId={activeAnchorId}
      onAnchorNavigate={onAnchorNavigate}
      // Task 9: CompactionAnchorBlock 压缩锚点
      compactionAnchorLabel={compactionAnchorLabel}
      // Task 10: MessageNavigation 浮动导航
      showMessageNavigation={showMessageNavigation}
      onNavScrollToTop={onNavScrollToTop}
      onNavScrollToBottom={onNavScrollToBottom}
      onNavNavigate={onNavNavigate}
    />
  );
};

export { Messages };
export default Messages;