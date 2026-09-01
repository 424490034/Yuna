import type { LogicFuncProps } from '../../../router';
import { getTerminalAiAgent } from '../../../../aiRuntime/agents/TerminalAiAgent';
import { getTerminalIpcBridge } from '../../../../aiRuntime/agents/terminal/terminalIpcBridge';
import windowClass from '../../../mainWindow';
import { getReusableTerminalIntegrationWin } from '../../../../routerWin/terminalIntegration/win';
import type { TerminalChatParams } from '../../../../aiRuntime/agents/terminal/types';
import type { EdgeChatSseEvent } from '../../../../aiRuntime/agents/edge/types';
import { aiLogger } from '../../../../logger';
import { runFeatureChatStream } from '../../ai/shared/streamChat';
import { runSubagentChat } from '../../ai/subagent/subagentChat';
import type { AttachmentFile } from '../../../../aiRuntime/agents/shared/fileUtils';

// info 终端 AI 对话请求
export interface TerminalChatRequest {
  // info 用户消息
  message: string;
  // info 当前终端输出（渲染进程传入）
  terminalOutput: string;
  // info 终端标识
  terminalKey: string;
  // info 终端类型
  terminalType: 'terminal' | 'terminalIntegration';
  // info 当前工作目录
  cwd?: string;
  // info 终端标题
  terminalTitle?: string;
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
  // info 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  mode?: 'resident' | 'claude' | 'opencode';
  // info 最大工具调用步数（默认由 Agent 配置决定）
  maxSteps?: number;
  // info F38 子智能体标识（非空时直接执行该子智能体）
  agentId?: string;
  // info 附件文件列表（优先 path 本地路径；无路径时回退 data base64，与渲染端 FileUIPart 同构）
  files?: AttachmentFile[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
}

// info 终端 AI 对话响应（非流式兼容格式）
export interface TerminalChatResponse {
  events: EdgeChatSseEvent[];
}

type TerminalChatProps = LogicFuncProps<
  TerminalChatResponse,
  TerminalChatRequest
>;

// info 终端 AI 流式对话（SSE 模式）— 终端特有初始化 + 共享 SSE 处理
async function handleStreamChat(
  requestData: TerminalChatProps,
): Promise<void> {
  const {
    requestBody: { body },
    responseBody: res,
  } = requestData;

  // info 注册终端窗口到 IPC 桥（终端特有：使工具可以访问终端 xterm）
  if (body.terminalType === 'terminalIntegration') {
    const tiWin = getReusableTerminalIntegrationWin();
    if (tiWin && !tiWin.isDestroyed()) {
      getTerminalIpcBridge().registerWindow(body.terminalKey, tiWin);
    } else {
      aiLogger.warn('[terminal/AI/chat] terminalIntegration 窗口不可用，工具调用可能失败');
    }
  } else {
    const mainWin = windowClass.getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      getTerminalIpcBridge().registerWindow(body.terminalKey, mainWin);
    }
  }

  const agent = getTerminalAiAgent();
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
    aiLogger.info('[terminal/AI/chat] 客户端断开连接，中止 Agent');
    abortController.abort('client-disconnected');
  });

  // info F38 子智能体直接对话模式（不走主 Agent 编排）
  if (body.agentId) {
    aiLogger.info(`[terminal/AI/chat] 子智能体直接对话: agentId=${body.agentId}`);
    await runSubagentChat(body.agentId, body.message, res, abortController);
    return;
  }

  aiLogger.info(
    `[terminal/AI/chat] SSE 流式请求: terminalKey=${body.terminalKey}, ` +
      `conversationId=${conversationId}, modelId=${body.modelId || '未指定'}, ` +
      `outputLen=${body.terminalOutput?.length || 0}, historyLen=${body.history?.length || 0}`,
  );

  const chatParams: TerminalChatParams = {
    message: body.message,
    terminalOutput: body.terminalOutput,
    terminalKey: body.terminalKey,
    terminalType: body.terminalType,
    cwd: body.cwd,
    terminalTitle: body.terminalTitle,
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    signal: abortController.signal,
    mode: body.mode,
    maxSteps: body.maxSteps,
    files: body.files,
    permissionMode: body.permissionMode,
    // info 渲染端用户消息 ID（统一渲染端/DB ID 体系，分支重生成依赖）
    clientMessageId: body.clientMessageId,
  };

  // info 委托共享 SSE 处理器执行流式对话 + 审批循环
  await runFeatureChatStream(agent, chatParams, conversationId, res, abortController, 'terminal/AI/chat');
}

// info 终端 AI 对话（非流式兼容模式，收集所有事件后 JSON 返回）
async function handleBatchChat(
  requestData: TerminalChatProps,
): Promise<{ data: { events: EdgeChatSseEvent[] } }> {
  const {
    requestBody: { body },
  } = requestData;

  // info 注册终端窗口到 IPC 桥
  if (body.terminalType === 'terminalIntegration') {
    const tiWin = getReusableTerminalIntegrationWin();
    if (tiWin && !tiWin.isDestroyed()) {
      const bridge = getTerminalIpcBridge();
      bridge.registerWindow(body.terminalKey, tiWin);
    }
  } else {
    const mainWin = windowClass.getMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      const bridge = getTerminalIpcBridge();
      bridge.registerWindow(body.terminalKey, mainWin);
    }
  }

  const agent = getTerminalAiAgent();

  const chatParams: TerminalChatParams = {
    message: body.message,
    terminalOutput: body.terminalOutput,
    terminalKey: body.terminalKey,
    terminalType: body.terminalType,
    cwd: body.cwd,
    terminalTitle: body.terminalTitle,
    conversationId: body.conversationId,
    history: body.history,
    modelId: body.modelId,
    temperature: body.temperature,
    maxTokens: body.maxTokens,
    reasoningEffort: body.reasoningEffort,
    mode: body.mode,
    maxSteps: body.maxSteps,
    files: body.files,
    permissionMode: body.permissionMode,
  };

  const events: EdgeChatSseEvent[] = [];

  try {
    for await (const event of agent.chat(chatParams)) {
      events.push(event);

      if (event.type === 'done' || event.type === 'error') {
        break;
      }
    }

    aiLogger.info(`[terminal/AI/chat] 对话完成: events=${events.length}`);

    return { data: { events } };
  } catch (error) {
    aiLogger.error(
      `[terminal/AI/chat] 对话异常: errorType=${typeof error}, name=${error instanceof Error ? error.name : 'unknown'}`,
    );

    events.push({
      type: 'error',
      message: '服务端异常，请重试',
      code: 'TERMINAL_AI_CHAT_FAILED',
    });

    return { data: { events } };
  }
}

// info 终端 AI 流式对话入口
// info 当 stream=true（默认）时使用 SSE 流式响应，客户端断开自动中止 Agent
// info 当 stream=false 时使用兼容的非流式 JSON 响应
export default async function (requestData: TerminalChatProps) {
  const { requestBody: { body } } = requestData;
  const useStream = body.stream !== false;

  if (useStream) {
    return handleStreamChat(requestData);
  }

  return handleBatchChat(requestData);
}
