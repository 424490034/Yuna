// info startAgentSessionRun - 统一 agent session 运行入口
// info 封装完整流程：prewarm -> beginTurn -> enqueueUserMessage -> 等待 terminal
// info 提供原子化的调用接口，避免外部拼凑分散的 agent session API
// info 支持超时和中止信号

import { aiLogger } from '../../logger';
import { getAgentSessionRuntimeService } from './AgentSessionRuntimeService';
import { buildAgentSessionTopicId } from './topic';
import type { PersistentMessage } from '../core/session/types';

const logger = aiLogger;

// info 默认超时时间（30 秒）
const DEFAULT_TIMEOUT_MS = 30_000;

// info 轮询间隔（50ms，用于检测轮次是否结束）
const POLL_INTERVAL_MS = 50;

// info 附件类型（与 agents/shared/fileUtils.ts 的 AttachmentFile 兼容）
// info 包含文件名、类型、数据、路径、大小、唯一标识
export interface Attachment {
  // info 文件名
  name: string;
  // info MIME 类型
  type: string;
  // info base64 data URL（剪贴板粘贴等无本地路径场景）
  data?: string;
  // info 本地绝对路径（优先，供文件处理器内联或工具按路径读取）
  path?: string;
  // info 文件大小（字节）
  size: number;
  // info 唯一标识
  uid: string;
}

// info startAgentSessionRun 输入参数
export interface AgentSessionRunInput {
  // info Agent ID
  agentId: string;
  // info 工作目录路径
  workspacePath: string;
  // info 用户消息文本
  userMessage: string;
  // info 模型 ID（可选，用于模型 pinning）
  modelId?: string;
  // info 附件列表（可选）
  attachments?: Attachment[];
  // info 中止信号（可选，用于取消运行）
  signal?: AbortSignal;
  // info 超时时间（可选，默认 30 秒）
  timeoutMs?: number;
}

// info startAgentSessionRun 返回结果
export interface AgentSessionRunResult {
  // info 是否成功完成
  success: boolean;
  // info 会话消息列表（成功时返回）
  messages?: PersistentMessage[];
  // info 错误信息（失败时返回）
  error?: string;
  // info 运行耗时（毫秒）
  durationMs: number;
}

// info 生成确定性的 sessionId
// info 基于 agentId + workspacePath 生成，相同参数复用同一 session
// info 替换非法字符为 -，确保 sessionId 符合内部命名规范
export function generateSessionId(agentId: string, workspacePath: string): string {
  const raw = `${agentId}:${workspacePath}`;
  return raw.replace(/[^a-zA-Z0-9-]/g, '-');
}

// info 等待轮次结束
// info 通过轮询 isSessionBusy 判断轮次是否结束
// info 支持超时和中止信号
async function waitForTerminal(
  service: ReturnType<typeof getAgentSessionRuntimeService>,
  sessionId: string,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ success: boolean; error?: string }> {
  const deadline = Date.now() + timeoutMs;

  // info 轮询循环，直到成功、超时或中止
  while (Date.now() < deadline) {
    // info 检查中止信号
    if (signal?.aborted) {
      return { success: false, error: '操作已被中止（abort signal 已触发）' };
    }

    // info 检查是否还在忙
    if (!service.isSessionBusy(sessionId)) {
      return { success: true };
    }

    // info 等待下一次轮询
    await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
  }

  // info 循环结束后检查最终状态
  if (signal?.aborted) {
    return { success: false, error: '操作已被中止（abort signal 已触发）' };
  }

  return { success: false, error: `操作超时（${timeoutMs}ms）` };
}

// info startAgentSessionRun - 统一 agent session 运行入口
// info 封装 prewarm -> beginTurn -> enqueueUserMessage -> 等待 terminal 的完整流程
// info 提供原子化接口，支持超时和中止信号
export async function startAgentSessionRun(
  input: AgentSessionRunInput,
): Promise<AgentSessionRunResult> {
  const startTime = Date.now();
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const sessionId = generateSessionId(input.agentId, input.workspacePath);
  const topicId = buildAgentSessionTopicId(sessionId);

  const service = getAgentSessionRuntimeService();

  logger.info('[startAgentSessionRun] 开始运行', {
    agentId: input.agentId,
    workspacePath: input.workspacePath,
    sessionId,
    timeoutMs,
    hasMessage: !!input.userMessage,
    hasAttachments: !!input.attachments?.length,
  });

  // info 检查 abort signal 是否已中止
  if (input.signal?.aborted) {
    return {
      success: false,
      error: '操作已被中止（abort signal 已触发）',
      durationMs: Date.now() - startTime,
    };
  }

  try {
    // info 1. prewarm agent session（预热连接）
    await service.primeConnection(sessionId);

    // info 预热后再次检查 abort signal
    if (input.signal?.aborted) {
      return {
        success: false,
        error: '操作已被中止（abort signal 已触发）',
        durationMs: Date.now() - startTime,
      };
    }

    // info 2. begin turn（开始轮次）
    service.beginTurn({
      sessionId,
      topicId,
      agentId: input.agentId,
      agentType: 'claude-code',
      userMessage: input.userMessage,
    });

    // info 3. enqueue user message（如果有用户消息）
    if (input.userMessage) {
      service.enqueueUserMessage(sessionId, input.userMessage);
    }

    // info 4. 等待 turn terminal（轮次结束或超时）
    const waitResult = await waitForTerminal(
      service,
      sessionId,
      timeoutMs,
      input.signal,
    );

    // info 5. 返回结果
    if (!waitResult.success) {
      // info 超时或中止时关闭会话，释放资源
      service.closeSession(sessionId);

      logger.warn('[startAgentSessionRun] 运行失败', {
        sessionId,
        error: waitResult.error,
        durationMs: Date.now() - startTime,
      });

      return {
        success: false,
        error: waitResult.error,
        durationMs: Date.now() - startTime,
      };
    }

    logger.info('[startAgentSessionRun] 运行成功', {
      sessionId,
      durationMs: Date.now() - startTime,
    });

    return {
      success: true,
      durationMs: Date.now() - startTime,
    };
  } catch (error) {
    // info 任何异常都返回失败，不向上抛出
    const errorMessage = error instanceof Error ? error.message : String(error);

    logger.error('[startAgentSessionRun] 运行异常', {
      sessionId,
      error: errorMessage,
      durationMs: Date.now() - startTime,
    });

    return {
      success: false,
      error: errorMessage,
      durationMs: Date.now() - startTime,
    };
  }
}
