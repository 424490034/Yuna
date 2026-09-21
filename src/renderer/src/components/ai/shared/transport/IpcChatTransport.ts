// info IpcChatTransport - ChatTransport 实现（基于 nodeServer 统一路由 + IPC 事件）
// info 通过 AIStreamOpen 启动统一流，通过 IPC 事件接收 chunk/done/error
// info 适配 ChatContextProvider + StreamManager + IpcWebContentsListener 架构
// info 普通对话与 Agent Session 共用同一传输路径，仅 topicId 格式不同

import type { ChatTransport, UIMessageChunk } from 'ai';
import axios from 'axios';
import { NodeIPCServerUrl } from '../../../../consts/request';
import { getServePort } from '../../../../../setupAxios';
import type { YuanUIMessage } from '../types/message';

// info sendMessages 的 options 类型
type SendMessagesOptions = Parameters<
  ChatTransport<YuanUIMessage>['sendMessages']
>[0];

// info reconnectToStream 的 options 类型
type ReconnectOptions = Parameters<
  ChatTransport<YuanUIMessage>['reconnectToStream']
>[0];

// info IPC 通道名（与主进程 IpcWebContentsListener 保持一致，向后兼容）
const CHUNK_CHANNEL = 'edge-ai-stream:chunk';
const DONE_CHANNEL = 'edge-ai-stream:done';
const ERROR_CHANNEL = 'edge-ai-stream:error';

// info Agent Session 主题前缀（与主进程 agentSession/topic.ts 保持一致）
const AGENT_SESSION_PREFIX = 'agent-session:';

// info Edge AI 主题前缀
const EDGE_TOPIC_PREFIX = 'edge:';

// info Agent Session 扩展参数（透传到主进程 AgentChatContextProvider）
interface AgentSessionTransportParams {
  // info Agent 标识
  agentId: string;
  // info Agent 类型（claudeCode 等）
  agentType: string;
  // info 会话 ID（用于构造 agent-session:<id> 主题）
  sessionId: string;
}

// info sendMessages body 扩展字段（由 useChatWithHistory 调用方传入）
interface TransportRequestBody {
  // info 模型 ID（Edge AI 用，透传到 edgeParams.modelId）
  modelId?: string;
  // info Agent Session 扩展参数（存在时走 Agent Session 路径）
  agentSessionParams?: AgentSessionTransportParams;
  // info Edge AI 扩展参数（elementContext/skillFilter 等）
  edgeParams?: Record<string, unknown>;
  // info 推理力度（reasoning 模型有效）
  reasoningEffort?: string;
  // info 分支消息父锚点 ID（regenerate/resend 时传入）
  parentAnchorId?: string;
  // info 触发类型（重生成时传 regenerate-message，默认 submit-message）
  trigger?: 'submit-message' | 'regenerate-message';
  // info 其他透传字段
  [key: string]: unknown;
}

// info 统一流式对话请求体（与主进程 UnifiedStreamChatRequest 结构保持一致）
interface UnifiedStreamChatRequestBody {
  // info 会话主题标识（agent-session:<id> 或 edge:<chatId>）
  topicId: string;
  // info 用户消息内容
  userMessage: string;
  // info 触发类型（默认 submit-message）
  trigger: 'submit-message' | 'regenerate-message';
  // info Edge AI 扩展参数（conversationId/modelId/elementContext 等）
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

// info 获取 nodeServer base URL
function getBaseUrl(): string {
  const port = getServePort();
  return `http://localhost:${port}/api`;
}

// info 构造 topicId - 根据 body 决定 Agent Session 或 Edge AI 模式
function buildTopicId(
  chatId: string,
  body: TransportRequestBody | undefined,
): string {
  // info Agent Session 模式：agent-session:<sessionId>
  if (body?.agentSessionParams?.sessionId) {
    return `${AGENT_SESSION_PREFIX}${body.agentSessionParams.sessionId}`;
  }
  // info Edge AI 模式：edge:<chatId>
  return `${EDGE_TOPIC_PREFIX}${chatId}`;
}

// info 审批请求载荷（后端 tool-approval-request chunk 的提取结构）
export interface ToolApprovalRequestPayload {
  // info 审批唯一 ID
  approvalId: string;
  // info 工具调用 ID
  toolCallId: string;
  // info 工具名称
  toolName: string;
  // info 工具参数（从 providerMetadata.args 提取）
  toolArgs: Record<string, unknown>;
}

// info 审批请求回调（chatId 区分不同会话）
export type ToolApprovalRequestHandler = (
  approval: ToolApprovalRequestPayload,
) => void;

// info IpcChatTransport - 基于统一路由的 ChatTransport 实现
export class IpcChatTransport implements ChatTransport<YuanUIMessage> {
  // info 活跃的 AbortController 映射（chatId -> controller）
  private activeControllers: Map<string, AbortController> = new Map();

