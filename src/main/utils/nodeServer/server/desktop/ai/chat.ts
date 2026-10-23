import type { LogicFuncProps } from '../../../router';
import { getDesktopAiAgent } from '../../../../aiRuntime/agents/DesktopAiAgent';
import type { TerminalChatParams } from '../../../../aiRuntime/agents/terminal/types';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';
import { runFeatureChatStream } from '../../ai/shared/streamChat';
// info 批量路径同样剥离思考完整性字段（与 SSE 出口一致，渲染侧只见 content）
import { stripThinkIntegrityFields } from '../../ai/shared/sseIntegrityStrip';

// info 桌面管理对话请求
interface DesktopChatRequest {
  // info 用户消息
  message: string;
  // info 会话 ID
  conversationId?: string;
  // info 历史消息
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  // info 指定模型 ID
  modelId?: string;
  // info 温度参数
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度
  reasoningEffort?: string;
  // info 是否使用 SSE 流式（默认 true）
  stream?: boolean;
  // info 渲染端生成的用户消息 ID（按此 ID 持久化，统一渲染端/DB 两套 ID 体系）
  clientMessageId?: string;
}

// info 桌面管理对话响应（非流式兼容格式）
interface DesktopChatResponse {
  // info 对话事件列表
  events: EdgeChatSseEvent[];
}

type DesktopChatProps = LogicFuncProps<DesktopChatResponse, DesktopChatRequest>;

// info 构建 desktop 对话参数
// info terminal 相关字段为占位值（desktop agent 仅消费 message/history/conversationId 等，不使用终端字段）
// info 仅为满足共享 runFeatureChatStream 的 TerminalChatParams 类型约束
function buildDesktopChatParams(
  body: DesktopChatRequest,
  signal?: AbortSignal,
): TerminalChatParams {
  return {
    message: body.message,
    // info 终端占位字段（desktop 不使用）
    terminalOutput: '',
    terminalKey: 'desktop',
    terminalType: 'terminal',
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    clientMessageId: body.clientMessageId,
    signal,
  };
}

// info 桌面管理 AI 流式对话（SSE 模式）— 共享 SSE 处理（含审批循环）
async function handleStreamChat(
  requestData: DesktopChatProps,
): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  const agent = getDesktopAiAgent();
  const conversationId = body.conversationId ?? 'default';

  // info 设置 SSE 响应头
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const abortController = new AbortController();
  res.on('close', () => {
    aiLogger.info('[desktop/AI/chat] 客户端断开连接，中止 Agent');
    abortController.abort('client-disconnected');
  });

  aiLogger.info(
    `[desktop/AI/chat] SSE 流式请求: conversationId=${conversationId}, ` +
      `modelId=${body.modelId || '未指定'}, historyLen=${body.history?.length || 0}`,
  );

  const chatParams = buildDesktopChatParams(body, abortController.signal);

  // info 委托共享 SSE 处理器执行流式对话 + 审批循环
  await runFeatureChatStream(agent, chatParams, conversationId, res, abortController, 'desktop/AI/chat');
}

// info 桌面管理 AI 对话（非流式兼容模式，收集所有事件后 JSON 返回）
async function handleBatchChat(
  requestData: DesktopChatProps,
): Promise<{ data: { events: EdgeChatSseEvent[] } }> {
  const {
    requestBody: { body },
  } = requestData;

  const agent = getDesktopAiAgent();
  const chatParams = buildDesktopChatParams(body);

  const events: EdgeChatSseEvent[] = [];

  try {
    for await (const event of agent.chat(chatParams)) {
      events.push(stripThinkIntegrityFields(event));

      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }

    aiLogger.info(`[desktop/AI/chat] 对话完成: events=${events.length}`);

    return { data: { events } };
  } catch (error) {
    aiLogger.error(`[desktop/AI/chat] 对话异常: ${String(error)}`);

    events.push({
      type: 'error',
      message: '服务端异常，请重试',
      code: 'DESKTOP_AI_CHAT_FAILED',
    });

    return { data: { events } };
  }
}

// info 桌面管理 AI 对话入口
// info 当 stream=true（默认）时使用 SSE 流式响应，客户端断开自动中止 Agent
// info 当 stream=false 时使用兼容的非流式 JSON 响应
export default async function (requestData: DesktopChatProps) {
  const { requestBody: { body } } = requestData;
  const useStream = body.stream !== false;

  if (useStream) {
    return handleStreamChat(requestData);
  }

  return handleBatchChat(requestData);
}
