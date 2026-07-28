// info 翻译服务 — 直接调用 AiRuntimeCore 进行流式翻译，不经过 Agent 链路
// info 支持模型选择参数透传，通过 resolveRuntimeConfigForAccount 解析运行时配置
import { getAiRuntimeCore } from '../core/AiRuntimeCore';
import { resolveRuntimeConfigForAccount } from '../core/resolveAIAssistantRuntimeConfig';
import { aiLogger } from '../../logger';

// info 翻译服务事件类型
export interface TranslateEvent {
  type: 'text-delta' | 'done' | 'error';
  text?: string;
  message?: string;
  code?: string;
}

// info 翻译请求参数
export interface TranslateRequest {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
  modelId?: string;
}

// info 翻译系统提示词模板
function buildTranslateSystemPrompt(targetLanguage: string): string {
  return `You are a professional translator. Translate the following text to ${targetLanguage}. Rules:
1. Only output the translated text, no explanations, no notes.
2. Preserve the original formatting (line breaks, paragraphs, etc.).
3. If the text is already in ${targetLanguage}, just return it as-is.
4. For technical terms, use the most commonly accepted translation.`;
}

// info 翻译服务
export class TranslateService {
  // info 流式翻译
  async *translate( params: TranslateRequest & { signal?: AbortSignal } ): AsyncGenerator<TranslateEvent> {
    const { text, targetLanguage, sourceLanguage, modelId, signal } = params;

    try {
      const core = getAiRuntimeCore();
      const systemPrompt = buildTranslateSystemPrompt(targetLanguage);

      // info 构建运行时配置覆盖（指定模型时）
      let runtimeConfigOverride = undefined;
      if (modelId) {
        const config = await resolveRuntimeConfigForAccount(modelId);
        if (config) {
          runtimeConfigOverride = config;
          aiLogger.info(`[TranslateService] 使用指定模型: ${modelId}`);
        } else {
          aiLogger.warn(`[TranslateService] 未找到模型 ${modelId}，使用默认模型`);
        }
      }

      // info 调用 AI 运行时流式生成
      const { streamResult } = await core.streamChat({
        systemPrompt,
        userMessage: text,
        tools: {},
        maxSteps: 1,
        abortSignal: signal,
        runtimeConfigOverride,
      });

      // info 消费流式输出
      for await (const part of streamResult.fullStream) {
        if (part.type === 'text-delta') {
          yield { type: 'text-delta', text: part.text };
        }
        if (part.type === 'error') {
          yield { type: 'error', message: String(part.error), code: 'TRANSLATE_STREAM_ERROR' };
          return;
        }
      }

      // info 翻译完成
      yield { type: 'done' };
    } catch (error: unknown) {
      // info 忽略中止错误
      if (error instanceof Error && error.name === 'AbortError') {
        aiLogger.info('[TranslateService] 翻译被用户取消');
        return;
      }
      aiLogger.error(`[TranslateService] 翻译异常: ${String(error)}`);
      yield { type: 'error', message: String(error), code: 'TRANSLATE_ERROR' };
    }
  }

  // info 语言检测（非流式）
  async detectLanguage( text: string, modelId?: string, signal?: AbortSignal ): Promise<string | null> {
    const systemPrompt = `You are a language detection expert. Identify the language of the following text. Only output the language code (e.g., "zh-cn", "en-us", "ja-jp", "ko-kr", "fr-fr", "de-de", "es-es", "pt-pt", "it-it", "ru-ru", "ar-sa", "th-th", "vi-vn"). If unsure, output "unknown".`;

    try {
      const core = getAiRuntimeCore();

      let runtimeConfigOverride = undefined;
      if (modelId) {
        const config = await resolveRuntimeConfigForAccount(modelId);
        if (config) {
          runtimeConfigOverride = config;
        }
      }

      const result = await core.generate({
        systemPrompt,
        userMessage: text.length > 500 ? text.slice(0, 500) : text,
        tools: {},
        maxSteps: 1,
        abortSignal: signal,
        runtimeConfigOverride,
      });

      const detected = result.text.trim().toLowerCase();
      if (detected === 'unknown' || !detected) return null;
      return detected;
    } catch (error: unknown) {
      if (error instanceof Error && error.name === 'AbortError') {
        return null;
      }
      aiLogger.error(`[TranslateService] 语言检测异常: ${String(error)}`);
      return null;
    }
  }
}

// info 单例
export const translateService = new TranslateService();