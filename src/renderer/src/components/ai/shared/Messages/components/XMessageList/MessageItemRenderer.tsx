// info MessageItemRenderer - 单条消息渲染组件
// info 从 XMessageList 提取，负责编辑模式、多选模式和正常模式的渲染分支
import React from 'react';
import { Checkbox } from 'antd';
import { XBubble } from '../XBubble/XBubble';
import { MessageEditor } from '../../MessageEditor';
import type { XBubbleExtraAction } from '../XBubble/XBubble.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './XMessageList.styles';

// info MessageItemRenderer Props 定义
export interface MessageItemRendererProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否流式
  isStreaming: boolean;
  // info 是否最后一条 assistant
  isLastAssistant: boolean;
  // info 当前编辑消息 ID
  editingId: string | null;
  // info 是否多选模式
  isMultiSelect: boolean;
  // info 已选消息 ID 集合
  selectedIds: Set<string>;
  // info 流式平滑后的文本
  smoothedContent: string;
  // info 外部自定义操作项
  extraActions?: XBubbleExtraAction[];
  // info 复制回调
  onCopy?: (message: YuanUIMessage) => void;
  // info 重新生成回调
  onRegenerate?: (message: YuanUIMessage) => void;
  // info 翻译回调
  onTranslate?: (message: YuanUIMessage) => void;
  // info 编辑回调
  onEdit?: (message: YuanUIMessage) => void;
  // info 删除回调
  onDelete?: (message: YuanUIMessage) => void;
  // info 自定义操作项点击回调 — 透传到 XBubble
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
  // info 编辑保存回调
  onSaveEdit?: (messageId: string, content: string) => Promise<void>;
  // info 编辑保存并重发回调
  onResendEdit?: (messageId: string, content: string) => Promise<void>;
  // info 取消编辑
  onCancelEdit?: () => void;
  // info 切换选择回调
  onToggleSelection: (id: string) => void;
  // ========== Task 1: XBubbleFooter 增强 ==========
  // info 导出回调
  onExport?: (message: YuanUIMessage) => void;
  // info 有用/无用回调
  onLike?: (message: YuanUIMessage) => void;
  // info 分割回调
  onSplit?: (message: YuanUIMessage) => void;
  // info 暂停回调
  onPause?: (message: YuanUIMessage) => void;
  // info 模型选择回调
  onModelSelect?: (message: YuanUIMessage) => void;
}

/**
 * MessageItemRenderer - 单条消息渲染组件
 * 负责根据消息状态选择渲染分支：编辑模式、多选模式或正常模式
 */
export const MessageItemRenderer: React.FC<MessageItemRendererProps> = ({
  message,
  isStreaming,
  isLastAssistant,
  editingId,
  isMultiSelect,
  selectedIds,
  smoothedContent,
  extraActions,
  onCopy,
  onRegenerate,
  onTranslate,
  onEdit,
  onDelete,
  onCustomAction,
  onSaveEdit,
  onResendEdit,
  onCancelEdit,
  onToggleSelection,
  // Task 1: XBubbleFooter 增强回调
  onExport,
  onLike,
  onSplit,
  onPause,
  onModelSelect,
}) => {
  // info 编辑模式渲染 MessageEditor
  if (message.id === editingId) {
    return (
      <MessageEditor
        message={message}
        onSave={onSaveEdit ?? (async () => {})}
        onResend={onResendEdit ?? (async () => {})}
        onCancel={onCancelEdit ?? (() => {})}
      />
    );
  }

  // info 流式中的最后一条 assistant 使用平滑文本
  const messageForBubble: YuanUIMessage =
    isLastAssistant && isStreaming
      ? { ...message, content: smoothedContent }
      : message;

  // info 构建 XBubble 元素
  const bubble = (
    <XBubble
      message={messageForBubble}
      isStreaming={isLastAssistant && isStreaming}
      isLastAssistant={isLastAssistant}
      extraActions={extraActions}
      onCopy={onCopy}
      onRegenerate={onRegenerate}
      onTranslate={onTranslate}
      onEdit={onEdit}
      onDelete={onDelete}
      onCustomAction={onCustomAction}
      // Task 1: 传递 XBubbleFooter 增强回调
      onExport={onExport}
      onLike={onLike}
      onSplit={onSplit}
      onPause={onPause}
      onModelSelect={onModelSelect}
    />
  );

  // info 多选模式包裹 Checkbox
  if (isMultiSelect) {
    return (
      <S.MultiSelectRow>
        <S.CheckboxWrap>
          <Checkbox
            checked={selectedIds.has(message.id)}
            onChange={() => onToggleSelection(message.id)}
          />
        </S.CheckboxWrap>
        <S.MultiSelectContent>{bubble}</S.MultiSelectContent>
      </S.MultiSelectRow>
    );
  }

  // info 正常模式直接返回 XBubble
  return bubble;
};