/**
 * magicApplier — 把辅助模型绑定为 magic 完成器。
 *
 * 复用主进程既有模型工厂与 AI SDK，真实调用 `smol` 角色或 `edit.magic.model`
 * 指定的模型；单次 120 秒总预算，超时/失败回传明确错误，绝不静默成功。
 */

import { generateText } from 'ai';

import { createLanguageModel } from '../../../core/modelFactory';
import type { AIAssistantRuntimeConfig } from '../../../core/types';

import { MAGIC_APPLY_SYSTEM_PROMPT } from './magicPromptCore';
import { MAGIC_APPLY_TIMEOUT_MS, MAGIC_COMPLETION_MAX_TOKENS } from './magicApplyCore';
import { MagicEditError, type MagicCompleter } from './magicTypes';

/** 完成器构造选项 */
export interface MagicCompleterOptions {
  /** 解析后的辅助模型运行时配置 */
  modelConfig: AIAssistantRuntimeConfig;
  /** 模型名（错误信息展示） */
  name: string;
  /** 辅助模型上下文窗口（视图裁剪用） */
  contextWindow?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 总超时（默认 120 秒） */
  timeoutMs?: number;
  /** 单次输出上限（默认与 OMP 一致） */
  maxOutputTokens?: number;
}

/**
 * 构造真实辅助模型完成器：每次请求独立计时，超时与外部取消都会中断底层请求。
 * @param options 完成器选项
 * @returns magic 完成器
 */
export function createMagicCompleter(options: MagicCompleterOptions): MagicCompleter {
  const ceiling = Math.min(
    options.maxOutputTokens ?? MAGIC_COMPLETION_MAX_TOKENS,
    MAGIC_COMPLETION_MAX_TOKENS,
  );
  const timeoutMs = options.timeoutMs ?? MAGIC_APPLY_TIMEOUT_MS;
  return async (request, maxTokens, callSignal) => {
    const timeout = AbortSignal.timeout(timeoutMs);
    const signals = [timeout, ...(options.signal ? [options.signal] : []), ...(callSignal ? [callSignal] : [])];
    const signal = signals.length === 1 ? signals[0] : AbortSignal.any(signals);
    try {
      const result = await generateText({
        model: createLanguageModel(options.modelConfig),
        system: MAGIC_APPLY_SYSTEM_PROMPT,
        prompt: request,
        maxOutputTokens: Math.min(ceiling, maxTokens),
        temperature: 0,
        abortSignal: signal,
      });
      return {
        text: result.text,
        truncated: result.finishReason === 'length',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      throw new MagicEditError(
        `The edit model ${options.name} failed while writing the change: ${message}`,
      );
    }
  };
}
