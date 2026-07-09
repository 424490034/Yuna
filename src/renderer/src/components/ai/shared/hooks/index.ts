// info shared/hooks/ — Hooks 层 barrel 导出

// info 统一首问自动建会 + 发送包装（所有 Feature 共用）
export { useEnsureActiveSessionSend } from './useEnsureActiveSessionSend';
export type {
  UseEnsureActiveSessionSendParams,
  UseEnsureActiveSessionSendResult,
} from './useEnsureActiveSessionSend';

// info 核心对话 hook（基于 @ai-sdk/react Chat + useChat）
export { useChatWithHistory } from './useChatWithHistory';
export type {
  UseChatWithHistoryReturn,
  ChatHistoryMessage,
} from './useChatWithHistory';

// info 流式覆盖层 hook（基于 ai readUIMessageStream）
export { useExecutionOverlay } from './useExecutionOverlay';
export type {
  ExecutionOverlayApi,
  ExecutionFinishEvent,
  UseExecutionOverlayOptions,
} from './useExecutionOverlay';

// info 消息加载 hook（基于 swr useSWRInfinite）
export { useTopicMessages } from './useTopicMessages';
export type { UseTopicMessagesResult } from './useTopicMessages';

// info 客户端 pending 层 hook
export { usePendingMessages } from './usePendingMessages';

// info V2 Chat Overrides 构建器 hook
export { useV2ChatOverrides } from './useV2ChatOverrides';

// info 消息缓存乐观写 hook
export { useTopicMessagesCache } from './useTopicMessagesCache';
export type {
  UseTopicMessagesCacheParams,
  UseTopicMessagesCacheResult,
} from './useTopicMessagesCache';

// info 渲染管线 hook
export { useV2RenderingPipeline } from './useV2RenderingPipeline';
export type {
  V2RenderingPipelineResult,
  UseV2RenderingPipelineParams,
  ProjectedMessage,
  TranslatedContent,
} from './useV2RenderingPipeline';

// info 旧版 hook（已移除 — 请使用 useChatWithHistory + IpcChatTransport）

// info F22 Context 模块（状态管理层）
export {
  PartsProvider,
  usePartsMap,
  useMessageParts,
  useIsMessageStreaming,
  RefreshProvider,
  useRefresh,
  SiblingsProvider,
  useSiblings,
  useMessageSiblings,
  V2ChatOverridesProvider,
  useV2Chat,
  ToolApprovalProvider,
  useToolApproval,
  ChatContextProvider,
  useChatContext,
  TranslationOverlaySetterProvider,
  useTranslationOverlay,
  useTranslationOverlaySetter,
} from '../context';
export type {
  PartsValue,
  RefreshValue,
  SiblingsValue,
  V2ChatOverrides,
  ToolApprovalContextValue,
  ToolApprovalRequest,
  ChatContextValue,
  ChatContextActions,
  TranslationOverlayValue,
  TranslationOverlaySetterValue,
} from '../context';
