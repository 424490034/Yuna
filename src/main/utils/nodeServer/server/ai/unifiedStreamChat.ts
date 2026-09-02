// info unifiedStreamChat - 统一流式对话入口 handler
// info 接收 {topicId, trigger, userMessage, ...} 请求，根据 topicId 分流到对应 Provider
// info 创建 IpcWebContentsListener，调用 StreamManager.dispatch 统一调度

import type { WebContents } from 'electron';
import { IpcWebContentsListener } from '../../../aiRuntime/core/stream/listeners/IpcWebContentsListener';
import { getStreamManager } from '../../../aiRuntime/core/stream';
import type { UnifiedStreamRequest } from '../../../aiRuntime/core/stream/context/ChatContextProvider';
import type {
  DispatchStreamResult,
  UnifiedStreamError,
  UnifiedStreamResponse,
} from '../../../aiRuntime/core/stream/context/dispatch';
import { registerEdgeSteerContinuation } from '../../../aiRuntime/core/stream/context/edgeSteerContinuation';
import { aiLogger } from '../../../logger';

// info 模块加载时注册 Edge steer 延续 handler（幂等）
// info 统一流入口是 steer 队列唯一的消费来源，随首个会话请求就绪
registerEdgeSteerContinuation();

// info 统一流式对话请求体
export interface UnifiedStreamChatRequest {
  // info 会话主题标识（agent-session:<id> 或 edge 自定义 id）
  topicId: string;
  // info 用户消息内容
  userMessage: string;
  // info 触发类型（默认 submit-message）
  trigger?: 'submit-message' | 'regenerate-message';
  // info Edge AI 扩展参数（elementContext/skillFilter 等）
  edgeParams?: Record<string, unknown>;
  // info Agent Session 扩展参数
  agentSessionParams?: {
    // info Agent 标识
    agentId: string;
    // info Agent 类型（claudeCode 等）
    agentType: string;
  };
  // info 推理力度（可选，仅 reasoning 模型有效）
  reasoningEffort?: string;
  // info 分支消息父锚点 ID（regenerate/resend 时传入）
  parentAnchorId?: string;
}

// info 统一流式对话成功结果
export interface UnifiedStreamChatSuccess {
  // info 成功标记
  success: true;
  // info 调度响应
  data: UnifiedStreamResponse;
}

// info 统一流式对话失败结果
export interface UnifiedStreamChatFailure {
  // info 失败标记
  success: false;
  // info 错误消息
  error: string;
}

// info 统一流式对话结果 - 成功返回 data，失败返回 error
export type UnifiedStreamChatResult =
  | UnifiedStreamChatSuccess
  | UnifiedStreamChatFailure;

// info 类型守卫 - 判断 DispatchStreamResult 是否为错误分支
function isStreamError(
  result: DispatchStreamResult,
): result is UnifiedStreamError {
  return (
    typeof result === 'object' &&
    result !== null &&
    'success' in result &&
    (result as UnifiedStreamError).success === false
  );
}

// info 统一流式对话 - 根据 topicId 分流到 Agent Session 或 Edge AI
// info 模式：POST 立即返回调度结果，后续 chunk 通过 IPC 事件推送
// info 异常时返回 { success: false, error }，不向调用方抛出
export async function handleUnifiedStreamChat(
  params: UnifiedStreamChatRequest,
  webContents: WebContents,
): Promise<UnifiedStreamChatResult> {
  const streamManager = getStreamManager();
  const topicId = params.topicId;

  aiLogger.info(
    `[unifiedStreamChat] 收到统一流式请求: topicId=${topicId}, ` +
      `trigger=${params.trigger ?? 'submit-message'}`,
  );

  try {
    // info 创建 IPC 监听器并注册到 StreamManager
    const ipcListener = new IpcWebContentsListener(webContents, topicId);
    streamManager.addListener(topicId, ipcListener);
    // info F1: 记录流创建者 webContents.id，供 attach 端点归属校验
    streamManager.setStreamCreator(topicId, webContents.id);

    // info 构造统一请求
    const req: UnifiedStreamRequest = {
      topicId,
      trigger: params.trigger ?? 'submit-message',
      userMessage: params.userMessage,
      edgeParams: params.edgeParams,
      agentSessionParams: params.agentSessionParams,
      reasoningEffort: params.reasoningEffort,
      parentAnchorId: params.parentAnchorId,
    };

    // info 调用统一调度
    const response = await streamManager.dispatch(ipcListener, req);

    // info 调度返回错误分支时透传错误
    if (isStreamError(response)) {
      aiLogger.warn(
        `[unifiedStreamChat] 调度失败: topicId=${topicId}, error=${response.error}`,
      );
      return { success: false, error: response.error };
    }

    return { success: true, data: response };
  } catch (err) {
    // info 兜底捕获未预期异常，返回结构化错误避免渲染端拿到 rejected promise
    const message = err instanceof Error ? err.message : String(err);
    aiLogger.error(
      `[unifiedStreamChat] 异常: topicId=${topicId}, error=${message}`,
    );
    return { success: false, error: message };
  }
}

// info 统一流中止
export async function handleUnifiedAbort(
  topicId: string,
): Promise<{ data: { ok: boolean } }> {
  const streamManager = getStreamManager();
  streamManager.abort(topicId, 'user-requested');
  aiLogger.info(`[unifiedStreamChat] 中止流: topicId=${topicId}`);

  return { data: { ok: true } };
}
