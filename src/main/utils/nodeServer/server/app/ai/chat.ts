import type { LogicFuncProps } from '../../../router';
import { getAppAiAgent } from '../../../../aiRuntime/agents/AppAiAgent';
import type { TerminalChatParams } from '../../../../aiRuntime/agents/terminal/types';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';
import { runFeatureChatStream } from '../../ai/shared/streamChat';
import type { AttachmentFile } from '../../../../aiRuntime/agents/shared/fileUtils';

// info 通用助手对话请求
interface AppChatRequest {
  // info 用户消息
  message: string;
  // info 会话 ID
  conversationId?: string;
  // info 历史消息（支持可选附件 files，用于多模态上下文重建）
  history?: Array<{ role: 'user' | 'assistant'; content: string; files?: AttachmentFile[] }>;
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
  // info 附件文件列表（优先 path 本地路径；无路径时回退 data base64，与渲染端 FileUIPart 同构）
  files?: AttachmentFile[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
  // info P1: Plan 模式专用 — 计划模型 ID（映射到 ANTHROPIC_DEFAULT_SONNET_MODEL）
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型 ID（映射到 ANTHROPIC_DEFAULT_HAIKU_MODEL）
  smallModelId?: string;
  // info 选中的知识库 ID 列表（用于知识库搜索工具限制范围）
  knowledgeBaseIds?: number[];
  // info 实体引用列表（@ 面板选择的对话引用）
  references?: { id: string; promptText: string }[];
  // info 分支消息父锚点 ID（regenerate/resend 时传入，告知后端将新响应关联到此消息为父节点）
  parentAnchorId?: string;
  // info 渲染端生成的用户消息 ID（按此 ID 持久化，统一渲染端/DB 两套 ID 体系）
  clientMessageId?: string;
}

// info 通用助手对话响应（非流式兼容格式）
interface AppChatResponse {
  // info 对话事件列表
  events: EdgeChatSseEvent[];
}

type AppChatProps = LogicFuncProps<AppChatResponse, AppChatRequest>;

// info 构建 app 对话参数
// info terminal 相关字段为占位值（app agent 仅消费 message/history/conversationId 等，不使用终端字段）
// info 仅为满足共享 runFeatureChatStream 的 TerminalChatParams 类型约束
function buildAppChatParams(
  body: AppChatRequest,
  signal?: AbortSignal,
): TerminalChatParams {
  return {
    message: body.message,
    // info 终端占位字段（app 不使用）
    terminalOutput: '',
    terminalKey: 'app',
    terminalType: 'terminal',
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    // info 透传附件（图片转多模态 ImagePart，非图片以清单注入文本，详见 AppAiAgent.buildAppUserMessage）
    files: body.files,
    signal,
    // info 透传运行时模式（app 专用，其他 feature 不会通过此路由）
    permissionMode: body.permissionMode,
    // info P1: Plan 模式多模型参数
    planModelId: body.planModelId,
    smallModelId: body.smallModelId,
    // info 透传知识库 ID 列表和实体引用
    knowledgeBaseIds: body.knowledgeBaseIds,
    references: body.references,
    // info 透传分支父锚点 ID（regenerate/resend 分支关联）
    parentAnchorId: body.parentAnchorId,
    // info 渲染端用户消息 ID（统一渲染端/DB ID 体系，分支重生成依赖）
    clientMessageId: body.clientMessageId,
  };
}

// info 通用助手 AI 流式对话（SSE 模式）— 共享 SSE 处理（含审批循环）
async function handleStreamChat(
  requestData: AppChatProps,
): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  const agent = getAppAiAgent();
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
    aiLogger.info('[app/AI/chat] 客户端断开连接，中止 Agent');
    abortController.abort('client-disconnected');
  });

  aiLogger.info(
    `[app/AI/chat] SSE 流式请求: conversationId=${conversationId}, ` +
      `modelId=${body.modelId || '未指定'}, historyLen=${body.history?.length || 0}`,
  );

  const chatParams = buildAppChatParams(body, abortController.signal);

  // info 委托共享 SSE 处理器执行流式对话 + 审批循环
  await runFeatureChatStream(agent, chatParams, conversationId, res, abortController, 'app/AI/chat');
}

// info 通用助手 AI 对话（非流式兼容模式，收集所有事件后 JSON 返回）
async function handleBatchChat(
  requestData: AppChatProps,
): Promise<{ data: { events: EdgeChatSseEvent[] } }> {
  const {
    requestBody: { body },
  } = requestData;

  const agent = getAppAiAgent();
  const chatParams = buildAppChatParams(body);

  const events: EdgeChatSseEvent[] = [];

  try {
    for await (const event of agent.chat(chatParams)) {
      events.push(event);

      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }

    aiLogger.info(`[app/AI/chat] 对话完成: events=${events.length}`);

    return { data: { events } };
  } catch (error) {
    aiLogger.error(`[app/AI/chat] 对话异常: ${String(error)}`);

    events.push({
      type: 'error',
      message: '服务端异常，请重试',
      code: 'APP_AI_CHAT_FAILED',
    });

    return { data: { events } };
  }
}

// info 通用助手 AI 对话入口
// info 当 stream=true（默认）时使用 SSE 流式响应，客户端断开自动中止 Agent
// info 当 stream=false 时使用兼容的非流式 JSON 响应
export default async function (requestData: AppChatProps) {
  const { requestBody: { body } } = requestData;
  const useStream = body.stream !== false;

  if (useStream) {
    return handleStreamChat(requestData);
  }

  return handleBatchChat(requestData);
}