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
}) => {
  // info V2 聊天写侧操作句柄
  const overrides = useV2Chat();
  // info 翻译覆盖层 setter
  const translationSetter = useTranslationOverlaySetter();

  // info 编辑保存回调
  const onSaveEdit = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
    },
    [overrides],
  );

  // info 编辑保存并重发回调
  const onResendEdit = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
      await overrides?.resend(id);
    },
    [overrides],
  );

  // info 重新生成回调
  const onRegenerate = useCallback(
    (msg: YuanUIMessage) => {
      overrides?.regenerate(msg.id);
    },
    [overrides],
  );

  // info 翻译回调
  const onTranslate = useCallback(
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
  const onDelete = useCallback(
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
      onRegenerate={onRegenerate}
      onTranslate={onTranslate}
      onDelete={onDelete}
      onSaveEdit={onSaveEdit}
      onResendEdit={onResendEdit}
    />
  );
};

export { Messages };
export default Messages;

