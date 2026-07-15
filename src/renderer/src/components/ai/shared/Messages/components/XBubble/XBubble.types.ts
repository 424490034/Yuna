// info XBubble 类型定义 — 消息气泡组件 Props 和辅助类型
import type { ReactNode } from 'react';
import type { YuanUIMessage } from '../../../types/message';

// info 外部自定义操作项定义
export interface XBubbleExtraAction {
  // info 操作项唯一标识
  key: string;
  // info 操作项图标
  icon?: ReactNode;
  // info 操作项标签文本
  label?: string;
  // info 是否为危险操作（红色高亮）
  danger?: boolean;
}

// info XBubble 组件 Props
export interface XBubbleProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否正在流式输出
  isStreaming: boolean;
  // info 是否为最后一条 assistant 消息（控制 footer 可见性）
  isLastAssistant?: boolean;
  // info 外部自定义操作项注入到 footer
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
  // info 新建分支回调（透传给 SiblingNavigator）
  onNewBranch?: (message: YuanUIMessage) => void;
  // info 自定义操作项点击回调 — 透传给 XBubbleFooter，点击非内置操作时触发
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
}
