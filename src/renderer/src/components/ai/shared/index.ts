// info 共享类型
export type {
  ChatMessage,
  MessageRole,
  SkillInfo,
} from './types';

// info 统一 AI 对话 Hook
export { useAiChat } from './hooks/useAiChat';
export type {
  UseAiChatResult,
  AiChatMessage,
  AiChatSseEvent,
} from './hooks/useAiChat';

// info AI SDK Chat + useChat 包装（基于 @ai-sdk/react）
export { useChatWithHistory } from './hooks/useChatWithHistory';
export type {
  UseChatWithHistoryReturn,
  ChatHistoryMessage,
} from './hooks/useChatWithHistory';

// info 流式覆盖层 hook（基于 ai readUIMessageStream）
export { useExecutionOverlay } from './hooks/useExecutionOverlay';
export type {
  ExecutionOverlayApi,
  ExecutionFinishEvent,
} from './hooks/useExecutionOverlay';

// info 核心组件
export { SkillPicker } from './SkillPicker';
export { AiPanelLayout } from './AiPanelLayout';
export { AiFloatingButton } from './AiFloatingButton';

// info 辅助组件
export { ContextCard } from './ContextCard';
export { AiDisplayToggle } from './AiDisplayToggle';
export { ThinkBlock } from './ThinkBlock';

// info AiChatPanel 类型（共享给 V2ChatContent 及业务侧使用）
export type {
  AiChatPanelConfig,
  PromptGroupConfig,
} from './AiChatPanel/types';

// info 文件附件类型
export type { FileUIPart } from './Messages/Inputbar';

// info V2 新架构聊天面板（F18-F22 整合入口）
export { V2ChatContent, V2ChatContentChat } from './V2ChatContent';
export type { V2ChatContentChatProps } from './V2ChatContent';

// info 新架构 Messages + Inputbar 组件（F21）
export { Messages, BubbleContent } from './Messages';
export { Inputbar } from './Messages/Inputbar';

// info 新架构 Context Provider 层（F22）
export {
  PartsProvider,
  RefreshProvider,
  SiblingsProvider,
  V2ChatOverridesProvider,
  usePartsMap,
  useRefresh,
  useSiblings,
  useV2Chat,
} from './context';

// info 通用会话管理类型
export type { UseConversationSessions } from './hooks/useConversationSessions';

// info 通用标题栏组件（含历史会话 popover + 新建 + 关闭）
export { ConversationToolbar } from './ConversationToolbar';
export type { ConversationToolbarProps } from './ConversationToolbar';
