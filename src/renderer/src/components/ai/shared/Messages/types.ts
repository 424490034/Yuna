// info Messages 组件共享类型定义
import type { YuanUIMessage } from '../types/message';
import type { YuanMessagePart } from '../types/parts';
// info Prompt 组配置类型（复用 AiChatPanel 定义）
import type { PromptGroupConfig } from '../AiChatPanel/types';
// info XWelcome 点击事件信息类型
import type { PromptItemClickInfo } from './components/XWelcome/XWelcome.types';
// info XBubble 自定义操作项类型
import type { XBubbleExtraAction } from './components/XBubble/XBubble.types';

// info 空状态欢迎页配置
export interface MessagesPlaceholderConfig {
  // info 欢迎标题
  welcomeTitle: string;
  // info 欢迎描述
  welcomeDescription: string;
  // info Prompt 组列表
  promptGroups: PromptGroupConfig[];
  // info 从 Prompt 项点击事件中提取发送文本
  extractPromptText: (info: PromptItemClickInfo) => string | undefined;
}

// info 消息列表 Props
export interface MessagesProps {
  // info 话题 ID
  topicId: string;
  // info 消息列表
  messages: YuanUIMessage[];
  // info 是否流式中
  isStreaming: boolean;
  // info 加载更多旧消息
  loadOlder: () => void;
  // info 是否有更多旧消息
  hasOlder: boolean;
  // info 空状态欢迎页配置（可选，传入后消息为空时渲染欢迎页）
  placeholder?: MessagesPlaceholderConfig;
  // info 点击 prompt 项时的回调（发送文本）
  onPromptClick?: (text: string) => void;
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
  // info 自定义操作项回调
  onCustomAction?: (actionKey: string, message: YuanUIMessage) => void;
  // info 编辑保存回调
  onSaveEdit?: (messageId: string, content: string) => Promise<void>;
  // info 编辑保存并重发回调
  onResendEdit?: (messageId: string, content: string) => Promise<void>;
  // ========== Task 1: XBubbleFooter 增强 ==========
  onExport?: (message: YuanUIMessage) => void;
  onLike?: (message: YuanUIMessage) => void;
  onSplit?: (message: YuanUIMessage) => void;
  onPause?: (message: YuanUIMessage) => void;
  onModelSelect?: (message: YuanUIMessage) => void;
  // ========== Task 2: MultiSelectActionBar 增强 ==========
  onSaveSelected?: () => void;
  onCopySelected?: () => void;
  // ========== Task 4: MessageListLoading 骨架屏 ==========
  isLoading?: boolean;
  // ========== Task 8: MessageAnchorLine 锚点线 ==========
  activeAnchorId?: string | null;
  onAnchorNavigate?: (messageId: string) => void;
  // ========== Task 9: CompactionAnchorBlock 压缩锚点 ==========
  compactionAnchorLabel?: string;
  // ========== Task 10: MessageNavigation 浮动导航 ==========
  showMessageNavigation?: boolean;
  onNavScrollToTop?: () => void;
  onNavScrollToBottom?: () => void;
  onNavNavigate?: (messageId: string) => void;
}

// info 单条消息 Props
export interface MessageProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 所属话题 ID
  topicId: string;
  // info 是否正在流式输出
  isStreaming: boolean;
  // info 是否多选模式
  isMultiSelectMode?: boolean;
  // info 滚动到可视区回调
  onScrollIntoView?: () => void;
}

// info 消息头部 Props
export interface MessageHeaderProps {
  // info 消息角色
  role: 'user' | 'assistant' | 'system';
  // info 模型快照
  modelSnapshot?: YuanUIMessage['metadata']['modelSnapshot'];
  // info 创建时间 ISO 字符串
  createdAt?: string;
  // info 消息状态
  status?: string;
}

// info 消息操作菜单 Props
export interface MessageMenubarProps {
  // info 消息数据
  message: YuanUIMessage;
  // info 重新生成回调
  onRegenerate?: () => void;
  // info 删除回调
  onDelete?: () => void;
  // info 复制回调
  onCopy?: () => void;
  // info 编辑回调（仅 user 消息）
  onEdit?: () => void;
}

// info PartsRenderer Props — Part-first 渲染路由核心
export interface PartsRendererProps {
  // info 消息数据（含 parts 数组）
  message: YuanUIMessage;
  // info 是否正在流式输出
  isStreaming: boolean;
  // info F36: 话题 ID（用于审批流程）
  topicId: string;
}

// info MainTextBlock Props
export interface MainTextBlockProps {
  // info 文本 part
  part: Extract<YuanMessagePart, { type: 'text' }>;
  // info 是否正在流式输出
  isStreaming: boolean;
}

// info ThinkingBlock Props
export interface ThinkingBlockProps {
  // info 推理/思考 part
  part: Extract<YuanMessagePart, { type: 'reasoning' }>;
  // info 是否正在流式输出
  isStreaming: boolean;
}

// info ToolBlockGroup Props
export interface ToolBlockGroupProps {
  // info 工具调用类 parts（tool-call / tool-result）
  parts: Extract<YuanMessagePart, { type: 'tool-call' | 'tool-result' }>[];
  // info 是否正在流式输出
  isStreaming: boolean;
  // info F36: 话题 ID（用于审批 IPC 通信）
  topicId: string;
}

// info ErrorBlock Props
export interface ErrorBlockProps {
  // info 错误 part
  part: Extract<YuanMessagePart, { type: 'error' }>;
  // info 重试回调
  onRetry?: () => void;
}

// info PlaceholderBlock Props（无特定 props，纯占位）
export type PlaceholderBlockProps = Record<string, never>;

// info AnimatedBlockWrapper Props
export interface AnimatedBlockWrapperProps {
  // info 子元素
  children: React.ReactNode;
  // info 是否启用流式动画
  isStreaming: boolean;
  // info 分块索引（用于 stagger 延迟）
  index: number;
}

// info CitationsList Props
export interface CitationsListProps {
  // info 引用类 parts
  parts: Extract<YuanMessagePart, { type: 'citation' }>[];
}

// info 分组条目类型
export type GroupedPartEntry =
  | { kind: 'single'; part: YuanMessagePart; index: number }
  | { kind: 'group'; type: string; parts: YuanMessagePart[]; startIndex: number };
