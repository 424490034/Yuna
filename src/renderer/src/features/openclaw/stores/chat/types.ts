import type { ChatRuntimeEvent } from '../../../../../../shared/chat-runtime-events';
import type { SendMessageParams } from './runtime-send-actions';

/** 聊天运行时运行状态 */
export interface ChatRuntimeRunState {
  runId: string;
  sessionKey?: string;
  status: 'running' | 'completed' | 'error' | 'aborted';
  startedAt?: number;
  endedAt?: number;
  assistantText: string;
  thinkingText: string;
  events: ChatRuntimeEvent[];
}

/** Metadata for locally-attached files (not from Gateway) */
export interface AttachedFileMeta {
  fileName: string;
  mimeType: string;
  fileSize: number;
  preview: string | null;
  filePath?: string;
  /** Gateway 输出媒体 URL */
  gatewayUrl?: string;
  /** 文件来源标记 */
  source?: 'user-upload' | 'tool-result' | 'message-ref' | 'gateway-media';
}

/** Raw message from OpenClaw chat.history */
export interface RawMessage {
  role: 'user' | 'assistant' | 'system' | 'toolresult';
  content: unknown; // string | ContentBlock[]
  timestamp?: number;
  id?: string;
  toolCallId?: string;
  toolName?: string;
  details?: unknown;
  isError?: boolean;
  /** Local-only: file metadata for user-uploaded attachments (not sent to/from Gateway) */
  _attachedFiles?: AttachedFileMeta[];
}

/** Content block inside a message */
export interface ContentBlock {
  type:
    | 'text'
    | 'image'
    | 'thinking'
    | 'tool_use'
    | 'tool_result'
    | 'toolCall'
    | 'toolResult';
  text?: string;
  thinking?: string;
  source?: { type: string; media_type?: string; data?: string; url?: string };
  /** Flat image format from Gateway tool results (no source wrapper) */
  data?: string;
  mimeType?: string;
  /** Gateway 输出媒体相对 URL */
  url?: string;
  /** Gateway 输出媒体打开 URL */
  openUrl?: string;
  /** Gateway 输出媒体宽度 */
  width?: number;
  /** Gateway 输出媒体高度 */
  height?: number;
  /** Gateway 输出媒体替代文本 */
  alt?: string;
  id?: string;
  name?: string;
  input?: unknown;
  arguments?: unknown;
  content?: unknown;
}

/** Session from sessions.list */
export interface ChatSession {
  key: string;
  sessionId?: string;
  label?: string;
  displayName?: string;
  derivedTitle?: string;
  /** 最新消息预览 */
  lastMessagePreview?: string;
  thinkingLevel?: string;
  model?: string;
  updatedAt?: number;
  status?: string;
  hasActiveRun?: boolean;
  /** 最后投递消息到该会话的频道来源（如 webchat、feishu、discord） */
  channel?: string;
  /** OpenClaw ACP session cwd, mirrored for display and routing. OpenClaw is the source of truth. */
  workspacePath?: string;
  /** Renderer-local placeholder created by New Chat before ACP has created the backing session. */
  createdLocally?: boolean;
}

/* 模型目录项 */
export interface ModelCatalogItem {
  /* 模型 ID */
  id: string;
  /* 模型显示名称 */
  name?: string;
  /* 提供商 */
  provider?: string;
  /* 上下文窗口大小 */
  contextWindow?: number;
  /* 是否支持推理 */
  supportsReasoning?: boolean;
  /* 是否支持图片 */
  supportsImage?: boolean;
  /* 是否支持文档 */
  supportsDocument?: boolean;
  /* 输入价格（每百万 token） */
  inputPrice?: number;
  /* 输出价格（每百万 token） */
  outputPrice?: number;
}

export interface ToolStatus {
  id?: string;
  toolCallId?: string;
  name: string;
  status: 'running' | 'completed' | 'error';
  durationMs?: number;
  summary?: string;
  updatedAt: number;
}

export interface ChatState {
  // Messages
  messages: RawMessage[];
  loading: boolean;
  /** 是否正在加载更早历史 */
  loadingMoreHistory: boolean;
  /** 是否还有更早历史可加载 */
  hasMoreHistory: boolean;
  error: string | null;
  runError: string | null;
  /** 按会话记录已关闭的 run 错误（key: sessionKey, value: errorMessage），同会话内不再弹同一条 */
  dismissedRunErrors: Record<string, string>;

  // Streaming
  sending: boolean;
  activeRunId: string | null;
  streamingText: string;
  streamingMessage: unknown | null;
  streamingTools: ToolStatus[];
  pendingFinal: boolean;
  lastUserMessageAt: number | null;
  /** Images collected from tool results, attached to the next assistant message */
  pendingToolImages: AttachedFileMeta[];

  // Sessions
  sessions: ChatSession[];
  currentSessionKey: string;
  currentAgentId: string;
  /** First user message text per session key, used as display label */
  sessionLabels: Record<string, string>;
  /** Last message timestamp (ms) per session key, used for sorting */
  sessionLastActivity: Record<string, number>;

  // Thinking
  showThinking: boolean;
  thinkingLevel: string | null;

  // Tools
  showTools: boolean;

  // Image generation
  /** 图片生成是否仍在进行中（等待结果） */
  isImageGenerationPending: boolean;

  // Model override
  /** 每个会话的模型覆盖映射 (sessionKey → modelId) */
  chatModelOverrides: Record<string, string>;
  /** 缓存的模型目录 */
  modelCatalog: ModelCatalogItem[];
  /** 模型目录是否正在加载 */
  modelCatalogLoading: boolean;
  /** 模型目录是否已加载过（区分未加载和加载后为空） */
  modelCatalogLoaded: boolean;
  /** 系统默认模型 ID（从 sessions.list 的 defaults 字段获取，格式 provider/model） */
  defaultModelId: string | null;

  // Actions
  loadSessions: () => Promise<void>;
  switchSession: (key: string) => void;
  selectAcpSession: (key: string) => void;
  newSession: () => void;
  acknowledgeAcpSessionCreated: (key: string, workspacePath?: string) => void;
  deleteSession: (key: string) => Promise<void>;
  renameSession: (key: string, label: string) => Promise<void>;
  cleanupEmptySession: () => void;
  loadHistory: (quiet?: boolean) => Promise<void>;
  /** 加载更早历史 */
  loadMoreHistory: () => Promise<void>;
  sendMessage: (params: SendMessageParams) => Promise<void>;
  abortRun: () => Promise<void>;
  handleChatEvent: (event: Record<string, unknown>) => void;
  toggleThinking: () => void;
  toggleTools: () => void;
  /** 切换会话模型（乐观更新 + 后端持久化） */
  switchChatModel: (sessionKey: string, modelId: string) => Promise<void>;
  /** 加载模型目录 */
  loadModelCatalog: () => Promise<void>;
  refresh: () => Promise<void>;
  clearError: () => void;
  /** 关闭当前会话的 run 错误横幅，并记入 dismissedRunErrors 使同会话不再弹同一条 */
  dismissRunError: () => void;
}

/** 批量删除会话结果 */
export interface DeleteSessionsResult {
  deletedKeys: string[];
  failedKeys: string[];
}

export const DEFAULT_CANONICAL_PREFIX = 'agent:main';
export const DEFAULT_SESSION_KEY = `${DEFAULT_CANONICAL_PREFIX}:main`;
