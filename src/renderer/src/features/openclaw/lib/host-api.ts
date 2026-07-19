import { invokeIpc } from './api-client';
import { normalizeAppError } from './error-model';
import type {
  AcpChatCancelPayload,
  AcpChatLoadPayload,
  AcpChatPromptPayload,
  AcpChatRespondPermissionPayload,
  AcpChatOperationResult,
} from '../../../../../main/utils/openclaw/shared/acp-chat/types';
import type {
  AcpTraceRecordPayload,
  AcpTraceSnapshot,
  AttachmentAccessError,
  AttachmentFileRef,
  AttachmentReadError,
  AttachmentRemoteRef,
  AttachmentSourceRef,
  FileListDirResult,
  FileListTreePayload,
  FileListTreeResult,
  FilePathPayload,
  FilePreviewError,
  FileReadBinaryPayload,
  FileWriteTextPayload,
  MediaThumbnailEntry,
  MediaThumbnailResult,
  OpenAttachmentResult,
  ReadAttachmentBinaryPayload,
  ReadAttachmentBinaryResult,
  ReadAttachmentTextResult,
  ReadBinaryFileResult,
  ReadTextFileResult,
  ResolveAttachmentPayload,
  ResolveAttachmentResult,
  SaveImagePayload,
  SessionHistoryPayload,
  SessionHistoryResult,
  StageBufferPayload,
  StagedFileResult,
  StagePathsPayload,
  StatFileResult,
  WorkspaceContextInput,
  WorkspaceFileRef,
  WriteTextFileResult,
} from '../../../../../main/utils/openclaw/shared/host-api/contract';

// Re-export the types so consumers can import them from host-api as in ClawX.
export type {
  AcpChatCancelPayload,
  AcpChatLoadPayload,
  AcpChatPromptPayload,
  AcpChatOperationResult,
  AcpChatRespondPermissionPayload,
};
export type {
  AcpTraceRecordPayload,
  AcpTraceSnapshot,
  AttachmentAccessError,
  AttachmentFileRef,
  AttachmentReadError,
  AttachmentRemoteRef,
  AttachmentSourceRef,
  MediaThumbnailEntry,
  MediaThumbnailResult,
  OpenAttachmentResult,
  ReadAttachmentBinaryPayload,
  ReadAttachmentBinaryResult,
  ReadAttachmentTextResult,
  ResolveAttachmentPayload,
  ResolveAttachmentResult,
  SaveImagePayload,
  SessionHistoryPayload,
  SessionHistoryResult,
};

const HOST_API_PORT = 3210;
const HOST_API_BASE = `http://127.0.0.1:${HOST_API_PORT}`;

/** Cached Host API auth token, fetched once from the main process via IPC. */
let cachedHostApiToken: string | null = null;

async function getHostApiToken(): Promise<string> {
  if (cachedHostApiToken) return cachedHostApiToken;
  try {
    cachedHostApiToken = await invokeIpc<string>('openclaw-host-api-token');
  } catch {
    cachedHostApiToken = '';
  }
  return cachedHostApiToken ?? '';
}

type HostApiProxyResponse = {
  ok?: boolean;
  data?: {
    status?: number;
    ok?: boolean;
    json?: unknown;
    text?: string;
  };
  error?: { message?: string } | string;
  // backward compatibility fields
  success: boolean;
  status?: number;
  json?: unknown;
  text?: string;
};

type HostApiProxyData = {
  status?: number;
  ok?: boolean;
  json?: unknown;
  text?: string;
};

function headersToRecord(headers?: HeadersInit): Record<string, string> {
  if (!headers) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) return Object.fromEntries(headers);
  return { ...headers };
}

async function parseResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    let message = `${response.status} ${response.statusText}`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) {
        message = payload.error;
      }
    } catch {
      // ignore body parse failure
    }
    throw normalizeAppError(new Error(message), {
      source: 'browser-fallback',
      status: response.status,
    });
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

function resolveProxyErrorMessage(
  error: HostApiProxyResponse['error'],
): string {
  return typeof error === 'string'
    ? error
    : error?.message || 'Host API proxy request failed';
}

function parseUnifiedProxyResponse<T>(
  response: HostApiProxyResponse,
  _path: string,
  _method: string,
  _startedAt: number,
): T {
  if (!response.ok) {
    throw new Error(resolveProxyErrorMessage(response.error));
  }

  const data: HostApiProxyData = response.data ?? {};

  if (data.status === 204) return undefined as T;
  if (data.json !== undefined) return data.json as T;
  return data.text as T;
}

function parseLegacyProxyResponse<T>(
  response: HostApiProxyResponse,
  _path: string,
  _method: string,
  _startedAt: number,
): T {
  if (!response.success) {
    throw new Error(resolveProxyErrorMessage(response.error));
  }

  if (!response.ok) {
    const message =
      response.text ||
      (typeof response.json === 'object' &&
      response.json != null &&
      'error' in (response.json as Record<string, unknown>)
        ? String((response.json as Record<string, unknown>).error)
        : `HTTP ${response.status ?? 'unknown'}`);
    throw new Error(message);
  }

  if (response.status === 204) return undefined as T;
  if (response.json !== undefined) return response.json as T;
  return response.text as T;
}

