/**
 * 朗读口语化改写运行器（IO 支路）：解析模型配置、调用一次性 generateText、产出可朗读口语。
 * 配置解析由上层注册（避免 voice 层反向依赖会话服务）；未注册或解析失败时返回 null，
 * 由调用方回退到既有确定性清洗（toSpeechText）。改写失败不影响朗读主链路。
 */

import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { buildOneshotModelConfig } from '../../core/oneshotCacheRetentionCore';
import {
  rewriteSpeechTextWithLlm,
  type SpeechRewriteGenerator,
} from './speechRewritePromptCore';

/** 朗读改写模型配置解析器（threadId → 配置；不可用返回 null） */
export type SpeechRewriteConfigResolver = (threadId?: string) => AIAssistantRuntimeConfig | null;

/** 已注册的配置解析器（进程级；由会话服务在启动装配时注入） */
let activeResolver: SpeechRewriteConfigResolver | null = null;

/**
 * 注册朗读改写配置解析器（传 null 注销）
 * @param resolver 配置解析器
 */
export function registerSpeechRewriteConfigResolver(
  resolver: SpeechRewriteConfigResolver | null,
): void {
  activeResolver = resolver;
}

/** 改写入参 */
export interface SpeechRewriteRunnerInput {
  /** 待改写文本（通常已由 toSpeechText 清洗） */
  text: string;
  /** 会话线程 id（用于辅助模型解析；缺省用默认模型） */
  threadId?: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/**
 * 把已清洗文本改写为可朗读口语；不可用/失败时返回 null（调用方回退原文本）
 * @param input 改写入参
 * @returns 改写后口语；不可用时为 null
 */
export async function rewriteSpeechForReadAloud(
  input: SpeechRewriteRunnerInput,
): Promise<string | null> {
  if (!input.text || !input.text.trim()) {
    return null;
  }
  const resolver = activeResolver;
  if (!resolver) {
    return null;
  }
  try {
    const config = resolver(input.threadId);
    if (!config) {
      return null;
    }
    const generate: SpeechRewriteGenerator = async (params) => {
      const response = await generateText({
        // info 朗读改写为一次性调用：支持的 provider 关闭写缓存
        model: createLanguageModel(buildOneshotModelConfig(config)),
        system: params.system,
        prompt: params.prompt,
        maxOutputTokens: params.maxOutputTokens,
        temperature: params.temperature,
        ...(input.signal ? { abortSignal: input.signal } : {}),
      });
      return response.text;
    };
    return await rewriteSpeechTextWithLlm({ text: input.text, generate });
  } catch {
    // info 改写失败静默，回退确定性清洗
    return null;
  }
}