  // info chatId -> topicId 映射（abort 时查找统一路由对应的 topicId）
  private chatTopicMap: Map<string, string> = new Map();

  // info chatId -> 审批请求回调映射（AI SDK useChat 无法解析自定义 chunk 类型，需外部拦截）
  private approvalHandlers: Map<string, ToolApprovalRequestHandler> = new Map();

  // info 注册审批请求回调（组件挂载时调用）
  registerApprovalHandler(
    chatId: string,
    handler: ToolApprovalRequestHandler,
  ): void {
    this.approvalHandlers.set(chatId, handler);
  }

  // info 移除审批请求回调（组件卸载时调用）
  unregisterApprovalHandler(chatId: string): void {
    this.approvalHandlers.delete(chatId);
  }

  // info 发送消息 -> POST AIStreamOpen 启动流 + 订阅 IPC chunk 事件 -> 返回 ReadableStream
  async sendMessages(
    options: SendMessagesOptions,
  ): Promise<ReadableStream<UIMessageChunk>> {
    const { chatId, messages, abortSignal, body } = options;

    // info 创建 AbortController
    const controller = new AbortController();
    this.activeControllers.set(chatId, controller);

    // info 关联外部 abortSignal
    if (abortSignal) {
      if (abortSignal.aborted) {
        controller.abort();
      } else {
        abortSignal.addEventListener('abort', () => controller.abort(), {
          once: true,
        });
      }
    }

    // info 提取最后一条用户消息文本（UIMessage 内容在 parts 中）
    const lastMessage = messages[messages.length - 1];
    const lastMessageText =
      lastMessage?.parts
        ?.filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join('') ?? '';
    const messageContent = lastMessageText || '';

    // info 解析 body 扩展参数
    const transportBody = (body as TransportRequestBody | undefined) ?? {};
    const { agentSessionParams, edgeParams, reasoningEffort, modelId, parentAnchorId, trigger } =
      transportBody;

    // info 构造 topicId 并保存映射
    const topicId = buildTopicId(chatId, transportBody);
    this.chatTopicMap.set(chatId, topicId);

    try {
      // info 构造 UnifiedStreamChatRequest 请求体
    // info trigger：重生成场景传 regenerate-message（body 透传），默认 submit-message
    const requestBody: UnifiedStreamChatRequestBody = {
      topicId,
      userMessage: messageContent,
      trigger: trigger ?? 'submit-message',
    };

      // info Agent Session 模式：透传 agentId/agentType 到 agentSessionParams
      if (agentSessionParams) {
        requestBody.agentSessionParams = {
          agentId: agentSessionParams.agentId,
          agentType: agentSessionParams.agentType,
        };
      } else {
        // info Edge AI 模式：把 conversationId/modelId/edgeParams 合并到 edgeParams
        // info clientMessageId：最后一条消息 ID 随请求透传，主进程按此持久化用户消息（统一两套 ID 体系）
        requestBody.edgeParams = {
          conversationId: chatId,
          ...edgeParams,
          ...(modelId !== undefined ? { modelId } : {}),
          ...(lastMessage?.id ? { clientMessageId: lastMessage.id } : {}),
        };
      }

      // info 透传推理力度
      if (reasoningEffort) {
        requestBody.reasoningEffort = reasoningEffort;
      }

      // info 透传 parentAnchorId（regenerate/resend 场景）
      if (parentAnchorId) {
        requestBody.parentAnchorId = parentAnchorId;
      }

      // info POST 到 AIStreamOpen 启动统一流
      const baseUrl = getBaseUrl();
      const result = await axios.post(
        `${baseUrl}${NodeIPCServerUrl.AIStreamOpen}`,
        requestBody,
        { signal: controller.signal },
      );

      // info 从响应中确认 topicId（主进程返回 UnifiedStreamResponse.topicId）
      const responseData = result.data as
        | { data?: { topicId?: string } }
        | undefined;
      const responseTopicId: string = responseData?.data?.topicId ?? topicId;

      // info 更新映射为主进程返回的 topicId（IPC 事件过滤以此为准）
      this.chatTopicMap.set(chatId, responseTopicId);

      // info 构建 IPC 事件驱动的 ReadableStream
      return this.buildIpcStream(responseTopicId, chatId);
    } catch (error) {
      this.activeControllers.delete(chatId);
      this.chatTopicMap.delete(chatId);
      if (error instanceof DOMException && error.name === 'AbortError') {
        return new ReadableStream<UIMessageChunk>({
          start(ctrl) {
            ctrl.close();
          },
        });
      }
      throw error;
    }
  }

  // info 查询 chatId 对应的流 topicId（未发送过时 undefined）
  getTopicId(chatId: string): string | undefined {
    return this.chatTopicMap.get(chatId);
  }

