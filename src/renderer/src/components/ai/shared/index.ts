// info 共享类型
export type {
  ChatMessage,
  MessageRole,
  ToolCallRecord,
  ToolCallStatus,
  ToolCallState,
  SkillInfo,
  SessionMeta,
  StreamChatState,
  FeatureType,
  FeatureAiPanelProps,
} from './types';

// info 统一 AI 对话 Hook
export { useAiChat } from './hooks/useAiChat';
export type {
  UseAiChatParams,
  UseAiChatResult,
  AiChatMessage,
  AiChatSseEvent,
  PendingApproval,
  AiChatApiFn,
} from './hooks/useAiChat';

// info 工具审批 Hook
export { useToolApprovalState } from './hooks/useToolApproval';
export { useToolApprovalBridge } from './hooks/useToolApprovalBridge';

// info 旧版 hook（已废弃，保留向后兼容）
// useStreamChat 已移除 — 请使用 useChatWithHistory + IpcChatTransport
export { useSkillsLoader } from './hooks/useSkillsLoader';

// info 核心组件
export { SkillPicker } from './SkillPicker';
export { AiPanelLayout } from './AiPanelLayout';
export { AiFloatingButton } from './AiFloatingButton';

// info 辅助组件
export { ToolExecIndicator } from './ToolExecIndicator';
export { ContextCard } from './ContextCard';
export { AiDisplayToggle } from './AiDisplayToggle';
export { ThinkBlock } from './ThinkBlock';

// info AiChatPanel 类型（共享给 V2ChatContent 及业务侧使用）
export type {
  AiChatPanelProps,
  AiChatPanelConfig,
  AttachmentsConfig,
  PromptGroupConfig,
  SenderConfig,
} from './AiChatPanel/types';

// info 文件附件类型（统一为 FileUIPart，向后兼容 AttachedFileInfo 别名）
export type { FileUIPart } from './Messages/Inputbar';
// info AttachedFileInfo 已废弃，统一使用 FileUIPart；保留别名兼容旧代码
export type { AttachedFileInfo } from './Messages/Inputbar';

// info V2 新架构聊天面板（F18-F22 整合入口）
export { V2ChatContent } from './V2ChatContent';
export type { V2ChatContentProps } from './V2ChatContent';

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
export type { UseConversationSessions, ConversationSessionItem } from './hooks/useConversationSessions';

// info 通用标题栏组件（含历史会话 popover + 新建 + 关闭）
export { ConversationToolbar } from './ConversationToolbar';
export type { ConversationToolbarProps } from './ConversationToolbar';
