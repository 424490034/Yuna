// src/main/utils/aiRuntime/core/thinkingReplayGuard.ts
/**
 * 思考回放护栏 — Anthropic 路径发送前签名卫生 + 签名类 400 透明重试 + 端点级拒绝闩锁
 *
 * 回放阶梯（逐级降级，高一级失败才升下一级）：
 * 0. 发送前序列化层已跳过无签名思考块（SDK 告警不上线、native 路径不组装）——
 *    无签名块天然不进请求体，历史层不做预剥：预剥会每轮刷观测告警，
 *    且按「有无 signature」一刀切会误删仅含脱敏密文的合法思考块；
 * 1. 跨模型预剥：历史思考块携带签发模型戳，与当前模型不一致时发送前移除完整性载荷
 *    （签名/脱敏密文均绑定签发模型，跨模型回传会被 provider 判为失配）；
 * 2. 签名类 400 自恢复：命中「签名无效/签名必填」特征时剥除全部思考完整性载荷重试一次
 *    （SDK 对无签名思考块仅告警跳过，重试请求不再触发失配校验）；
 * 3. 端点级拒绝闩锁：重试决策同时按（provider, modelId）钉住「该端点拒绝思考回放」，
 *    后续轮次发送前直接预剥——前缀与成功重试形态一致，prompt cache 恢复稳定命中，
 *    不再对注定失败的签名回放重复付出 400 往返。闩锁按端点身份键控：
 *    本中间件可见身份为 provider+modelId，作为 (baseUrl, modelId) 的最近似键。
 * 拒绝告警仅在闩锁切换时报一次（warn），后续轮次静默预剥。
 */
import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import type { LanguageModelV3, LanguageModelV3Prompt, SharedV3ProviderOptions } from '@ai-sdk/provider';
import { aiLogger } from '../../logger';

// info 签名类拒绝特征（思考签名无效 / 思考签名缺失必填，400 场景的稳定文案）
const THINKING_REPLAY_REJECTION_PATTERNS: RegExp[] = [
  /invalid\s+`?signature`?\s+in\s+`?thinking`?(?:\s+block)?/i,
  /thinking\.signature\b[^"'\n]{0,32}\brequired\b/i,
];

// info 端点级思考回放拒绝闩锁（provider+modelId 键控；进程生命周期内存态，随重启自然清空）
const thinkingReplayDisabledEndpoints = new Set<string>();

/** 闩锁键（provider+modelId，端点身份的中间件可见近似键） */
function thinkingReplayLatchKey(model: Pick<LanguageModelV3, 'provider' | 'modelId'>): string {
  return `${model.provider} / ${model.modelId}`;
}

/** 该端点+模型是否已学习到拒绝思考回放 */
export function isThinkingReplayDisabled(
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
): boolean {
  return thinkingReplayDisabledEndpoints.has(thinkingReplayLatchKey(model));
}

/** 标记端点+模型拒绝思考回放（闩锁；后续该组合发送前预剥完整性载荷） */
export function markThinkingReplayDisabled(
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
): void {
  thinkingReplayDisabledEndpoints.add(thinkingReplayLatchKey(model));
}

/** 重置拒绝闩锁（测试用） */
export function resetThinkingReplayLatchesForTests(): void {
  thinkingReplayDisabledEndpoints.clear();
}

/** 提取错误的可读消息与响应体文本（鸭子类型，兼容 APICallError 等形态） */
function readErrorTexts(error: unknown): { statusCode?: number; texts: string[] } {
  if (!error || typeof error !== 'object') {
    return { texts: [] };
  }
  const record = error as {
    statusCode?: number;
    message?: unknown;
    responseBody?: unknown;
  };
  const texts: string[] = [];
  if (typeof record.message === 'string') {
    texts.push(record.message);
  }
  if (typeof record.responseBody === 'string') {
    texts.push(record.responseBody);
  }
  return { statusCode: record.statusCode, texts };
}

/** 判断是否为思考签名类拒绝（已知 400 状态时必须命中特征；无状态信息时仅凭高特异性特征判定） */
export function isThinkingReplayRejection(error: unknown): boolean {
  const { statusCode, texts } = readErrorTexts(error);
  if (statusCode !== undefined && statusCode !== 400) {
    return false;
  }
  return texts.some((text) =>
    THINKING_REPLAY_REJECTION_PATTERNS.some((pattern) => pattern.test(text)),
  );
}

/** 读取 reasoning part 的 providerOptions（缺失返回 undefined） */
function readReasoningOptions(part: unknown): SharedV3ProviderOptions | undefined {
  const options = (part as { providerOptions?: unknown }).providerOptions;
  if (!options || typeof options !== 'object') {
    return undefined;
  }
  return options as SharedV3ProviderOptions;
}

/**
 * 跨模型签名剔除：签发戳与当前模型不一致的 reasoning part 移除 anthropic 完整性载荷。
 * 无变更时保持原引用（零拷贝）。
 */
export function stripCrossModelReasoningSignatures(
  prompt: LanguageModelV3Prompt,
  currentModelId: string,
): { prompt: LanguageModelV3Prompt; strippedCount: number } {
  let strippedCount = 0;
  const next = prompt.map((message) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      return message;
    }
    let changed = false;
    const content = message.content.map((part) => {
      if (part.type !== 'reasoning') {
        return part;
      }
      const options = readReasoningOptions(part);
      if (!options) {
        return part;
      }
      const yuna = options.yuna as { issuingModel?: unknown } | undefined;
      const issuing = yuna?.issuingModel;
      if (typeof issuing !== 'string' || issuing === currentModelId) {
        return part;
      }
      const cleaned: SharedV3ProviderOptions = { ...options };
      delete cleaned.anthropic;
      strippedCount += 1;
      changed = true;
      return { ...part, providerOptions: cleaned };
    });
    return changed ? { ...message, content } : message;
  });
  return { prompt: next, strippedCount };
}

