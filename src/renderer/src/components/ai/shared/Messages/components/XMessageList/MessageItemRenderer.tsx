// info MessageItemRenderer - 单条消息渲染组件
// info 从 XMessageList 提取，负责编辑模式、多选模式和正常模式的渲染分支
// info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props 层层传递
import React from 'react';
import { Checkbox } from 'antd';
import { XBubble } from '../XBubble/XBubble';
import { MessageEditor } from '../../MessageEditor';
import type { XBubbleExtraAction } from '../XBubble/XBubble.types';
import type { YuanUIMessage } from '../../../types/message';
import * as S from './XMessageList.styles';

// info MessageItemRenderer Props 定义
// info 仅保留数据 props 和编辑相关回调，操作回调通过 XBubbleFooterActionContext 获取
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
  // info 编辑保存回调
  onSaveEdit?: (messageId: string, content: string) => Promise<void>;
  // info 编辑保存并重发回调
  onResendEdit?: (messageId: string, content: string) => Promise<void>;
  // info 取消编辑
  onCancelEdit?: () => void;
  // info 切换选择回调
  onToggleSelection: (id: string) => void;
  // info 是否显示骨架屏占位块（流式无内容时在气泡内容区渲染）
  showPlaceholder?: boolean;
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
  onSaveEdit,
  onResendEdit,
  onCancelEdit,
  onToggleSelection,
  showPlaceholder,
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

  // info 构建 XBubble 元素 — 操作回调通过 Context 获取，不再通过 props 传递
  const bubble = (
    <XBubble
      message={messageForBubble}
      isStreaming={isLastAssistant && isStreaming}
      isLastAssistant={isLastAssistant}
      extraActions={extraActions}
      showPlaceholder={showPlaceholder}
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
