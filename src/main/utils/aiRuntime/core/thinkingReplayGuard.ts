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
 * 2. 400 自恢复（按拒绝分型，各重试一次）：
 *    2a. 签名类：命中「签名无效/签名必填」特征时剥除全部思考完整性载荷重试一次
 *        （SDK 对无签名思考块仅告警跳过，重试请求不再触发失配校验）；
 *    2b. 前缀绑定失配：签名特征与「会话前缀已改写」特征同时命中时，同样剥完整性重试一次；
 *        分型仅用于日志与观测计数——中间件层没有块级会话记忆，两类拒绝的恢复动作一致；
 *    压缩类错误（compaction_* 字样）一律排除：其 400 文案可能夹带 signature 字样，
 *    归入回放族会误剥完整性并误钉闩锁；
 * 3. 端点级拒绝闩锁：重试决策同时按（provider, modelId）钉住「该端点拒绝思考回放」，
 *    后续轮次发送前直接预剥——前缀与成功重试形态一致，prompt cache 恢复稳定命中，
 *    不再对注定失败的签名回放重复付出 400 往返。闩锁按端点身份键控：
 *    本中间件可见身份为 provider+modelId，作为 (baseUrl, modelId) 的最近似键。
 * 拒绝告警仅在闩锁切换时报一次（warn），后续轮次静默预剥。
 * 4. 观测反馈环：预剥块数与 400 恢复次数写入进程级计数，轮次收尾按增量汇总打点，
 *    静默降级不再只存在于单条 warn 里。
 * 5. 当前轮思考占位补齐：模型能力位 requiresThinkingPresence 声明的严格兼容端点，
 *    思考模式下当前轮窗口内缺思考块的 assistant 轮发送前补占位思考块，
 *    防「缺块整体 400」（占位判定与补齐逻辑见 thinkingPresencePaddingCore）；
 *    回放闩锁激活时跳过补齐（该端点已确认拒绝思考回放，等价整体剥除）。
 */
import { wrapLanguageModel, type LanguageModelMiddleware } from 'ai';
import type { LanguageModelV3, LanguageModelV3Prompt, SharedV3ProviderOptions } from '@ai-sdk/provider';
import { aiLogger } from '../../logger';
import { resolveModelCapabilities } from './modelCapabilities';
import { isAnthropicThinkingEnabled, padThinkingPresence } from './thinkingPresencePaddingCore';
// info 策略钩子总线：占位补齐发生时发射观测事件（off-热路径，fire-and-forget）
import { emitObserve } from './strategy-events/strategyEventBus';
import { STRATEGY_OBSERVE_ERROR_CLASSIFIED } from './strategy-events/eventTypes';

