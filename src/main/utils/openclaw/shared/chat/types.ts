import type { ChatRuntimeEvent } from '../chat-runtime-events';

/** Metadata for locally-attached files (not from Gateway) */
export interface AttachedFileMeta {
  fileName: string;
  mimeType: string;
  fileSize: number;
  preview: string | null;
  previewStatus?: 'unavailable';
  filePath?: string;
  source?: 'user-upload' | 'tool-result' | 'message-ref' | 'gateway-media';
  /** Gateway 输出媒体 URL */
  gatewayUrl?: string;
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
  stopReason?: string;
  stop_reason?: string;
  errorMessage?: string;
  error_message?: string;
  /** Local-only: file metadata for user-uploaded attachments */
  _attachedFiles?: AttachedFileMeta[];
}

/** Content block inside a message */
export interface ContentBlock {
  type: 'text' | 'image' | 'thinking' | 'tool_use' | 'tool_result' | 'toolCall' | 'toolResult';
  text?: string;
  thinking?: string;
  source?: { type: string; media_type?: string; data?: string; url?: string };
  /** Flat image format from Gateway tool results */
  data?: string;
  mimeType?: string;
  /** Gateway 输出媒体 URL */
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
  lastMessagePreview?: string;
  thinkingLevel?: string;
  model?: string;
  updatedAt?: number;
  status?: string;
  hasActiveRun?: boolean;
  /** Channel provider that last delivered to this session */
  channel?: string;
  /** OpenClaw ACP session cwd */
  workspacePath?: string;
  /** Renderer-local placeholder created by New Chat before ACP has created the backing session */
  createdLocally?: boolean;
}

export type GatewaySessionsChangedPayload = Record<string, unknown> & {
  sessionKey?: string;
  key?: string;
  reason?: string;
  phase?: string;
  ts?: number;
  session?: Record<string, unknown>;
  status?: string;
  hasActiveRun?: boolean;
  updatedAt?: number | null;
};

export type LoadSessionsOptions = {
  force?: boolean;
  gatewayGeneration?: number;
};

export interface ToolStatus {
  id?: string;
  toolCallId?: string;
  name: string;
  status: 'running' | 'completed' | 'error';
  durationMs?: number;
  summary?: string;
  updatedAt: number;
}

export interface ChatRuntimeRunState {
  runId: string;
  sessionKey?: string;
  status: 'running' | 'completed' | 'error' | 'aborted';
  startedAt?: number;
  endedAt?: number;
  assistantText: string;
  thinkingText: string;
  events: unknown[];
}

export interface DeleteSessionsResult {
  deletedKeys: string[];
  failedKeys: string[];
}

export interface ChatState {
  // Messages
  messages: RawMessage[];
  loading: boolean;
  loadingMoreHistory: boolean;
  hasMoreHistory: boolean;
  error: string | null;
  runError: string | null;
  /** Per-session runError text dismissed by the user (sessionKey -> error message). */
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
  runtimeRuns: Record<string, ChatRuntimeRunState>;

  // Sessions
  sessions: ChatSession[];
  currentSessionKey: string;
  currentAgentId: string;
  /** First user message text per session key, used as display label */
  sessionLabels: Record<string, string>;
  /** Last message timestamp (ms) per session key, used for sorting */
  sessionLastActivity: Record<string, number>;

  // Thinking
  thinkingLevel: string | null;

  // Actions
  loadSessions: (options?: LoadSessionsOptions) => Promise<void>;
  handleSessionsChanged: (payload: GatewaySessionsChangedPayload) => void;
  switchSession: (key: string) => void;
  selectAcpSession: (key: string, workspacePath?: string) => void;
  newSession: () => void;
  acknowledgeAcpSessionCreated: (key: string, workspacePath?: string, initialPrompt?: string) => void;
  deleteSession: (key: string) => Promise<void>;
  deleteSessions: (keys: string[]) => Promise<DeleteSessionsResult>;
  renameSession: (key: string, label: string) => Promise<void>;
  cleanupEmptySession: () => void;
  loadHistory: (quiet?: boolean) => Promise<void>;
  loadMoreHistory: () => Promise<void>;
  sendMessage: (
    text: string,
    attachments?: Array<{
      fileName: string;
      mimeType: string;
      fileSize: number;
      stagedPath: string;
      preview: string | null;
    }>,
    targetAgentId?: string | null,
  ) => Promise<void>;
  abortRun: () => Promise<void>;
  handleChatEvent: (event: Record<string, unknown>) => void;
  handleRuntimeEvent: (event: ChatRuntimeEvent) => void;
  refresh: () => Promise<void>;
  clearError: () => void;
}

export const DEFAULT_CANONICAL_PREFIX = 'agent:main';
export const DEFAULT_SESSION_KEY = `${DEFAULT_CANONICAL_PREFIX}:main`;