/**
 * advisorRunner — 旁路第二模型审阅的 IO 执行体（调用第二模型 → 解析分级旁注）。
 *
 * 主轮结束 fire-and-forget 调用；可携带只读工具子集供核验；失败 fail-open 返回空数组。
 */
import { generateText, stepCountIs, type ToolSet } from 'ai';

import type { AIAssistantRuntimeConfig } from '../../core/types';
import { createLanguageModel } from '../../core/modelFactory';
import { buildAdvisorReviewInput, parseAdvisorNotes, type AdvisorNote } from './advisorCore';
import { waitBeforeModelCall } from '../../core/pause/pauseBoundary';

/** advisor 审阅选项 */
export interface AdvisorReviewOptions {
  /** 第二模型运行时配置（设置页 roleModels.advisor 解析产物） */
  modelConfig: AIAssistantRuntimeConfig;
  /** 审阅系统提示词（目录 agent.advisor.system） */
  systemPrompt: string;
  /** 本轮 transcript（有界装配在审阅体内做） */
  transcript: string;
  /** 只读工具子集（缺省则纯文本审阅） */
  tools?: ToolSet;
  /** 跨轮已产出旁注指纹集（命中即不重复产出，防跨轮重注入） */
  previouslySeen?: ReadonlySet<string>;
  /** 最大工具步数（防审阅模型陷入工具循环，默认 3） */
  maxToolSteps?: number;
  /** 输出上限（默认 800） */
  maxOutputTokens?: number;
  /** 单次审阅超时（默认 60s） */
  timeoutMs?: number;
  /** 线程 id，用于暂停门控 */
  threadId?: string;
  /** 外部取消信号 */
  signal?: AbortSignal;
}

/** 默认工具步数上限 */
const ADVISOR_DEFAULT_MAX_TOOL_STEPS = 3;
/** 默认输出 token 上限 */
const ADVISOR_DEFAULT_MAX_OUTPUT_TOKENS = 800;
/** 默认超时 */
const ADVISOR_DEFAULT_TIMEOUT_MS = 60_000;

/**
 * 执行一次 advisor 审阅：调用第二模型并解析分级旁注。
 * 失败（网络/模型异常）返回空数组，绝不抛出（调用方为 fire-and-forget）。
 */
export async function runAdvisorReview(options: AdvisorReviewOptions): Promise<AdvisorNote[]> {
  try {
    const transcript = buildAdvisorReviewInput(options.transcript);
    // info 暂停门控：用户暂停时不在后台继续消耗模型调用
    await waitBeforeModelCall({
      ...(options.threadId ? { threadId: options.threadId } : {}),
      ...(options.signal ? { signal: options.signal } : {}),
    });
    const timeoutSignal = AbortSignal.timeout(options.timeoutMs ?? ADVISOR_DEFAULT_TIMEOUT_MS);
    const result = await generateText({
      model: createLanguageModel(options.modelConfig),
      system: options.systemPrompt,
      prompt: `审阅以下主 agent 的 transcript，按 <severity>: <正文> 格式输出旁注（无问题则不输出）：\n\n${transcript}`,
      ...(options.tools
        ? { tools: options.tools, stopWhen: stepCountIs(options.maxToolSteps ?? ADVISOR_DEFAULT_MAX_TOOL_STEPS) }
        : {}),
      maxOutputTokens: options.maxOutputTokens ?? ADVISOR_DEFAULT_MAX_OUTPUT_TOKENS,
      temperature: 0,
      // info 多步审阅每步前同样驻留，避免暂停期间后台继续调用模型
      prepareStep: async () => {
        await waitBeforeModelCall({
          ...(options.threadId ? { threadId: options.threadId } : {}),
          ...(options.signal ? { signal: options.signal } : {}),
        });
        return {};
      },
      abortSignal: options.signal
        ? AbortSignal.any([options.signal, timeoutSignal])
        : timeoutSignal,
    });
    return parseAdvisorNotes(result.text, options.previouslySeen);
  } catch {
    // info fire-and-forget 语义：审阅失败静默返回空（不抛出、不阻断主链路）
    return [];
  }
}
