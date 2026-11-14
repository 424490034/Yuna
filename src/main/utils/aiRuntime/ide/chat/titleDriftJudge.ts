/**
 * titleDriftJudge — 标题漂移判官 IO 执行体。
 *
 * 用配置的判官模型对「当前标题 + 最近对话窗口」做有界二分类；
 * 超时或异常返回 undefined（判官不可用不结算，调用方下次再问）。
 */
import { generateText } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import {
  buildTitleDriftJudgePrompt,
  parseTitleDriftVerdict,
  TITLE_DRIFT_JUDGE_SYSTEM_PROMPT,
  type TitleDriftTurn,
} from './titleDriftCore';

/** 漂移判官执行选项 */
export interface TitleDriftJudgeOptions {
  /** 当前标题 */
  title: string;
  /** 最近对话窗口 */
  recent: readonly TitleDriftTurn[];
  /** 判官模型运行时配置 */
  modelConfig: AIAssistantRuntimeConfig;
  /** 单次判定超时（默认 15s） */
  timeoutMs?: number;
  /** 外部取消信号 */
  signal?: AbortSignal;
}

/** 默认单次判定超时 */
const TITLE_DRIFT_JUDGE_DEFAULT_TIMEOUT_MS = 15_000;

/** 判官输出上限（只需一个短结论） */
const TITLE_DRIFT_JUDGE_MAX_OUTPUT_TOKENS = 16;

/**
 * 判定标题是否已漂移：true=漂移，false=仍贴合，undefined=判官不可用。
 * @param options 标题、最近对话与模型配置
 * @returns 漂移结论；失败或无法解析 undefined
 */
export async function judgeTitleDrift(
  options: TitleDriftJudgeOptions,
): Promise<boolean | undefined> {
  const timeoutMs = options.timeoutMs ?? TITLE_DRIFT_JUDGE_DEFAULT_TIMEOUT_MS;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  try {
    const result = await generateText({
      model: createLanguageModel(options.modelConfig),
      system: TITLE_DRIFT_JUDGE_SYSTEM_PROMPT,
      prompt: buildTitleDriftJudgePrompt(options.title, options.recent),
      maxOutputTokens: TITLE_DRIFT_JUDGE_MAX_OUTPUT_TOKENS,
      temperature: 0,
      abortSignal: options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal,
    });
    return parseTitleDriftVerdict(result.text);
  } catch {
    // info 判官不可用：不结算，调用方保留计数下次再问
    return undefined;
  }
}