// info 签名类拒绝特征（思考签名无效 / 思考签名缺失必填，400 场景的稳定文案）
const THINKING_REPLAY_REJECTION_PATTERNS: RegExp[] = [
  /invalid\s+`?signature`?\s+in\s+`?thinking`?(?:\s+block)?/i,
  /thinking\.signature\b[^"'\n]{0,32}\brequired\b/i,
];

// info 前缀绑定失配特征（会话前缀被改写后，provider 拒绝已绑定的历史思考块）
const THINKING_PREFIX_BINDING_PATTERN =
  /(?:bound to a different conversation|block_binding\.prefix_mismatch_behavior|prefix_mismatch_behavior)/i;

// info 压缩类错误特征：压缩 400 可能夹带 signature 字样，不得归入回放族
const THINKING_COMPACTION_PATTERN = /\bcompaction_[a-z_]+\b/i;

/** 思考回放拒绝分型（前缀绑定失配先于签名档判定，仅用于日志与观测） */
export type ThinkingReplayRejectionKind = 'prefix-binding' | 'signature';

/** 护栏观测计数（进程级累加，轮次收尾按增量读取） */
export interface ThinkingReplayGuardStats {
  /** 跨模型签发剔除块数 */
  crossModelStripped: number;
  /** 闩锁预剥块数 */
  latchPreStripped: number;
  /** 签名类 400 自恢复次数 */
  signatureRecovered: number;
  /** 前缀绑定失配自恢复次数 */
  prefixBindingRecovered: number;
}

// info 观测计数（进程级；仅累计，轮次侧读增量）
const guardStats: ThinkingReplayGuardStats = {
  crossModelStripped: 0,
  latchPreStripped: 0,
  signatureRecovered: 0,
  prefixBindingRecovered: 0,
};

/** 读取护栏观测计数快照（副本，防外部改写） */
export function getThinkingReplayGuardStats(): ThinkingReplayGuardStats {
  return { ...guardStats };
}

/** 计算相对快照的增量（轮次收尾打点用） */
export function diffThinkingReplayGuardStats(
  since: ThinkingReplayGuardStats,
): ThinkingReplayGuardStats {
  return {
    crossModelStripped: guardStats.crossModelStripped - since.crossModelStripped,
    latchPreStripped: guardStats.latchPreStripped - since.latchPreStripped,
    signatureRecovered: guardStats.signatureRecovered - since.signatureRecovered,
    prefixBindingRecovered: guardStats.prefixBindingRecovered - since.prefixBindingRecovered,
  };
}

/** 重置护栏观测计数（测试用） */
export function resetThinkingReplayGuardStatsForTests(): void {
  guardStats.crossModelStripped = 0;
  guardStats.latchPreStripped = 0;
  guardStats.signatureRecovered = 0;
  guardStats.prefixBindingRecovered = 0;
}

// info 端点级思考回放拒绝闩锁（端点身份键控：provider+modelId+baseUrl；进程生命周期内存态，随重启自然清空）
const thinkingReplayDisabledEndpoints = new Set<string>();

/**
 * 闩锁键（端点身份：provider+modelId+baseUrl）。
 * 并入 baseUrl 得到端点级 subkey（anthropic-messages 键段）：
 * - 同 baseUrl 换 key（兄弟账号轮换）键不变 → 闩锁保留（端点是签名代理，与账号无关）；
 * - 换 baseUrl（换端点）键变 → 旧端点的失效态不带入新端点。
 * endpointKey 缺省时退化为 provider+modelId（历史键，测试/未注入端点时兼容）。
 */
function thinkingReplayLatchKey(
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
  endpointKey?: string,
): string {
  const endpoint = endpointKey ? ` @ ${endpointKey}` : '';
  return `${model.provider} / ${model.modelId}${endpoint}`;
}

/** 该端点+模型是否已学习到拒绝思考回放 */
export function isThinkingReplayDisabled(
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
  endpointKey?: string,
): boolean {
  return thinkingReplayDisabledEndpoints.has(thinkingReplayLatchKey(model, endpointKey));
}

/** 标记端点+模型拒绝思考回放（闩锁；后续该组合发送前预剥完整性载荷） */
export function markThinkingReplayDisabled(
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
  endpointKey?: string,
): void {
  thinkingReplayDisabledEndpoints.add(thinkingReplayLatchKey(model, endpointKey));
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

/**
 * 判定思考回放拒绝并分型（已知 400 状态时必须命中特征；无状态信息时仅凭高特异性特征判定）。
 * 前缀绑定失配要求签名特征与绑定失配特征同时命中（避免把普通文案误判为回放族）；
 * 压缩类错误一律排除。
 */
export function classifyThinkingReplayRejection(
  error: unknown,
): ThinkingReplayRejectionKind | undefined {
  const { statusCode, texts } = readErrorTexts(error);
  if (statusCode !== undefined && statusCode !== 400) {
    return undefined;
  }
  let kind: ThinkingReplayRejectionKind | undefined;
  for (const text of texts) {
    if (THINKING_COMPACTION_PATTERN.test(text)) {
      continue;
    }
    const hasSignature = THINKING_REPLAY_REJECTION_PATTERNS.some((pattern) => pattern.test(text));
    if (!hasSignature) {
      continue;
    }
    if (THINKING_PREFIX_BINDING_PATTERN.test(text)) {
      return 'prefix-binding';
    }
    kind = 'signature';
  }
  return kind;
}

/** 判断是否为思考回放族拒绝（签名类或前缀绑定失配） */
export function isThinkingReplayRejection(error: unknown): boolean {
  return classifyThinkingReplayRejection(error) !== undefined;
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

/** 统计 prompt 中携带 anthropic 完整性载荷的 reasoning part 数（观测计数用） */
export function countReasoningIntegrityParts(prompt: LanguageModelV3Prompt): number {
  let count = 0;
  for (const message of prompt) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) {
      continue;
    }
    for (const part of message.content) {
      if (part.type !== 'reasoning') {
        continue;
      }
      const options = readReasoningOptions(part);
      if (options && 'anthropic' in options) {
        count += 1;
      }
    }
  }
  return count;
}

/** 取错误可读摘要（日志用） */
function describeError(error: unknown): string {
  const { statusCode, texts } = readErrorTexts(error);
  const head = texts[0] ?? String(error);
  return `status=${statusCode ?? '?'} ${head.slice(0, 300)}`;
}

/** 记录一次 400 自恢复：钉闩锁 + 分型计数 + 单条告警（两类拒绝恢复动作一致，仅文案分型） */
function recoverFromThinkingReplayRejection(
  kind: ThinkingReplayRejectionKind,
  error: unknown,
  model: Pick<LanguageModelV3, 'provider' | 'modelId'>,
  endpointKey?: string,
): void {
  // info 先钉后重试：重试即便再失败，下轮也预剥，不再重复注定失败的往返
  markThinkingReplayDisabled(model, endpointKey);
  if (kind === 'prefix-binding') {
    guardStats.prefixBindingRecovered += 1;
    aiLogger.warn(
      `[thinkingReplayGuard] 思考前缀绑定失配（会话前缀改写），钉住端点回放闩锁并剥完整性重试一次：${describeError(error)}`,
    );
    return;
  }
  guardStats.signatureRecovered += 1;
  aiLogger.warn(
    `[thinkingReplayGuard] 思考签名类拒绝，钉住端点回放闩锁并剥完整性重试一次：${describeError(error)}`,
  );
}

/**
 * 创建思考回放护栏中间件（跨模型预剥 + 签名类 400 去完整性透明重试一次）
 * @param endpointKey 端点身份（baseUrl）；并入闩锁键得到端点级 subkey，换端点自然分新
 */
export function createThinkingReplayGuard(endpointKey?: string): LanguageModelMiddleware {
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
      const latchActive = isThinkingReplayDisabled(model, endpointKey);
      if (latchActive) {
        const preStripCount = countReasoningIntegrityParts(nextPrompt);
        const preStripped = stripAllReasoningIntegrity(nextPrompt);
        if (preStripped !== nextPrompt) {
          nextPrompt = preStripped;
          changed = true;
          guardStats.latchPreStripped += preStripCount;
        }
      }
      // info 第 5 级补占位：能力位声明的严格兼容端点 + Anthropic wire + 思考开启时，
      // info 当前轮窗口内缺思考块的 assistant 轮补占位；闩锁激活时跳过（等价整体剥除）
      // info Anthropic wire 按前缀匹配：SDK 实际 provider 值为 'anthropic.messages'，精确等值恒假致生产不触发；
      // info openai 协议条目 provider 取 vendorId，现有配置形态中 anthropic vendor 固定绑定 anthropic-messages，无误命中
      if (
        !latchActive &&
        typeof model.provider === 'string' &&
        model.provider.startsWith('anthropic') &&
        isAnthropicThinkingEnabled(params.providerOptions) &&
        resolveModelCapabilities(model.modelId, model.provider).requiresThinkingPresence === true
      ) {
        const padded = padThinkingPresence(nextPrompt);
        if (padded.prompt !== nextPrompt) {
          nextPrompt = padded.prompt;
          changed = true;
          // info 观测：当前轮思考占位补齐发生（补齐轮数随原因透出，供事件计数）
          emitObserve(
            STRATEGY_OBSERVE_ERROR_CLASSIFIED,
            {
              phase: 'thinking-presence-padding',
              action: 'pad',
              retryable: false,
              truncated: false,
              transport: model.provider,
              cont: false,
              reason: `补齐 ${padded.paddedCount} 轮占位思考块`,
            },
            {},
          );
        }
      }
      if (!changed) {
        return params;
      }
      if (strippedCount > 0) {
        guardStats.crossModelStripped += strippedCount;
        aiLogger.warn(
          `[thinkingReplayGuard] 跨模型思考完整性剔除 ${strippedCount} 块（签发与当前 ${model.modelId} 不一致）`,
        );
      }
      return { ...params, prompt: nextPrompt };
    },
    // info 流式：回放族 400 → 先钉闩锁再剥完整性重试一次（单次，不循环）
    async wrapStream({ doStream, params, model }) {
      try {
        return await doStream();
      } catch (error) {
        const kind = classifyThinkingReplayRejection(error);
        if (!kind) {
          throw error;
        }
        recoverFromThinkingReplayRejection(kind, error, model, endpointKey);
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
        const kind = classifyThinkingReplayRejection(error);
        if (!kind) {
          throw error;
        }
        recoverFromThinkingReplayRejection(kind, error, model, endpointKey);
        return await model.doGenerate({
          ...params,
          prompt: stripAllReasoningIntegrity(params.prompt),
        });
      }
    },
  };
}

/**
 * 包装语言模型（anthropic 路径入口使用：跨模型预剥 + 签名类 400 自恢复 + 端点级回放闩锁）
 * @param endpointKey 端点身份（baseUrl）；并入闩锁键，换端点自然分新（端点级 subkey）
 */
export function withThinkingReplayGuard(
  model: LanguageModelV3,
  endpointKey?: string,
): LanguageModelV3 {
  return wrapLanguageModel({
    model,
    middleware: createThinkingReplayGuard(endpointKey),
  });
}
