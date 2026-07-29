// info XBubble 类型定义 — 消息气泡组件 Props 和辅助类型
// info 操作回调通过 XBubbleFooterActionContext 传递，不再通过 props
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
// info 操作回调通过 XBubbleFooterActionContext 获取，不在此处定义
export interface XBubbleProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 是否正在流式输出
  isStreaming: boolean;
  // info 是否为最后一条 assistant 消息（控制 footer 可见性）
  isLastAssistant?: boolean;
  // info 外部自定义操作项注入到 footer
  extraActions?: XBubbleExtraAction[];
  // info 新建分支回调（透传给 SiblingNavigator）— 保持 prop 传递，非通用操作回调
  onNewBranch?: (message: YuanUIMessage) => void;
  // info 是否显示骨架屏占位块（流式无内容时在 BubbleContent 内部渲染）
  showPlaceholder?: boolean;
  /** 导出单条消息为 Markdown */
  onExportMarkdown?: (message: YuanUIMessage) => void;
  /** 导出单条消息为 Markdown（含思维链） */
  onExportMarkdownWithReasoning?: (message: YuanUIMessage) => void;
}