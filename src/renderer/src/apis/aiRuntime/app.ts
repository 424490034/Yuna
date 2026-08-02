// info 通用助手 AI 流式对话 API
// info 通过 SSE 方式连接到主进程 AppAiAgent，获取流式 AI 回复
// info 范式对齐 fetchTerminalAiStream / fetchEdgeAiStream

import { NodeIPCServerUrl } from '../../consts/request';
import { getServePort } from '../../../setupAxios';

// info 通用助手对话事件类型（复用 TerminalChatSseEvent 的结构，主进程统一返回 TerminalChatSseEvent）
export type AppChatSseEvent = import('../../features/terminal/shared/types/terminalAi').TerminalChatSseEvent;

// info 通用助手对话请求参数
export interface AppChatRequest {
  // info 用户消息
  message: string;
  // info 会话 ID
  conversationId?: string;
  // info 历史消息
  history?: Array<{ role: 'user' | 'assistant'; content: string; files?: Array<{ name: string; type: string; data?: string; path?: string; size: number; uid: string }> }>;
  // info 指定模型 ID
  modelId?: string;
  // info 温度参数
  temperature?: number;
  // info 最大输出 Token 数
  maxTokens?: number;
  // info 推理力度
  reasoningEffort?: string;
  // info 是否使用 SSE 流式（后端默认 true）
  stream?: boolean;
  // info 附件文件列表（优先 path 本地路径；无路径时回退 data base64，与 FileUIPart 同构）
  files?: Array<{ name: string; type: string; data?: string; path?: string; size: number; uid: string }>;
  // info 选中的知识库 ID 列表，用于限制搜索工具的知识库范围
  knowledgeBaseIds?: number[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
}

// info 通用助手 AI 流式对话（SSE 模式）
// info params：请求参数（message/conversationId 等）
// info signal：用于客户端主动中止请求的 AbortSignal
// info onEvent：流式事件回调（think / text-delta / tool-call / tool-result / done / error 等）
export async function fetchAppAiStream(
  params: Record<string, unknown>,
  signal: AbortSignal,
  onEvent: (event: AppChatSseEvent) => void,
): Promise<void> {
  const port = getServePort();
  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.AppAIChat}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, stream: true }),
      signal,
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const hint = errorText ? `: ${errorText}` : `（HTTP ${response.status}）`;
    throw new Error(`通用助手 AI 请求失败${hint}`);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error('无法读取响应流');

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    let done = false;
    while (!done) {
      // info 检查 abort 信号，提前退出循环
      if (signal.aborted) break;
      const readResult = await reader.read();
      done = readResult.done;
      if (done) break;

      const value = readResult.value;
      buffer += decoder.decode(value, { stream: true });

      // info SSE 协议用双换行分隔事件块，最后一段可能不完整留在 buffer 中
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        for (const event of parseSseChunk(part)) {
          onEvent(event);
        }
      }
    }

    // info 处理剩余的未闭合 SSE 数据
    if (buffer.trim()) {
      for (const event of parseSseChunk(buffer)) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
    // info abort 时合成 error 事件，确保上层 useAiChat 的 finally 块能正常触发
    if (signal.aborted) {
      onEvent({ type: 'error', message: '请求已取消', code: 'ABORTED' });
    }
  }
}

// info 解析单段 SSE 文本，提取 data: 行中的 JSON 事件
// info 支持同段内包含多行 data: 前缀的 JSON
function parseSseChunk(chunk: string): AppChatSseEvent[] {
  const events: AppChatSseEvent[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith('data: ')) {
      try {
        const parsed = JSON.parse(trimmed.slice(6));
        events.push(parsed as AppChatSseEvent);
      } catch {
        // info 忽略非 JSON 行
      }
    }
  }

  return events;
}