// info 翻译工具模块
// info 通过独立的翻译 SSE 接口（AppAITranslate）实现文本翻译与语言检测
// info 支持模型选择参数透传
import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getServePort } from '../../../../../../setupAxios';

// info 翻译 SSE 事件（新后端格式）
interface TranslateSseEvent {
  type: 'text-delta' | 'done' | 'error';
  text?: string;
  message?: string;
  code?: string;
}

// info 翻译请求参数
export interface TranslateRequestParams {
  // info 待翻译文本
  text: string;
  // info 目标语言代码（如 en-us / zh-cn）
  targetLanguage: string;
  // info 可选源语言代码（用于辅助翻译）
  sourceLanguage?: string;
  // info 可选模型 ID（accountId/modelId 格式）
  modelId?: string;
}

// info 语言检测参数
export interface DetectLanguageRequestParams {
  // info 待检测文本
  text: string;
}

// info 调用的可选回调
export interface TranslateOptions {
  // info 流式文本回调（累积文本、是否完成）
  onResponse?: (text: string, isComplete: boolean) => void;
  // info 中止信号
  signal?: AbortSignal;
}

// info 解析新格式 SSE 事件
// info 格式: event: text-delta\ndata: {"type":"text-delta","text":"hello"}\n\n
function parseSseEvent(line: string, eventType: string): TranslateSseEvent | null {
  if (!line.startsWith('data: ')) return null;
  try {
    const parsed = JSON.parse(line.slice(6)) as TranslateSseEvent;
    return parsed;
  } catch {
    return null;
  }
}

// info 调用翻译 SSE 接口
async function callTranslateStream(
  requestParams: { text: string; targetLanguage: string; sourceLanguage?: string; modelId?: string },
  options: TranslateOptions,
): Promise<string> {
  const port = getServePort();
  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.AppAITranslate}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(requestParams),
      signal: options.signal,
    },
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    const hint = errorText ? `: ${errorText}` : `（HTTP ${response.status}）`;
    throw new Error(`翻译请求失败${hint}`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('无法读取响应流');
  }

  const decoder = new TextDecoder();
  let buffer = '';
  let accumulated = '';
  let currentEventType = '';

  try {
    let done = false;
    while (!done) {
      const readResult = await reader.read();
      done = readResult.done;
      if (done) break;

      buffer += decoder.decode(readResult.value, { stream: true });

      // info SSE 协议用双换行分隔事件块
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        const lines = part.split('\n');
        let eventData: string | null = null;

        for (const line of lines) {
          if (line.startsWith('event: ')) {
            currentEventType = line.slice(7).trim();
          } else if (line.startsWith('data: ')) {
            eventData = line.slice(6);
          }
        }

        if (eventData) {
          try {
            const parsed = JSON.parse(eventData) as TranslateSseEvent;
            if (parsed.type === 'text-delta' && parsed.text) {
              accumulated += parsed.text;
              options.onResponse?.(accumulated, false);
            } else if (parsed.type === 'error') {
              throw new Error(parsed.message ?? '翻译服务返回错误');
            } else if (parsed.type === 'done') {
              options.onResponse?.(accumulated, true);
            }
          } catch (parseError: unknown) {
            if (parseError instanceof Error && parseError.message !== '翻译服务返回错误') {
              // info 忽略非关键解析错误
            } else {
              throw parseError;
            }
          }
        }
      }
    }

    // info 处理剩余 buffer
    if (buffer.trim()) {
      const lines = buffer.split('\n');
      let eventData: string | null = null;
      for (const line of lines) {
        if (line.startsWith('data: ')) {
          eventData = line.slice(6);
        }
      }
      if (eventData) {
        try {
          const parsed = JSON.parse(eventData) as TranslateSseEvent;
          if (parsed.type === 'text-delta' && parsed.text) {
            accumulated += parsed.text;
          } else if (parsed.type === 'done') {
            options.onResponse?.(accumulated, true);
          }
        } catch {
          // info 忽略解析错误
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return accumulated.trim();
}

// info 翻译文本
export async function translateText(
  params: TranslateRequestParams,
  options: TranslateOptions = {},
): Promise<string> {
  const result = await callTranslateStream(params, options);
  return result;
}

// info 检测语言（通过翻译服务的 detectLanguage 方法）
export async function detectTextLanguage(
  _params: DetectLanguageRequestParams,
  _options: TranslateOptions = {},
): Promise<string> {
  // info 语言检测由 useDetectLang hook 中的 LLM 检测实现
  // info 此函数保留为兼容接口，实际使用 hook 中的检测逻辑
  return 'unknown';
}

// info 判断错误是否为用户主动中止
export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}