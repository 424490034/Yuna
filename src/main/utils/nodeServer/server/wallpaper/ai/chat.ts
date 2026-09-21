// info 壁纸 AI 对话端点 — 双模式（SSE 流式 / 非流式 JSON 兼容）
// info 完全复用终端 chat.ts 的 handleStreamChat / handleBatchChat 模式
// info 壁纸省略终端特有初始化（不注册 IPC 桥，壁纸不操作页面）

import type { LogicFuncProps } from '../../../router';
import { getWallpaperAiAgent } from '../../../../aiRuntime/agents/WallpaperAiAgent';
import type { FeatureChatParams } from '../../../../aiRuntime/agents/shared/featureChatParams';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';
import type { AttachmentFile } from '../../../../aiRuntime/agents/shared/fileUtils';
import { aiLogger } from '../../../../logger';
import { runFeatureChatStream } from '../../ai/shared/streamChat';

// info 壁纸对话请求（升级：新增 stream/modelId/temperature/maxTokens/reasoningEffort/maxSteps/files 字段）
export interface WallpaperChatRequest {
  // info 用户消息
  message: string;
  // info 会话 ID，缺省回退 'default'
  conversationId?: string;
  // info 历史消息（一般由 sessionManager 维护，可不传）
  history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  // info 指定模型 ID（按账户解析 provider）
  modelId?: string;
  // info 温度参数（0-2）
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度
  reasoningEffort?: string;
  // info 是否使用 SSE 流式（默认 true）
  stream?: boolean;
  // info 附件文件列表（图片/视频/文件夹，用于批量添加）
  files?: AttachmentFile[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
  // info 渲染端生成的用户消息 ID（按此 ID 持久化，统一渲染端/DB 两套 ID 体系）
  clientMessageId?: string;
}

// info 壁纸对话响应（非流式兼容格式）
interface WallpaperChatResponse {
  // info 对话事件列表
  events: EdgeChatSseEvent[];
}

type WallpaperChatProps = LogicFuncProps<
  WallpaperChatResponse,
  WallpaperChatRequest
>;

// info 壁纸 AI 流式对话（SSE 模式）— 壁纸无需终端 IPC 桥初始化，直接委托共享处理器
async function handleStreamChat(
  requestData: WallpaperChatProps,
): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  const agent = getWallpaperAiAgent();
  const conversationId = body.conversationId ?? 'default';

  // info 设置 SSE 响应头
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  // info 客户端断开时中止 Agent，避免泄漏
  const abortController = new AbortController();
  res.on('close', () => {
    aiLogger.info('[wallpaper/AI/chat] 客户端断开连接，中止 Agent');
    abortController.abort('client-disconnected');
  });

  aiLogger.info(
    `[wallpaper/AI/chat] SSE 流式请求: conversationId=${conversationId}, ` +
      `modelId=${body.modelId || '未指定'}, historyLen=${body.history?.length || 0}, ` +
      `filesLen=${body.files?.length || 0}`,
  );

  // info 构造对话参数（透传全部流式字段，壁纸无终端特有字段）
  const chatParams: FeatureChatParams = {
    message: body.message,
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    signal: abortController.signal,
    files: body.files,
    permissionMode: body.permissionMode,
    clientMessageId: body.clientMessageId,
  };

  // info 委托共享 SSE 处理器执行流式对话 + 审批循环
  await runFeatureChatStream(
    agent,
    chatParams,
    conversationId,
    res,
    abortController,
    'wallpaper/AI/chat',
  );
}

// info 壁纸 AI 对话（非流式兼容模式，收集所有事件后 JSON 返回）
// info 同样监听客户端断开并中止 Agent，避免后台空转
async function handleBatchChat(
  requestData: WallpaperChatProps,
): Promise<{ data: { events: EdgeChatSseEvent[] } }> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  const agent = getWallpaperAiAgent();

  // info 客户端断开时中止 Agent，避免后台空转
  const abortController = new AbortController();
  res.on('close', () => {
    abortController.abort('client-disconnected');
  });

  // info 构造对话参数（非流式也传 signal，支持客户端断开中止）
  const chatParams: FeatureChatParams = {
    message: body.message,
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    signal: abortController.signal,
    files: body.files,
    permissionMode: body.permissionMode,
    clientMessageId: body.clientMessageId,
  };

  const events: EdgeChatSseEvent[] = [];

  try {
    for await (const event of agent.chat(chatParams)) {
      events.push(event);

      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }

    aiLogger.info(`[wallpaper/AI/chat] 对话完成: events=${events.length}`);

    return { data: { events } };
  } catch (error) {
    aiLogger.error(
      `[wallpaper/AI/chat] 对话异常: errorType=${typeof error}, name=${error instanceof Error ? error.name : 'unknown'}`,
    );

    events.push({
      type: 'error',
      message: '服务端异常，请重试',
      code: 'WALLPAPER_AI_CHAT_FAILED',
    });

    return { data: { events } };
  }
}

// info 壁纸 AI 流式对话入口
// info 当 stream=true（默认）时使用 SSE 流式响应，客户端断开自动中止 Agent
// info 当 stream=false 时使用兼容的非流式 JSON 响应
export default async function (requestData: WallpaperChatProps) {
  const { requestBody: { body } } = requestData;
  const useStream = body.stream !== false;

  if (useStream) {
    return handleStreamChat(requestData);
  }

  return handleBatchChat(requestData);
}
