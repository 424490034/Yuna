// Shared types for ACP chat
// Stub: full types from ClawX v0.5.0

// --- Payload types for chat operations ---

export interface AcpChatLoadPayload {
  sessionId?: string;
  sessionKey?: string;
  agentId: string;
  workspaceRoot?: string;
  cwd?: string;
  createIfMissing?: boolean;
  workspace?: {
    root: string;
    cwd?: string;
  };
}

export interface AcpChatPromptPayload {
  sessionKey: string;
  generation: number;
  message?: string;
  messageId?: string;
  cwd?: string;
  media?: Array<{
    filePath: string;
    mimeType?: string;
    base64?: string;
    originalName?: string;
    fileName?: string;
    stagingId?: string;
  }>;
}

export interface AcpChatCancelPayload {
  sessionKey: string;
  generation?: number;
}

export interface AcpChatRespondPermissionPayload {
  requestId: string;
  sessionKey?: string;
  outcome: 'approved' | 'denied' | 'cancelled';
  selectedOptionId?: string;
}

export interface AcpChatOperationResult {
  ok?: boolean;
  success?: boolean;
  error?: string;
  sessionKey?: string;
  generation?: number;
  liveUserMessageId?: string;
  resumedActivePrompt?: boolean;
  sessionUpdates?: AcpSessionUpdateEnvelope[];
}

// --- Envelope types ---

export interface AcpSessionUpdateEnvelope {
  sessionId: string;
  sessionKey?: string;
  generation?: number;
  historical?: boolean;
  notification?: Record<string, unknown>;
  turn?: AcpTurn;
  delta?: string;
  done: boolean;
  error?: string;
  permissionRequest?: AcpPermissionRequestEnvelope;
}

export interface AcpPermissionRequestEnvelope {
  requestId: string;
  sessionKey?: string;
  generation?: number;
  request: {
    toolCall?: {
      toolCallId: string;
      title?: string | null;
    };
    options: PermissionOption[];
    title?: string;
  };
}

export interface PermissionOption {
  optionId: string;
  name: string;
  description?: string;
  kind?: string;
}

// --- Core domain types ---

export interface AcpSession {
  id: string;
  title: string;
  agentId: string;
  createdAt: string;
  updatedAt: string;
  status: 'active' | 'archived';
  turnCount: number;
}

export interface AcpTurn {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'tool';
  content: AcpContent[];
  createdAt: string;
  status: 'streaming' | 'complete' | 'error';
  error?: string;
}

export interface AcpContent {
  type: 'text' | 'image' | 'file' | 'tool_call' | 'tool_result' | 'thinking' | 'permission_request';
  data: unknown;
}

export interface AcpPermissionRequest {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  reasoning?: string;
  status: 'pending' | 'approved' | 'denied';
}

export interface AcpSessionUpdate {
  sessionId: string;
  turn?: AcpTurn;
  delta?: string;
  done: boolean;
  error?: string;
  permissionRequest?: AcpPermissionRequest;
}
