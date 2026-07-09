import { NodeIPCServerUrl } from '../../consts/request';
import { useRequest } from '../../hooks/useRequest';
import { getServePort } from '../../../setupAxios';
import type { AiChatSseEvent } from '../../components/ai/shared/hooks/useAiChat';
import type {
  DesktopOrganizeRequest,
  DesktopOrganizeResponse,
} from '../../../../main/utils/nodeServer/server/desktop/ai/organize';
import type {
  DesktopClassifyRequest,
  DesktopClassifyResponse,
} from '../../../../main/utils/nodeServer/server/desktop/ai/classify';
import type {
  WallpaperSuggestRequest,
  WallpaperSuggestResponse,
} from '../../../../main/utils/nodeServer/server/desktop/ai/wallpaperSuggest';
import { useCallback } from 'react';

// info AI 接口统一超时时间（3 分钟）
const AI_TIMEOUT = 1800000;

// info 桌面 AI 对话
export const useDesktopAIChat = () => {
  const [data, fetch] = useRequest<
    {
      data: {
        events: Array<{
          type: string;
          content?: string;
          [key: string]: unknown;
        }>;
      };
    },
    { message: string }
  >(
    {
      url: NodeIPCServerUrl.DesktopAIChat,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: true },
  );

  const chat = useCallback(
    async (message: string) => {
      return fetch({ data: { message } });
    },
    [fetch],
  );

  return { data, chat };
};

// info 解析 SSE 数据行，转换为 AiChatSseEvent 数组
// info SSE 格式: event: <type>\ndata: <json>\n\n
function parseSseChunk(chunk: string): AiChatSseEvent[] {
  const events: AiChatSseEvent[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    if (line.startsWith('data: ')) {
      try {
        const event = JSON.parse(line.slice(6)) as AiChatSseEvent;
        events.push(event);
      } catch {
        // info 忽略解析失败的 JSON 行
      }
    }
  }

  return events;
}

// info 桌面 AI SSE 流式对话（对接 useAiChat 的 apiCall）
// info 使用原生 fetch + ReadableStream 实现真正的流式响应
// info signal 可用于中止请求和服务端 Agent
export async function fetchDesktopAiStream(
  params: Record<string, unknown>,
  signal: AbortSignal,
  onEvent: (event: AiChatSseEvent) => void,
): Promise<void> {
  const port = getServePort();

  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.DesktopAIChat}`,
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
    throw new Error(`桌面 AI 请求失败（${response.status}）${hint}`);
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

// info 桌面文件整理
export const useDesktopAIOrganize = () => {
  const [data, fetch] = useRequest<
    { data: DesktopOrganizeResponse },
    DesktopOrganizeRequest
  >(
    {
      url: NodeIPCServerUrl.DesktopAIOrganize,
      method: 'post',
    },
    { manual: true },
  );

  const organize = useCallback(
    async (params: DesktopOrganizeRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, organize };
};

// info 文件智能分类
export const useDesktopAIClassify = () => {
  const [data, fetch] = useRequest<
    { data: DesktopClassifyResponse },
    DesktopClassifyRequest
  >(
    {
      url: NodeIPCServerUrl.DesktopAIClassify,
      method: 'post',
    },
    { manual: true },
  );

  const classify = useCallback(
    async (params: DesktopClassifyRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, classify };
};

// info 动态壁纸建议
export const useDesktopAIWallpaperSuggest = () => {
  const [data, fetch] = useRequest<
    { data: WallpaperSuggestResponse },
    WallpaperSuggestRequest
  >(
    {
      url: NodeIPCServerUrl.DesktopAIWallpaperSuggest,
      method: 'post',
    },
    { manual: true },
  );

  const suggest = useCallback(
    async (params: WallpaperSuggestRequest) => {
      return fetch({ data: params });
    },
    [fetch],
  );

  return { data, suggest };
};

// info 桌面 Skills 列表
export const useDesktopAISkills = () =>
  useRequest<{
    data: {
      skills: Array<{
        slug: string;
        name: string;
        description: string;
        enabled: boolean;
      }>;
    };
  }>(
    {
      url: NodeIPCServerUrl.DesktopAISkills,
      method: 'post',
      timeout: AI_TIMEOUT,
    },
    { manual: false },
  );
