// info 翻译工具模块
// info 通过通用助手 AI 流式接口（AppAIChat）实现文本翻译与语言检测
// info 通过构造系统提示词约束模型输出，复用已有 SSE 流式链路

import { NodeIPCServerUrl } from '../../../../../consts/request';
import { getServePort } from '../../../../../../setupAxios';

// info SSE 事件中assistant文本片段的类型字面量
const SSE_EVENT_TYPE_TEXT_DELTA = 'text-delta';
// info SSE 事件中完成信号的类型字面量
const SSE_EVENT_TYPE_DONE = 'done';
// info SSE 事件中错误信号的类型字面量
const SSE_EVENT_TYPE_ERROR = 'error';

// info 通用助手对话 SSE 事件结构（仅取翻译所需字段）
interface AppChatSseEvent {
  // info 事件类型
  type: string;
  // info 文本增量
  text?: string;
  // info 错误消息
  error?: string;
}

// info 翻译请求参数
export interface TranslateRequestParams {
  // info 待翻译文本
  text: string;
  // info 目标语言代码（如 en-us / zh-cn）
  targetLanguage: string;
  // info 可选源语言代码（用于辅助翻译）
  sourceLanguage?: string;
}

// info 语言检测请求参数
export interface DetectLanguageRequestParams {
  // info 待检测文本
  text: string;
}

// info 翻译/检测调用的可选回调
export interface TranslateOptions {
  // info 流式文本回调（累积文本、是否完成）
  onResponse?: (text: string, isComplete: boolean) => void;
  // info 中止信号
  signal?: AbortSignal;
}

// info 构造翻译的系统提示词
// info 通过强约束提示词让模型仅输出译文，便于流式拼接
function buildTranslateSystemPrompt(targetLanguage: string, sourceLanguage?: string): string {
  const sourcePart = sourceLanguage && sourceLanguage !== 'auto'
    ? `源语言为 ${sourceLanguage}。`
    : '';
  return [
    '你是一名专业翻译引擎，仅输出译文，不输出任何解释、注释或额外文字。',
    `${sourcePart}目标语言：${targetLanguage}。`,
    '要求：',
    '1. 直接输出译文，保留原文的换行与标点风格；',
    '2. 不要包裹代码块、不要添加“译文：”等前缀；',
    '3. 若输入为空或无意义，直接输出空字符串。',
  ].join('\n');
}

// info 构造语言检测的系统提示词
// info 强约束模型仅输出语言代码
function buildDetectSystemPrompt(): string {
  return [
    '你是一名语言识别引擎，仅输出语言代码，不输出任何其他内容。',
    '语言代码采用 BCP47 风格小写：例如 en-us、zh-cn、ja-jp、ko-kr、ru-ru、fr-fr、de-de、es-es 等。',
    '规则：',
    '1. 只输出一个语言代码，不要标点、不要解释；',
    '2. 无法识别时输出 unknown。',
  ].join('\n');
}

// info 解析 SSE 文本块为事件列表
// info 复用 fetchAppAiStream 的解析逻辑，按双换行切块、提取 data: 行
function parseSseChunk(chunk: string): AppChatSseEvent[] {
  const events: AppChatSseEvent[] = [];
  const lines = chunk.split('\n');

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data: ')) continue;

    try {
      const parsed = JSON.parse(trimmed.slice(6)) as AppChatSseEvent;
      events.push(parsed);
    } catch {
      // info 忽略非 JSON 数据行
    }
  }

  return events;
}

// info 调用通用助手 SSE 接口
// info requestParams: 请求体（message/system/stream）
// info options: 流式回调与中止信号
async function callAppAiStream(
  requestParams: { message: string; system?: string },
  options: TranslateOptions,
): Promise<string> {
  const port = getServePort();
  const response = await fetch(
    `http://localhost:${port}/api${NodeIPCServerUrl.AppAIChat}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...requestParams, stream: true }),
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

  try {
    let done = false;
    while (!done) {
      const readResult = await reader.read();
      done = readResult.done;
      if (done) break;

      const value = readResult.value;
      buffer += decoder.decode(value, { stream: true });

      // info SSE 协议用双换行分隔事件块，最后一段可能不完整留在 buffer
      const parts = buffer.split('\n\n');
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        for (const event of parseSseChunk(part)) {
          if (event.type === SSE_EVENT_TYPE_TEXT_DELTA && typeof event.text === 'string') {
            accumulated += event.text;
            options.onResponse?.(accumulated, false);
          } else if (event.type === SSE_EVENT_TYPE_ERROR) {
            throw new Error(event.error ?? '翻译服务返回错误');
          } else if (event.type === SSE_EVENT_TYPE_DONE) {
            options.onResponse?.(accumulated, true);
          }
        }
      }
    }

    // info 处理剩余未闭合的 SSE 数据
    if (buffer.trim()) {
      for (const event of parseSseChunk(buffer)) {
        if (event.type === SSE_EVENT_TYPE_TEXT_DELTA && typeof event.text === 'string') {
          accumulated += event.text;
          options.onResponse?.(accumulated, false);
        } else if (event.type === SSE_EVENT_TYPE_DONE) {
          options.onResponse?.(accumulated, true);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }

  return accumulated.trim();
}

// info 翻译文本：调用通用助手 AI 接口，流式拼接结果
export async function translateText(
  params: TranslateRequestParams,
  options: TranslateOptions = {},
): Promise<string> {
  const { text, targetLanguage, sourceLanguage } = params;
  const system = buildTranslateSystemPrompt(targetLanguage, sourceLanguage);

  const result = await callAppAiStream({ message: text, system }, options);
  return result;
}

// info 检测语言：调用通用助手 AI 接口，约束模型仅输出语言代码
export async function detectTextLanguage(
  params: DetectLanguageRequestParams,
  options: TranslateOptions = {},
): Promise<string> {
  const { text } = params;
  const system = buildDetectSystemPrompt();

  const result = await callAppAiStream({ message: text, system }, options);
  return result.toLowerCase();
}

// info 判断错误是否为用户主动中止
// info 浏览器 fetch 在 AbortController.abort() 后会抛出 DOMException
export function isAbortError(error: unknown): boolean {
  if (!error) return false;
  if (error instanceof DOMException && error.name === 'AbortError') return true;
  if (error instanceof Error && error.name === 'AbortError') return true;
  return false;
}
