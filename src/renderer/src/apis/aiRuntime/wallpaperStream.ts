// info 壁纸 AI SSE 流式对话 — 类型定义与 fetch 函数
// info 从 wallpaper.ts 拆分，保持主文件 ≤250 行

import { NodeIPCServerUrl } from '../../consts/request';
import { getServePort } from '../../../setupAxios';
import type { AttachmentFile } from '../../../../main/utils/aiRuntime/agents/shared/fileUtils';

// info 壁纸对话请求（对应后端 WallpaperChatRequest）
export interface WallpaperChatRequest {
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
  // info 附件文件列表（图片/视频/文件夹，用于批量添加）
  files?: AttachmentFile[];
  // info 运行时模式：'default' = AI SDK 原生，'plan' = Claude Code Plan 模式
  permissionMode?: 'default' | 'plan';
  // info 渲染端生成的用户消息 ID（主进程按此持久化，统一渲染端/DB 两套 ID 体系）
  clientMessageId?: string;
}

// info 壁纸 SSE 事件（与终端同构，复用同一联合类型结构）
export type WallpaperChatSseEvent =
  | { type: 'text-delta'; content: string }
  | { type: 'think'; content: string }
  | {
      type: 'tool-call';
      toolName: string;
      args: Record<string, unknown>;
    }
  | { type: 'tool-result'; toolName: string; result: unknown }
  | {
      type: 'tool-approval-request';
      approvalId: string;
      toolCallId: string;
      toolName: string;
      providerMetadata?: Record<string, unknown>;
    }
  | {
      type: 'token-usage';
      inputTokens: number;
      outputTokens: number;
      cachedTokens: number;
      reasoningTokens: number;
      totalTokens: number;
    }
  | { type: 'done'; finishReason?: string }
  | {
      type: 'error';
      message: string;
      code?: string;
      /** HTTP 状态码（如 429/401/503） */
      statusCode?: number;
      /** 是否可重试 */
      retryable?: boolean;
      /** 服务器建议重试等待（ms） */
      retryAfterMs?: number;
    };

// info 解析 SSE 数据行，转换为 WallpaperChatSseEvent 数组
// info SSE 格式: event: <type>\ndata: <json>\n\n
function parseWallpaperSseChunk(chunk: string): WallpaperChatSseEvent[] {
  const events: WallpaperChatSseEvent[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    if (line.startsWith('data: ')) {
      try {
        const event = JSON.parse(line.slice(6)) as WallpaperChatSseEvent;
        events.push(event);
      } catch {
        // info 忽略解析失败的 JSON 行
      }
    }
  }

  return events;
}

// info 壁纸 AI SSE 流式对话
// info 使用原生 fetch + ReadableStream 实现真正的流式响应
// info signal 可用于中止请求和服务端 Agent
export async function fetchWallpaperAiStream(
  params: WallpaperChatRequest,
  signal: AbortSignal,
  onEvent: (event: WallpaperChatSseEvent) => void,
): Promise<void> {
  const port = getServePort();

  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.WallpaperAIChat}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...params, stream: true }),
      signal,
    },
  );

  if (!response.ok) {
    // info 尝试读取响应 body 获取服务端错误详情
    let detailMsg = '';
    try {
      const errorBody = await response.json();
      detailMsg = errorBody?.error?.message ?? '';
    } catch {
      /* 解析失败忽略 */
    }
    const hint = detailMsg ? `（${detailMsg}）` : '';
    throw new Error(`壁纸 AI 请求失败（${response.status}）${hint}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('无法读取响应流');
  }

  const decoder = new TextDecoder();
  let buffer = '';

  try {
    let reading = true;
    while (reading) {
      const { done, value } = await reader.read();
      if (done) {
        reading = false;
        continue;
      }

      buffer += decoder.decode(value, { stream: true });

      // info 按 SSE 双换行分隔事件
      const parts = buffer.split('\n\n');
      // info 最后一个可能是不完整的，保留到下次处理
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        if (part.trim()) {
          const events = parseWallpaperSseChunk(part);
          for (const event of events) {
            onEvent(event);
          }
        }
      }
    }

    // info 处理最后剩余的数据
    if (buffer.trim()) {
      const events = parseWallpaperSseChunk(buffer);
      for (const event of events) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
