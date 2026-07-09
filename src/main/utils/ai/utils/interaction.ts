import { IpcMainKey } from '../../../consts';
import WindowClass from '../../nodeServer/mainWindow';
import { aiLogger } from '../../logger';
import { AsyncLocalStorage } from 'node:async_hooks';
import type { WebContents } from 'electron';
import type { ChatChunk } from '../../aiRuntime/core/stream/types';

interface ConfirmationRequest {
  id: string;
  message: string;
  data?: unknown;
}

// todo 开发阶段 默认通过
const confirmMode = (process.env.AI_CONFIRM_MODE || '').trim().toLowerCase();
const shouldAutoApproveConfirmation = confirmMode !== 'manual';

const pendingConfirmations = new Map<string, (result: boolean) => void>();

type AIInteractionContext = {
  sender: WebContents;
  requestId: string;
};

const aiInteractionContextStorage =
  new AsyncLocalStorage<AIInteractionContext>();

export function runWithAIInteractionContext<T>(
  context: AIInteractionContext,
  fn: () => Promise<T>,
): Promise<T> {
  return aiInteractionContextStorage.run(context, fn);
}

function getAIInteractionContext(): AIInteractionContext | undefined {
  return aiInteractionContextStorage.getStore();
}

// info tool-exec 进度广播上下文（新版 FeatureAgent 链路用，替代旧版 WebContents sender）
// info 由 FeatureAgent chat() 注入，工具 emit 时读取，经 StreamManager 旁路广播（与 token-usage 同模式）
type ToolExecStreamContext = {
  // info StreamManager 实例（结构类型，避免跨层 import 运行时依赖）
  streamManager: {
    broadcastChunk: (
      topicId: string,
      executionId: string,
      payload: { topicId: string; executionId: string; chunk: ChatChunk },
    ) => void;
  };
  // info 会话标识
  topicId: string;
  // info 执行单元标识
  executionId: string;
};

const toolExecStreamStorage = new AsyncLocalStorage<ToolExecStreamContext>();

// info 注入 tool-exec StreamManager 上下文（FeatureAgent chat() 包裹对话流程时调用）
// info 泛型 T 支持 Promise 与 AsyncGenerator（chat() 用后者包裹流式消费，让工具 execute 时 context 保持）
export function runWithToolExecStreamContext<T>(
  context: ToolExecStreamContext,
  fn: () => T,
): T {
  return toolExecStreamStorage.run(context, fn);
}

function getToolExecStreamContext(): ToolExecStreamContext | undefined {
  return toolExecStreamStorage.getStore();
}

// info AIToolExecStreamEvent（event 字段，旧 IPC 协议）→ ChatChunk（type 字段，新 SSE 协议）
function toolExecEventToChunk(payload: AIToolExecStreamEvent): ChatChunk | null {
  switch (payload.event) {
    case 'tool-exec-start':
      return { type: 'tool-exec-start', toolName: payload.toolName, title: payload.title };
    case 'tool-exec-progress':
      return { type: 'tool-exec-progress', toolName: payload.toolName, progress: payload.progress };
    case 'tool-exec-log':
      return { type: 'tool-exec-log', toolName: payload.toolName, level: payload.level, message: payload.message };
    case 'tool-exec-end':
      return { type: 'tool-exec-end', toolName: payload.toolName, status: payload.status, message: payload.message };
    default:
      return null;
  }
}

export function resolveConfirmation(id: string, confirmed: boolean) {
  const resolve = pendingConfirmations.get(id);
  if (resolve) {
    resolve(confirmed);
    pendingConfirmations.delete(id);
  }
}

export type AIToolExecProgress = {
  percent?: number;
  timemark?: string;
  fps?: number;
  kbps?: number;
  targetSizeKb?: number;
  stage?: string;
};

export type AIToolExecLogLevel =
  | 'stdout'
  | 'stderr'
  | 'info'
  | 'warn'
  | 'error';

export type AIToolExecStatus = 'running' | 'success' | 'error' | 'cancelled';

