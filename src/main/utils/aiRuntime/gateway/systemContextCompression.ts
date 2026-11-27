// info 网关系统轮次的上下文压缩：摘要压缩优先，其后 token 裁剪
// info 复用 core 的压缩工具函数，保持与原系统 Agent 相同的 token 预算策略
// info 压缩失败时降级为裁剪，保证请求不被本地处理中断

import type { ModelMessage } from 'ai';
import type { AiRuntimeCore } from '../core/AiRuntimeCore';
import type { AIAssistantRuntimeConfig } from '../core/types';
import {
  alignTrimStartToUserBoundary,
  applyCompaction,
  compactMessages,
  decideCompression,
  estimateTokenCounter,
  trimMessagesByTokens,
} from '../core/contextCompressor';
import { countContextOverrun, MIN_FITTED_OUTPUT_TOKENS, OUTPUT_FIT_HEADWAY_TOKENS } from '../core/outputBudgetCore';
import { createLanguageModel } from '../core/modelFactory';
import { aiLogger } from '../../logger';

// info 上下文压缩入参
export interface CompressContextParams {
  // info 运行时核心（用于解析窗口配置）
  core: AiRuntimeCore;
  // info 待压缩的历史消息
  contextMessages?: ModelMessage[];
  // info 系统提示词（参与 token 估算）
  systemPrompt: string;
  // info 用户消息纯文本（参与 token 估算）
  userMessageText: string;
  // info 请求级运行时配置
  runtimeConfig?: AIAssistantRuntimeConfig;
}

// info 按上下文窗口压缩历史消息
// info 未提供历史消息时原样返回（含 undefined），与调用方契约一致
export async function compressSystemContext(
  params: CompressContextParams,
): Promise<ModelMessage[] | undefined> {
  const { contextMessages } = params;
  if (!contextMessages || contextMessages.length === 0) {
    return contextMessages;
  }

  // info 模型上下文窗口：请求级配置优先，其次全局配置，缺省 32K
  const contextWindow =
    params.runtimeConfig?.capabilities?.contextWindow ??
    (await params.core.resolveRuntimeConfig()).capabilities?.contextWindow ??
    32_000;

  // info 当前压缩决策
  let decision = decideCompression(
    contextMessages,
    params.systemPrompt,
    params.userMessageText,
    { contextWindow, minKeepPairs: 3 },
  );

  // info 压缩后的消息基线
  let workingMessages = contextMessages;

  // info 摘要压缩：仅在超过窗口 50% 时触发
  if (decision.shouldCompact && decision.compactRange) {
    const compactRange = decision.compactRange;
    try {
      // info 摘要模型使用同一份运行时配置
      const config =
        params.runtimeConfig ?? (await params.core.resolveRuntimeConfig());
      // info 用摘要消息替换旧消息
      const summaryMessage = await compactMessages(
        contextMessages,
        compactRange,
        createLanguageModel(config),
      );
      workingMessages = applyCompaction(
        contextMessages,
        compactRange,
        summaryMessage,
      );

      aiLogger.info(
        `[GatewaySystemTurn] 上下文已压缩: ${compactRange.endIndex + 1} 条消息 → 摘要`,
      );

      // info 压缩后重新评估是否仍需裁剪
      const reEvaluated = decideCompression(
        workingMessages,
        params.systemPrompt,
        params.userMessageText,
        { contextWindow },
      );
      if (!reEvaluated.shouldTrim) {
        return workingMessages;
      }
      decision = reEvaluated;
    } catch (err) {
      // info 压缩失败降级为裁剪
      aiLogger.warn(
        `[GatewaySystemTurn] compact 失败，降级为 trim: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  aiLogger.info(
    `[GatewaySystemTurn] 上下文压缩评估: contextWindow=${contextWindow}, ` +
      `adaptiveRatio=${decision.adaptiveRatio}, estimatedTokens=${decision.currentTokens}, ` +
      `triggerTokens=${decision.trimTargetTokens}, shouldTrim=${decision.shouldTrim}`,
  );

  if (!decision.shouldTrim) {
    return alignTrimStartToUserBoundary(workingMessages);
  }

  // info 超窗预判：prompt 已越过「窗口 − 头寸 − 最小输出」时，裁剪目标不得高于该硬上限，
  // info 保证 trim 后 prompt + 最小输出仍能落回窗口（输出预算拟合在运行时核心另有兜底）
  const overrunTokens = countContextOverrun(
    contextWindow,
    { systemPrompt: [params.systemPrompt], messages: workingMessages },
    estimateTokenCounter,
  );
  const hardTrimTarget = Math.max(
    1,
    contextWindow - OUTPUT_FIT_HEADWAY_TOKENS - MIN_FITTED_OUTPUT_TOKENS,
  );
  const trimTargetTokens =
    overrunTokens !== undefined
      ? Math.min(decision.trimTargetTokens, hardTrimTarget)
      : decision.trimTargetTokens;
  if (overrunTokens !== undefined) {
    aiLogger.warn(
      `[GatewaySystemTurn] 上下文已超窗预判: tokens=${overrunTokens}, ` +
        `window=${contextWindow}, trimTarget=${trimTargetTokens}`,
    );
  }

  // info token 级裁剪：保留最近消息（超窗时允许低于期望保留轮次）
  const trimResult = trimMessagesByTokens(
    workingMessages,
    trimTargetTokens,
    3,
  );
  if (trimResult.trimmedCount > 0) {
    aiLogger.info(
      `[GatewaySystemTurn] 上下文已裁剪: ` +
        `${workingMessages.length} → ${trimResult.messages.length} 条, ` +
        `trimmed=${trimResult.trimmedCount}, ` +
        `tokens=${trimResult.estimatedTokens}/${trimTargetTokens}`,
    );
    return trimResult.messages;
  }

  return alignTrimStartToUserBoundary(trimResult.messages);
}