  // info 重连到进行中的流（暂不支持）
  async reconnectToStream(
    _options: ReconnectOptions,
  ): Promise<ReadableStream<UIMessageChunk> | null> {
    return null;
  }

  // info 中止流 - POST AIStreamAbort 通知主进程统一路由
  abort(chatId: string): void {
    // info 查找 chatId 对应的 topicId（统一路由按 topicId 中止）
    const topicId = this.chatTopicMap.get(chatId) ?? chatId;
    const baseUrl = getBaseUrl();

    // info 通知服务端 abort（统一路由 AIStreamAbort）
    void axios
      .post(`${baseUrl}${NodeIPCServerUrl.AIStreamAbort}`, {
        topicId,
      })
      .catch(() => {
        /* 静默忽略 */
      });

    // info 中止本地 controller
    const controller = this.activeControllers.get(chatId);
    if (controller) {
      controller.abort();
      this.activeControllers.delete(chatId);
    }
    this.chatTopicMap.delete(chatId);
  }

  // info 基于 IPC 事件构建 ReadableStream<UIMessageChunk>
  private buildIpcStream(
    topicId: string,
    chatId: string,
  ): ReadableStream<UIMessageChunk> {
    // info 引用 activeControllers/chatTopicMap 在 ReadableStream 内部使用
    const activeControllers = this.activeControllers;
    const chatTopicMap = this.chatTopicMap;
    const approvalHandlers = this.approvalHandlers;

    // info 提升到 ReadableStream 外层闭包，供 start/cancel 共享注销函数
    let unsubChunk: (() => void) | undefined;
    let unsubDone: (() => void) | undefined;
    let unsubError: (() => void) | undefined;

    return new ReadableStream<UIMessageChunk>({
      start(controller) {
        // info 订阅 IPC chunk 事件
        unsubChunk = window.electron?.ipcRenderer?.on(
          CHUNK_CHANNEL,
          (data: unknown) => {
            try {
              const payload = data as { topicId: string; chunk: UIMessageChunk };
              if (payload.topicId !== topicId) return;

              // info 拦截自定义审批请求 chunk（AI SDK 无法解析，改为回调通知外部）
              // info 后端透传结构：{ type: 'tool-approval-request', approvalId, toolCallId, toolName, providerMetadata }
              const rawChunk = payload.chunk as unknown as {
                type?: string;
                approvalId?: string;
                toolCallId?: string;
                toolName?: string;
                providerMetadata?: { args?: Record<string, unknown> };
              };
              if (rawChunk.type === 'tool-approval-request') {
                const handler = approvalHandlers.get(chatId);
                handler?.({
                  approvalId: rawChunk.approvalId ?? '',
                  toolCallId: rawChunk.toolCallId ?? '',
                  toolName: rawChunk.toolName ?? '',
                  toolArgs: rawChunk.providerMetadata?.args ?? {},
                });
                return;
              }

              // info 将 chunk 转为 UIMessageChunk 格式
              controller.enqueue(payload.chunk);
            } catch {
              // info 解析失败跳过
            }
          },
        );

        // info 订阅 IPC done 事件
        unsubDone = window.electron?.ipcRenderer?.on(
          DONE_CHANNEL,
          (data: unknown) => {
            const payload = data as { topicId?: string; executionId?: string };
            if (payload.topicId !== topicId) return;
            controller.close();
            unsubChunk?.();
            unsubDone?.();
            unsubError?.();
            activeControllers.delete(chatId);
            chatTopicMap.delete(chatId);
          },
        );

        // info 订阅 IPC error 事件
        unsubError = window.electron?.ipcRenderer?.on(
          ERROR_CHANNEL,
          (data: unknown) => {
            const payload = data as {
              topicId?: string;
              error?: { message?: string };
            };
            if (payload.topicId !== topicId) return;
            const errMsg = payload.error?.message ?? '流错误';
            controller.error(new Error(errMsg));
            unsubChunk?.();
            unsubDone?.();
            unsubError?.();
            activeControllers.delete(chatId);
            chatTopicMap.delete(chatId);
          },
        );

        // info 监听 abort 信号
        const activeCtl = activeControllers.get(chatId);
        if (activeCtl) {
          activeCtl.signal.addEventListener(
            'abort',
            () => {
              unsubChunk?.();
              unsubDone?.();
              unsubError?.();
              activeControllers.delete(chatId);
              chatTopicMap.delete(chatId);
            },
            { once: true },
          );
        }
      },

      // info 流被外部 cancel（组件卸载/useChat 取消）时注销 IPC 监听器，防止泄漏
      cancel() {
        unsubChunk?.();
        unsubDone?.();
        unsubError?.();
        activeControllers.delete(chatId);
        chatTopicMap.delete(chatId);
      },
    });
  }
}