/**
 * 剥除全部思考完整性载荷（签名与脱敏密文一并移除）：
 * 无签名的 reasoning part 仅被 SDK 告警跳过，不参与校验，重试即绕开失配 400。
 */
export function stripAllReasoningIntegrity(prompt: LanguageModelV3Prompt): LanguageModelV3Prompt {
  let changed = false;
  const next = prompt.map((message) => {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      return message;
    }
    let messageChanged = false;
    const content = message.content.map((part) => {
      if (part.type !== 'reasoning') {
        return part;
      }
      const options = readReasoningOptions(part);
      if (!options || !('anthropic' in options)) {
        return part;
      }
      const cleaned: SharedV3ProviderOptions = { ...options };
      delete cleaned.anthropic;
      messageChanged = true;
      changed = true;
      return { ...part, providerOptions: cleaned };
    });
    return messageChanged ? { ...message, content } : message;
  });
  return changed ? next : prompt;
}

/** 取错误可读摘要（日志用） */
function describeError(error: unknown): string {
  const { statusCode, texts } = readErrorTexts(error);
  const head = texts[0] ?? String(error);
  return `status=${statusCode ?? '?'} ${head.slice(0, 300)}`;
}

/** 创建思考回放护栏中间件（跨模型预剥 + 签名类 400 去完整性透明重试一次） */
export function createThinkingReplayGuard(): LanguageModelMiddleware {
  return {
    specificationVersion: 'v3',
    // info 发送前：跨模型签名剔除 + 闩锁预剥（含观测日志，剔除即打点）
    async transformParams({ params, model }) {
      const { prompt: crossStripped, strippedCount } = stripCrossModelReasoningSignatures(
        params.prompt,
        model.modelId,
      );
      let nextPrompt = crossStripped;
      let changed = strippedCount > 0;
      // info 闩锁预剥：该端点+模型已学习到拒绝思考回放，后续轮次直接剥完整性载荷，
      // info 前缀与成功重试形态一致——prompt cache 恢复稳定命中，不再重复注定失败的 400 往返
      if (isThinkingReplayDisabled(model)) {
        const preStripped = stripAllReasoningIntegrity(nextPrompt);
        if (preStripped !== nextPrompt) {
          nextPrompt = preStripped;
          changed = true;
        }
      }
      if (!changed) {
        return params;
      }
      if (strippedCount > 0) {
        aiLogger.warn(
          `[thinkingReplayGuard] 跨模型思考完整性剔除 ${strippedCount} 块（签发与当前 ${model.modelId} 不一致）`,
        );
      }
      return { ...params, prompt: nextPrompt };
    },
    // info 流式：签名类 400 → 先钉闩锁再剥完整性重试一次（单次，不循环）
    async wrapStream({ doStream, params, model }) {
      try {
        return await doStream();
      } catch (error) {
        if (!isThinkingReplayRejection(error)) {
          throw error;
        }
        // info 先钉后重试：重试即便再失败，下轮也预剥，不再重复注定失败的往返
        markThinkingReplayDisabled(model);
        aiLogger.warn(
          `[thinkingReplayGuard] 思考签名类拒绝，钉住端点回放闩锁并剥完整性重试一次：${describeError(error)}`,
        );
        return await model.doStream({
          ...params,
          prompt: stripAllReasoningIntegrity(params.prompt),
        });
      }
    },
    // info 非流式：同流式语义
    async wrapGenerate({ doGenerate, params, model }) {
      try {
        return await doGenerate();
      } catch (error) {
        if (!isThinkingReplayRejection(error)) {
          throw error;
        }
        // info 先钉后重试：重试即便再失败，下轮也预剥，不再重复注定失败的往返
        markThinkingReplayDisabled(model);
        aiLogger.warn(
          `[thinkingReplayGuard] 思考签名类拒绝，钉住端点回放闩锁并剥完整性重试一次：${describeError(error)}`,
        );
        return await model.doGenerate({
          ...params,
          prompt: stripAllReasoningIntegrity(params.prompt),
        });
      }
    },
  };
}

/** 包装语言模型（anthropic 路径入口使用：跨模型预剥 + 签名类 400 自恢复 + 端点级回放闩锁） */
export function withThinkingReplayGuard(model: LanguageModelV3): LanguageModelV3 {
  return wrapLanguageModel({
    model,
    middleware: createThinkingReplayGuard(),
  });
}
