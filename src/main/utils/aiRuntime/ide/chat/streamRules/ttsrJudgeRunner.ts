/**
 * 流规则判官执行体
 *
 * 对已完成输出按规则问题做是/否判定；异常与超时一律返回 0，
 * 由协调器记录降级并继续主流程，不阻塞回复。
 */
import { generateText } from 'ai';
import { createLanguageModel } from '../../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../../core/types';
import {
  TTSR_JUDGE_MAX_CONTENT_CHARS,
  type TtsrJudge,
} from './ttsrRuleTypes';

/** 判官创建选项 */
export interface CreateTtsrJudgeOptions {
  /** 判官模型运行时配置 */
  modelConfig: AIAssistantRuntimeConfig;
  /** 是否启用（辅助模型策略关闭时传 false） */
  enabled?: boolean;
  /** 单次判定超时（毫秒） */
  timeoutMs?: number;
  /** 输出上限（默认 8，仅需一个 YES/NO） */
  maxOutputTokens?: number;
}

/** 默认判定超时 */
const DEFAULT_JUDGE_TIMEOUT_MS = 15_000;

/** 默认输出上限 */
const DEFAULT_JUDGE_MAX_OUTPUT_TOKENS = 8;

/** 解析是/否回答（只有明确肯定才算命中） */
function parseYes(text: string): number {
  return /^\s*(?:yes|true|是)\b/i.test(text) ? 1 : 0;
}

/**
 * 创建流规则判官
 * @param options 判官模型与超时配置
 * @returns 判官函数（返回 yes 概率）
 */
export function createTtsrJudge(options: CreateTtsrJudgeOptions): TtsrJudge {
  const enabled = options.enabled !== false;
  const timeoutMs = options.timeoutMs ?? DEFAULT_JUDGE_TIMEOUT_MS;
  const maxOutputTokens = options.maxOutputTokens ?? DEFAULT_JUDGE_MAX_OUTPUT_TOKENS;
  return async (input) => {
    if (!enabled) {
      return 0;
    }
    const content =
      input.content.length > TTSR_JUDGE_MAX_CONTENT_CHARS
        ? input.content.slice(0, TTSR_JUDGE_MAX_CONTENT_CHARS)
        : input.content;
    const prompt =
      '你是输出规则判定器。只回答 YES 或 NO，不要解释。\n' +
      `输出主题：${input.subject}\n` +
      `判定问题：${input.question}\n` +
      `输出内容：\n${content}`;
    try {
      const result = await generateText({
        model: createLanguageModel(options.modelConfig),
        prompt,
        maxOutputTokens,
        temperature: 0,
        abortSignal: AbortSignal.timeout(timeoutMs),
      });
      return parseYes(result.text);
    } catch {
      return 0;
    }
  };
}