function shouldFallbackToBrowser(message: string): boolean {
  const normalized = message.toLowerCase();
  return (
    normalized.includes('invalid ipc channel: openclaw-host-api-fetch') ||
    normalized.includes(
      "no handler registered for 'openclaw-host-api-fetch'",
    ) ||
    normalized.includes(
      'no handler registered for "openclaw-host-api-fetch"',
    ) ||
    normalized.includes('no handler registered for openclaw-host-api-fetch') ||
    normalized.includes('window is not defined')
  );
}

function allowLocalhostFallback(): boolean {
  try {
    return (
      window.localStorage.getItem('yuanx:allow-localhost-fallback') === '1'
    );
  } catch {
    return false;
  }
}

export async function hostApiFetch<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const startedAt = Date.now();
  const method = init?.method || 'GET';
  // In Electron renderer, always proxy through main process to avoid CORS.
  try {
    const response = await invokeIpc<HostApiProxyResponse>(
      'openclaw-host-api-fetch',
      {
        path,
        method,
        headers: headersToRecord(init?.headers),
        body: init?.body ?? null,
      },
    );

    if (typeof response?.ok === 'boolean' && 'data' in response) {
      return parseUnifiedProxyResponse<T>(response, path, method, startedAt);
    }

    return parseLegacyProxyResponse<T>(response, path, method, startedAt);
  } catch (error) {
    const normalized = normalizeAppError(error, {
      source: 'ipc-proxy',
      path,
      method,
    });
    const message = normalized.message;
    if (!shouldFallbackToBrowser(message)) {
      throw normalized;
    }
    if (!allowLocalhostFallback()) {
      throw normalized;
    }
  }

  // Browser-only fallback (non-Electron environments).
  const token = await getHostApiToken();
  const response = await fetch(`${HOST_API_BASE}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(init?.headers || {}),
    },
  });
  try {
    return await parseResponse<T>(response);
  } catch (error) {
    throw normalizeAppError(error, {
      source: 'browser-fallback',
      path,
      method,
    });
  }
}

export function createHostEventSource(path = '/api/events'): EventSource {
  // EventSource does not support custom headers, so pass the auth token
  // as a query parameter. The server accepts both mechanisms.
  const separator = path.includes('?') ? '&' : '?';
  const tokenParam = `token=${encodeURIComponent(cachedHostApiToken ?? '')}`;
  return new EventSource(`${HOST_API_BASE}${path}${separator}${tokenParam}`);
}

export function getHostApiBase(): string {
  return HOST_API_BASE;
}

/*
 * Structured `hostApi` adapter.
 *
 * ClawX exposes a `hostApi` object whose methods dispatch through a structured
 * `host:invoke` IPC bridge into in-process Electron services. yuan-platform has
 * no equivalent bridge — instead the renderer talks to the node IPC HTTP server
 * via axios (`axiosInstance`) and to the OpenClaw gateway via `hostApiFetch`.
 *
 * This adapter mirrors the subset of `hostApi` consumed by the openclaw feature
 * (notably `stores/acp-chat-session.ts`, `lib/acp/transcript-supplement.ts`,
 * `pages/Chat/AcpAttachmentPart.tsx`, `pages/Chat/AcpImagePart.tsx`).
 *
 * Each method is routed through the most appropriate yuan transport:
 *   - ACP chat ops → POST `/openclaw/acp/*` (NodeIPCServerUrl.ACPLoadSession & co.)
 *   - sessions.history → POST `/openclaw/sessions/history`
 *   - media.thumbnails / media.saveImage → POST `/openclaw/files/thumbnails|saveImage`
 *   - diagnostics.recordAcpTrace → not yet wired (throws HostApiNotImplementedError)
 *   - files.resolveAttachment / openAttachment → not yet wired (throws HostApiNotImplementedError)
 *
 * The not-yet-wired methods make the gap explicit so that compilation succeeds
 * and any runtime call surfaces a precise error rather than a silent failure.
 */

export class HostApiNotImplementedError extends Error {
  readonly module: string;
  readonly action: string;
  constructor(module: string, action: string) {
    super(`hostApi.${module}.${action} is not wired to a yuan backend yet`);
    this.name = 'HostApiNotImplementedError';
    this.module = module;
    this.action = action;
  }
}

async function loadAxios(): Promise<
  typeof import('../../../../setupAxios').axiosInstance
> {
  // Lazy import to avoid a circular dependency at module evaluation time.
  const mod = await import('../../../../setupAxios');
  return mod.axiosInstance;
}

async function postIpcHttp<T>(url: string, body: unknown): Promise<T> {
  const axios = await loadAxios();
  const response = await axios.post<T>(url, body as Record<string, unknown>);
  return response.data;
}

function notImplemented<M extends string, A extends string>(
  module: M,
  action: A,
): never {
  throw new HostApiNotImplementedError(module, action);
}

export const hostApi = {
  chat: {
    loadAcpSession: (
      input: AcpChatLoadPayload,
    ): Promise<AcpChatOperationResult> =>
      postIpcHttp<AcpChatOperationResult>('/openclaw/acp/load', input),
    sendAcpPrompt: (
      input: AcpChatPromptPayload,
    ): Promise<AcpChatOperationResult> =>
      postIpcHttp<AcpChatOperationResult>('/openclaw/acp/prompt', input),
    cancelAcpSession: (
      input: AcpChatCancelPayload,
    ): Promise<AcpChatOperationResult> =>
      postIpcHttp<AcpChatOperationResult>('/openclaw/acp/cancel', input),
    respondAcpPermission: (
      input: AcpChatRespondPermissionPayload,
    ): Promise<AcpChatOperationResult> =>
      postIpcHttp<AcpChatOperationResult>('/openclaw/acp/permission', input),
  },
  sessions: {
    history: (input: SessionHistoryPayload): Promise<SessionHistoryResult> =>
      postIpcHttp<SessionHistoryResult>('/openclaw/sessions/history', input),
  },
  media: {
    thumbnails: (input: {
      paths: MediaThumbnailEntry[];
    }): Promise<MediaThumbnailResult> =>
      postIpcHttp<MediaThumbnailResult>('/openclaw/files/thumbnails', input),
    saveImage: (
      input: SaveImagePayload,
    ): Promise<{ ok: boolean; path?: string; error?: string }> =>
      postIpcHttp<{ ok: boolean; path?: string; error?: string }>(
        '/openclaw/files/saveImage',
        input,
      ),
  },
  diagnostics: {
    recordAcpTrace: (_input: AcpTraceRecordPayload): Promise<void> => {
      // No yuan IPC endpoint yet — surface a typed error if invoked.
      notImplemented('diagnostics', 'recordAcpTrace');
    },
    acpTrace: (): Promise<AcpTraceSnapshot> => {
      notImplemented('diagnostics', 'acpTrace');
    },
  },
  files: {
    stagePaths: (_payload: StagePathsPayload): Promise<StagedFileResult[]> => {
      notImplemented('files', 'stagePaths');
    },
    stageBuffer: (_payload: StageBufferPayload): Promise<StagedFileResult> => {
      notImplemented('files', 'stageBuffer');
    },
    readText: (_payload: FilePathPayload): Promise<ReadTextFileResult> => {
      notImplemented('files', 'readText');
    },
    readBinary: (
      _payload: FileReadBinaryPayload,
    ): Promise<ReadBinaryFileResult> => {
      notImplemented('files', 'readBinary');
    },
    writeText: (
      _payload: FileWriteTextPayload,
    ): Promise<WriteTextFileResult> => {
      notImplemented('files', 'writeText');
    },
    stat: (_payload: FilePathPayload): Promise<StatFileResult> => {
      notImplemented('files', 'stat');
    },
    listDir: (_payload: FilePathPayload): Promise<FileListDirResult> => {
      notImplemented('files', 'listDir');
    },
    listTree: (_payload: FileListTreePayload): Promise<FileListTreeResult> => {
      notImplemented('files', 'listTree');
    },
    resolveWorkspaceContext: (
      _input: WorkspaceContextInput,
    ): Promise<{
      ok: boolean;
      workspaceRoot?: string;
      executionCwd?: string;
      error?: FilePreviewError;
    }> => {
      notImplemented('files', 'resolveWorkspaceContext');
    },
    readWorkspaceText: (
      _ref: WorkspaceFileRef,
    ): Promise<ReadTextFileResult> => {
      notImplemented('files', 'readWorkspaceText');
    },
    readWorkspaceBinary: (
      _input: WorkspaceFileRef & { maxBytes?: number },
    ): Promise<ReadBinaryFileResult> => {
      notImplemented('files', 'readWorkspaceBinary');
    },
    statWorkspaceFile: (_ref: WorkspaceFileRef): Promise<StatFileResult> => {
      notImplemented('files', 'statWorkspaceFile');
    },
    resolveAttachment: (
      _input: ResolveAttachmentPayload,
    ): Promise<ResolveAttachmentResult> => {
      // Backend service exists at main/utils/openclaw/services/attachment-access.ts
      // but no IPC bridge or HTTP route is exposed yet.
      notImplemented('files', 'resolveAttachment');
    },
    readAttachmentText: (
      _ref: AttachmentFileRef,
    ): Promise<ReadAttachmentTextResult> => {
      notImplemented('files', 'readAttachmentText');
    },
    readAttachmentBinary: (
      _input: ReadAttachmentBinaryPayload,
    ): Promise<ReadAttachmentBinaryResult> => {
      notImplemented('files', 'readAttachmentBinary');
    },
    openAttachment: (
      _ref: AttachmentSourceRef,
    ): Promise<OpenAttachmentResult> => {
      notImplemented('files', 'openAttachment');
    },
  },
};

export type HostApi = typeof hostApi;