type AIToolExecStreamEvent =
  | {
      requestId: string;
      event: 'tool-exec-start';
      toolName: string;
      title?: string;
    }
  | {
      requestId: string;
      event: 'tool-exec-progress';
      toolName: string;
      progress: AIToolExecProgress;
    }
  | {
      requestId: string;
      event: 'tool-exec-log';
      toolName: string;
      level: AIToolExecLogLevel;
      message: string;
    }
  | {
      requestId: string;
      event: 'tool-exec-end';
      toolName: string;
      status: AIToolExecStatus;
      message?: string;
    };

function safeSendToolExecEvent(payload: AIToolExecStreamEvent): void {
  // info 新版 FeatureAgent 链路：走 StreamManager 旁路广播（与 token-usage 同模式）
  const streamContext = getToolExecStreamContext();
  if (streamContext) {
    const chunk = toolExecEventToChunk(payload);
    if (chunk) {
      streamContext.streamManager.broadcastChunk(
        streamContext.topicId,
        streamContext.executionId,
        { topicId: streamContext.topicId, executionId: streamContext.executionId, chunk },
      );
    }
  }
}

export function emitAIToolExecStart(toolName: string, title?: string): void {
  const context = getAIInteractionContext();
  if (!context) return;
  safeSendToolExecEvent({
    requestId: context.requestId,
    event: 'tool-exec-start',
    toolName,
    title,
  });
}

export function emitAIToolExecProgress(
  toolName: string,
  progress: AIToolExecProgress,
): void {
  const context = getAIInteractionContext();
  if (!context) return;
  safeSendToolExecEvent({
    requestId: context.requestId,
    event: 'tool-exec-progress',
    toolName,
    progress,
  });
}

export function emitAIToolExecLog(
  toolName: string,
  level: AIToolExecLogLevel,
  message: string,
): void {
  const context = getAIInteractionContext();
  if (!context) return;
  safeSendToolExecEvent({
    requestId: context.requestId,
    event: 'tool-exec-log',
    toolName,
    level,
    message,
  });
}

export function emitAIToolExecEnd(
  toolName: string,
  status: AIToolExecStatus,
  message?: string,
): void {
  const context = getAIInteractionContext();
  if (!context) return;
  safeSendToolExecEvent({
    requestId: context.requestId,
    event: 'tool-exec-end',
    toolName,
    status,
    message,
  });
}

export async function requestConfirmation(
  message: string,
  data?: unknown,
  options?: {
    timeoutMs?: number;
    defaultValue?: boolean;
    signal?: AbortSignal;
  },
): Promise<boolean> {
  if (shouldAutoApproveConfirmation) return true;
  const id = Math.random().toString(36).substring(7);
  const context = getAIInteractionContext();
  const mainWindow = WindowClass.mainWindow;
  const webContents = context?.sender ?? mainWindow?.webContents;

  if (!webContents || webContents.isDestroyed()) {
    // If no window, we can't ask user. Default to false or throw.
    aiLogger.error('Main window not available for AI confirmation');
    return options?.defaultValue ?? false;
  }

  const timeoutMs =
    typeof options?.timeoutMs === 'number' && options.timeoutMs > 0
      ? options.timeoutMs
      : 60000;

  return new Promise((resolve) => {
    let done = false;
    const finalize = (result: boolean) => {
      if (done) return;
      done = true;
      pendingConfirmations.delete(id);
      if (timer) clearTimeout(timer);
      if (abortHandler) {
        options?.signal?.removeEventListener('abort', abortHandler);
      }
      resolve(result);
    };
    const timer =
      timeoutMs > 0
        ? setTimeout(() => {
            finalize(options?.defaultValue ?? false);
          }, timeoutMs)
        : undefined;
    const abortHandler = options?.signal
      ? () => finalize(options?.defaultValue ?? false)
      : undefined;
    if (abortHandler) {
      if (options?.signal?.aborted) {
        finalize(options?.defaultValue ?? false);
        return;
      }
      options?.signal?.addEventListener('abort', abortHandler, { once: true });
    }

    pendingConfirmations.set(id, finalize);

    try {
      webContents.send(IpcMainKey.AIInteractiveToolConfirm, {
        id,
        message,
        data,
      } as ConfirmationRequest);
    } catch (error) {
      aiLogger.error('Failed to send AI confirmation request', error);
      finalize(options?.defaultValue ?? false);
    }
  });
}
