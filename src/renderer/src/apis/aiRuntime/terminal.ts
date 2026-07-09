import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { getServePort } from '../../../setupAxios';
import type {
  TerminalChatRequest,
  TerminalChatResponse,
  TerminalChatSseEvent,
} from '../../features/terminal/shared/types/terminalAi';
import { useCallback } from 'react';

// info AI 接口统一超时时间（3 分钟）
const AI_TIMEOUT = 1800000;

// info 终端 AI 非流式对话（兼容旧接口）
export const useTerminalAIChat = () => {
  const [data, fetch] = useRequest<
    { data: TerminalChatResponse },
    TerminalChatRequest
  >(
    {
      url: NodeIPCServerUrl.TerminalAIChat,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  // info 发送对话请求（signal 用于中止请求）
  const chat = useCallback(
    async (params: TerminalChatRequest, signal?: AbortSignal) => {
      return fetch({ data: params, signal });
    },
    [fetch],
  );

  return { data, chat };
};

// info 解析 SSE 数据行，转换为 TerminalChatSseEvent 数组
// info SSE 格式: event: <type>\ndata: <json>\n\n
function parseSseChunk(chunk: string): TerminalChatSseEvent[] {
  const events: TerminalChatSseEvent[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    if (line.startsWith('data: ')) {
      try {
        const event = JSON.parse(line.slice(6)) as TerminalChatSseEvent;
        events.push(event);
      } catch {
        // info 忽略解析失败的 JSON 行
      }
    }
  }

  return events;
}

// info 终端 AI SSE 流式对话
// info 使用原生 fetch + ReadableStream 实现真正的流式响应
// info signal 可用于中止请求和服务端 Agent
export async function fetchTerminalAiStream(
  params: TerminalChatRequest,
  signal: AbortSignal,
  onEvent: (event: TerminalChatSseEvent) => void,
): Promise<void> {
  const port = getServePort();

  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.TerminalAIChat}`,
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
      const errorBody = await response.json() as { error?: { message?: string } };
      detailMsg = errorBody?.error?.message ?? '';
    } catch { /* 解析失败忽略 */ }
    const hint = detailMsg ? `（${detailMsg}）` : '';
    throw new Error(`终端 AI 请求失败（${response.status}）${hint}`);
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
          const events = parseSseChunk(part);
          for (const event of events) {
            onEvent(event);
          }
        }
      }
    }

    // info 处理最后剩余的数据
    if (buffer.trim()) {
      const events = parseSseChunk(buffer);
      for (const event of events) {
        onEvent(event);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
