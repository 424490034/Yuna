import type { ReactNode } from 'react';
import type { GetProp, MenuProps } from 'antd';
import type { Prompts } from '@ant-design/x';
import type { QuickAction, FileUIPart } from '../Messages/Inputbar';
// info AiChatMessage 统一从 useAiChat 导入（避免同名类型冲突）
// info useAiChat 版本是完整版（含 toolParts/tokenUsage/files），AiChatPanel 不再自定义同名类型
import type { AiChatMessage } from '../hooks/useAiChat';
export type { AiChatMessage };

// info 附件配置（外部可选开启）
export interface AttachmentsConfig {
  // info 是否启用附件功能
  enabled: boolean;
  // info 接受的文件类型（如 ".txt,.js,.ts"，不传则接受全部）
  accept?: string;
  // info 最大文件数
  maxCount?: number;
  // info Attachments placeholder 文案
  placeholderText?: string;
}

// info Prompt 组配置
export interface PromptGroupConfig {
  // info Prompt 子项列表
  items: GetProp<typeof Prompts, 'items'>;
  // info 自定义 className
  className?: string;
  // info 子项背景色（暗色主题下使用）
  subItemBackground?: string;
}

// info Sender 配置（由调用方注入模型管理状态）
export interface SenderConfig {
  // info 模型菜单项列表（兼容 antd Dropdown menu.items 类型）
  modelMenuItems: NonNullable<MenuProps['items']>;
  // info 当前选中模型 ID
  selectedModelId: string;
  // info 当前选中模型是否支持视觉/多模态（控制输入框附件显隐，默认 true）
  isVisionModel?: boolean;
  // info 模型切换回调
  onModelChange: (modelId: string) => void;
  // info Sender className
  className?: string;
  // info 额外 footer 内容（在模型切换和 action 之间）
  extraFooter?: (actionNode: ReactNode) => ReactNode;
  // info 快捷操作按钮列表（浮动在输入框上方）
  quickActions?: QuickAction[];
  // info Sender 上方的上下文区域（已选元素 Tag 等）
  contextArea?: ReactNode;
  // info 输入框上方内容（审批栏、提问卡片，渲染在 quickActions 和 Sender 之间）
  aboveSender?: ReactNode;
  // info Sender footer 前缀内容（渲染在模型选择器旁边，如终端模式切换器）
  senderPrefix?: ReactNode;
}

// info AiChatPanel 面板配置
export interface AiChatPanelConfig {
  // info 标题文本（如 "Edge AI 助手"）
  title: string;
  // info 内容渲染器（Edge 用 MarkdownRenderer，Terminal 用纯文本）
  contentRenderer: (content: string) => ReactNode;
  // info Placeholder 配置
  placeholder: {
    // info 欢迎标题
    welcomeTitle: string;
    // info 欢迎描述
    welcomeDescription: string;
    // info Prompt 组列表
    promptGroups: PromptGroupConfig[];
    // info 从 Prompt 项点击事件中提取发送文本
    extractPromptText: (
      info: GetProp<typeof Prompts, 'onItemClick'> extends (info: infer I) => void
        ? I
        : never,
    ) => string | undefined;
  };
  // info 重新生成回调
  onRegenerate: () => void;
  // info Sender 配置（模型管理由调用方注入）
  sender: SenderConfig;
  // info ChatArea 额外内容（上下文卡片等）
  extraChatAreaContent?: ReactNode;
  // info 额外错误信息
  extraErrors?: ReactNode;
  // info 关闭面板回调（存在时在标题栏渲染关闭按钮）
  onClose?: () => void;
  // info 附件配置（可选开启文件上传功能）
  attachments?: AttachmentsConfig;
}

// info AiChatPanel 组件 Props
export interface AiChatPanelProps {
  // info 面板配置
  config: AiChatPanelConfig;
  // info 消息列表
  messages: AiChatMessage[];
  // info 流式状态
  isStreaming: boolean;
  // info 对话错误
  error: string | null;
  // info 发送消息回调（files 为可选附件列表，类型对齐 useAiChat 的 FileUIPart）
  onSendMessage: (message: string, modelId?: string, files?: FileUIPart[]) => void;
  // info 停止生成回调
  onStopGeneration: () => void;
}
