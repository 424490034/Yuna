// info shared/types/ — 前端新类型体系 barrel 导出

// info 核心消息类型
export type {
  YuanUIMessage,
  YuanUIMessageMetadata,
  MessageStatus,
  MessageRole,
  MessageStats,
  ModelSnapshot,
} from './message';

// info 消息 Parts 类型
export type {
  TextPart,
  ReasoningPart,
  ToolCallPart,
  ToolResultPart,
  ErrorPart,
  FilePart,
  CitationPart,
  KnowledgeRefPart,
  KnowledgeRefItem,
  SubagentPart,
  DataAgentTaskEventPart,
  AgentTaskEventPartData,
  DataTranslationPart,
  YuanMessagePart,
  YuanDataPartTypes,
} from './parts';

// info Part 工具函数
export {
  isSubagentPart,
  isAgentTaskPart,
  isErrorPart,
  isCitationPart,
  isKnowledgeRefPart,
  isToolCallPart,
  isToolResultPart,
  isTranslationPart,
  getPartTimestamp,
  getPartId,
  toAgentTaskEventPart,
  fromAgentTaskEventPart,
} from './parts';

// info 传输层类型
export type {
  ChatTransport,
  ChatTransportProtocol,
  SendMessagesOptions,
  ReconnectOptions,
  UIMessageChunk,
  StreamChunkPayload,
  ChatRequestOptions,
} from './transport';

// info 兼容映射函数
export {
  toYuanUIMessage,
  fromYuanUIMessage,
  persistentMessageToYuanUIMessage,
} from './compat';

// info F36 审批类型
export type {
  PermissionMode,
  ApprovalDecision,
  ToolApprovalRespondPayload,
  ToolApprovalRequest,
  ToolApprovalState,
  ToolApprovalMatch,
} from './approval';

export {
  APPROVAL_REQUESTED,
  APPROVAL_RESPONDED,
} from './approval';
