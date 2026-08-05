// info Edge AI SSE 流式对话 — 对齐终端方案，使用共享 SSE 处理器
// info Edge 特有差异：elementContext / pageContext / tabUrl / skillFilter → 构造 chatParams

import type { LogicFuncProps } from '../../../router';
import { getEdgeAiAgent } from '../../../../aiRuntime/agents/EdgeAiAgent';
import type { EdgeChatParams } from '../../../../aiRuntime/agents/edge/types';
import type { TerminalChatParams, TerminalChatSseEvent } from '../../../../aiRuntime/agents/terminal/types';
import { runFeatureChatStream } from '../../ai/shared/streamChat';
import { aiLogger } from '../../../../logger';
import { runSubagentChat } from '../../ai/subagent/subagentChat';
import type { AttachmentFile } from '../../../../aiRuntime/agents/shared/fileUtils';

// info Edge AI 对话请求（支持元素上下文 + 整页分析）
export interface EdgeChatRequest {
  message: string;
  elementContext?: unknown;
  pageContext?: unknown;
  skillFilter?: string[];
  tabUrl?: string;
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  conversationId?: string;
  tabId?: string;
  modelId?: string;
  temperature?: number;
  maxTokens?: number;
  reasoningEffort?: string;
  stream?: boolean;
  // info F38 子智能体标识（非空时直接执行该子智能体）
  agentId?: string;
  // info 附件文件列表（与渲染端 FileUIPart 同构）
  files?: AttachmentFile[];
  // info 选中的知识库 ID 列表（用于知识库搜索工具限制范围）
  knowledgeBaseIds?: number[];
  // info 实体引用列表（@ 面板选择的对话引用）
  references?: { id: string; promptText: string }[];
  // info 网络搜索开关（前端 composer 工具栏切换）
  webSearch?: boolean;
  // info P1: 运行时模式：'default' | 'plan'（Claude Code Plan 模式）
  permissionMode?: 'default' | 'plan';
  // info P1: Plan 模式专用 — 计划模型 ID
  planModelId?: string;
  // info P1: Plan 模式专用 — 小模型 ID
  smallModelId?: string;
}

// info Edge AI 对话响应（非流式兼容格式）
export interface EdgeChatResponse {
  events: TerminalChatSseEvent[];
}

type EdgeChatProps = LogicFuncProps<EdgeChatResponse, EdgeChatRequest>;

// info 整页上下文允许的最大字节数（256KB）
const MAX_PAGE_CONTEXT_BYTES = 256 * 1024;

// info Edge AI SSE 流式对话
async function handleStreamChat(
  requestData: EdgeChatProps,
): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  // info 安全检查：限制 pageContext 大小
  let pageContextBytes = 0;
  if (body.pageContext) {
    try {
      pageContextBytes = Buffer.byteLength(JSON.stringify(body.pageContext), 'utf8');
    } catch { /* ignore */ }
    if (pageContextBytes > MAX_PAGE_CONTEXT_BYTES) {
      aiLogger.warn(`[edge/AI/chat] pageContext 过大 (${pageContextBytes} bytes), 拒绝请求`);
      res.writeHead(400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        events: [{ type: 'error', message: '页面上下文过大，请刷新页面后重试', code: 'PAGE_CONTEXT_TOO_LARGE' }],
      }));
      return;
    }
  }

  const agent = getEdgeAiAgent();
  const conversationId = body.conversationId || 'default';

  aiLogger.info(
    `[edge/AI/chat] SSE 流式请求: conversationId=${conversationId}, modelId=${body.modelId || '未指定'}, ` +
      `pageContextBytes=${pageContextBytes}`,
  );

  // info 设置 SSE 响应头
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const abortController = new AbortController();
  // info 客户端断开（用户暂停/停止）→ 中止 agent（对齐 page-agent stop 机制）
  // info abortSignal 传入 edgePageAgent 的 streamText，LLM 调用和工具执行都会中止
  res.on('close', () => {
    aiLogger.info('[edge/AI/chat] 客户端断开连接，中止 Agent');
    abortController.abort('client-disconnected');
    if (!res.writableEnded) {
      res.end();
    }
  });

  // info F38 子智能体直接对话模式（不走主 Agent 编排）
  if (body.agentId) {
    aiLogger.info(`[edge/AI/chat] 子智能体直接对话: agentId=${body.agentId}`);
    await runSubagentChat(body.agentId, body.message, res, abortController);
    return;
  }

  // info 构造 chatParams — Edge 特有字段映射到 TerminalChatParams
  const chatParams = {
    message: body.message,
    elementContext: body.elementContext,
    pageContext: body.pageContext,
    skillFilter: body.skillFilter,
    tabUrl: body.tabUrl,
    history: body.history,
    conversationId: body.conversationId,
    tabId: body.tabId,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    files: body.files,
    knowledgeBaseIds: body.knowledgeBaseIds,
    references: body.references,
    webSearch: body.webSearch,
    permissionMode: body.permissionMode,
    planModelId: body.planModelId,
    smallModelId: body.smallModelId,
    signal: abortController.signal,
  } as unknown as TerminalChatParams;

  // info 委托共享 SSE 处理器执行流式对话 + 审批循环
  await runFeatureChatStream(agent, chatParams, conversationId, res, abortController, 'edge/AI/chat');
}

// info Edge AI 非流式对话（兼容模式）
async function handleBatchChat(
  requestData: EdgeChatProps,
): Promise<{ data: { events: TerminalChatSseEvent[] } }> {
  const { requestBody: { body } } = requestData;
  const agent = getEdgeAiAgent();

  const chatParams = {
    message: body.message,
    elementContext: body.elementContext,
    pageContext: body.pageContext,
    skillFilter: body.skillFilter,
    tabUrl: body.tabUrl,
    history: body.history,
    conversationId: body.conversationId,
    tabId: body.tabId,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    files: body.files,
  } as unknown as EdgeChatParams;

  const events: TerminalChatSseEvent[] = [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    for await (const event of (agent as any).chat(chatParams)) {
      events.push(event);
      if (event.type === 'done' || event.type === 'error') break;
    }
    return { data: { events } };
  } catch {
    events.push({ type: 'error', message: '服务端异常，请重试', code: 'EDGE_AI_CHAT_FAILED' });
    return { data: { events } };
  }
}

// info Edge AI 对话入口
export default async function (requestData: EdgeChatProps) {
  const { requestBody: { body } } = requestData;
  const useStream = body.stream !== false;

  if (useStream) {
    return handleStreamChat(requestData);
  }
  return handleBatchChat(requestData);
}
