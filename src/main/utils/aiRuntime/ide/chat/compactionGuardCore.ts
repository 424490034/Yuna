/**
 * compactionGuardCore — 压缩守卫与恢复预算纯核心。
 *
 * 提供四类判定，均由上层在压缩/恢复决策点调用：
 * 1. 载荷拒绝（HTTP 413 等）与 token 溢出的区分：已知窗口存在 ≥10% 本地余量、
 *    且 provider 输入用量未超窗口时判为载荷拒绝，阻断自动续跑而非继续压缩。
 * 2. 不完整输出恢复的连续次数预算：连续无产出恢复上限 3 次，出现可执行产出或新用户输入即清零。
 * 3. 无用工具结果的置空预算：仅在候选之后的后缀足够小、且落在 prompt 缓存回看窗口内时才置空。
 * 4. 小窗压缩冷却护栏：小窗模型压缩刚完成后的冷却期内不再触发，避免低阈值连环压缩。
 *
 * 「重写后须真省空间（残余 ≤ 阈值 80%）否则阻断续跑」由 chatContextCore 的压缩进度守卫承担，
 * 本模块补齐载荷拒绝区分、不完整输出次数预算、无用结果置空预算与小窗压缩冷却护栏。
 */

import { isUsageBackedOverflow } from './systemPromptGovernanceCore';
import { isMediaLimitPayloadRejection } from './mediaLimitDeadEndCore';
import { isContextOverflowByCode } from '../../core/llmErrorTaxonomyCore';
import { isContextOverflowError, isContextOverflowErrorText } from '../../runtimes/dsh/dshSessionMaintenance';

/** 判定结论：overflow=确证 token 溢出；payload-rejection=载荷拒绝；indeterminate=证据不足 */
export type PayloadRejectionVerdict = 'overflow' | 'payload-rejection' | 'indeterminate';

/** 载荷拒绝分类入参 */
export interface PayloadRejectionInput {
  /** provider 返回的 HTTP 状态码（未知则省略） */
  status?: number;
  /** 错误文本（媒体/字节类证据判定用） */
  errorText?: string;
  /** 模型上下文窗口（未知/非正数视为未知） */
  windowTokens?: number | null;
  /** provider 回报的输入侧用量（input/cacheRead/cacheWrite） */
  usage?: { input: number; cacheRead?: number; cacheWrite?: number } | null;
  /** 本地对待发请求的 token 估算（已知窗口时用于余量判定） */
  localEstimateTokens?: number;
  /** 原始错误对象（沿 cause 链识别显式溢出证据/结构化错误码） */
  error?: unknown;
  /** 结构化错误码（无 error 对象时由调用方提取，如 context_length_exceeded） */
  errorCode?: string;
}

/** 载荷拒绝分类结论 */
export interface PayloadRejectionDecision {
  /** 判定结论 */
  verdict: PayloadRejectionVerdict;
  /** 是否允许通过压缩/换模型缩小上下文 */
  allowShrink: boolean;
  /** 是否阻断自动续跑（避免重发未变的历史） */
  blockAutoContinue: boolean;
  /** 结论说明（中文，供告警文案） */
  reason: string;
}

/** 判定 token 溢出的本地余量阈值：已知窗口下余量高于该比例即判为载荷拒绝 */
export const PAYLOAD_REJECTION_HEADROOM_RATIO = 0.1;

/** 载荷拒绝错误文本特征（请求体过大等） */
const PAYLOAD_REJECTION_TEXT_RE = /payload too large|request entity too large|content too large|request body too large|entity too large/i;

/** 判定错误文本是否带载荷拒绝信号（413 / 请求体过大等） */
export function isPayloadRejectionSignal(status: number | undefined, errorText: string): boolean {
  if (status === 413) {
    return true;
  }
  return PAYLOAD_REJECTION_TEXT_RE.test(errorText);
}

/** 汇总 provider 输入侧用量总量 */
function totalUsage(usage: { input: number; cacheRead?: number; cacheWrite?: number }): number {
  return (usage.input ?? 0) + (usage.cacheRead ?? 0) + (usage.cacheWrite ?? 0);
}

/**
 * 载荷拒绝分类（纯函数）：区分 token 溢出与字节/媒体型载荷拒绝。
 * 判别优先级：显式溢出证据（错误对象/cause 链/错误码/溢出文案）> provider 用量确证溢出
 * > 媒体上限载荷证据 > 载荷拒绝信号（413/请求体过大）> 已知窗口余量判定 > 窗口未知兜底。
 */
export function classifyPayloadRejection(input: PayloadRejectionInput): PayloadRejectionDecision {
  const window = input.windowTokens && input.windowTokens > 0 ? input.windowTokens : 0;
  const errorText = input.errorText ?? '';
  const status = input.status;
  // info 显式溢出证据优先于本地余量推断：prompt is too long / 结构化溢出码等即使估算有误也归溢出，
  // info 允许压缩并自动恢复续跑（此前被已知窗口余量误判为载荷拒绝而阻断）
  const overflowEvidence =
    (input.error !== undefined && isContextOverflowError(input.error)) ||
    isContextOverflowByCode({ status, code: input.errorCode }) ||
    (status !== 429 && status !== 402 && isContextOverflowErrorText(errorText));
  if (overflowEvidence) {
    return {
      verdict: 'overflow',
      allowShrink: true,
      blockAutoContinue: false,
      reason: '错误携带显式上下文溢出证据，确证为 token 溢出',
    };
  }
  const usage = input.usage ?? null;
  // info provider 用量确证溢出：始终允许缩小上下文
  if (usage && isUsageBackedOverflow(usage, window)) {
    return {
      verdict: 'overflow',
      allowShrink: true,
      blockAutoContinue: false,
      reason: 'provider 用量已超出模型窗口，确证为 token 溢出',
    };
  }
  // info 媒体数量/尺寸上限证据：压缩无法提高该上限，判为载荷拒绝
  if (isMediaLimitPayloadRejection(errorText)) {
    return {
      verdict: 'payload-rejection',
      allowShrink: false,
      blockAutoContinue: true,
      reason: '媒体数量/尺寸上限拒绝，压缩无法提高该上限',
    };
  }
  const knownWindow = window > 0;
  const used = usage ? totalUsage(usage) : 0;
  const estimate = typeof input.localEstimateTokens === 'number' ? input.localEstimateTokens : undefined;
  // info 已知窗口 + ≥10% 本地余量 + 用量未超窗口：判为载荷拒绝
  const hasHeadroom =
    knownWindow && estimate !== undefined && estimate <= window * (1 - PAYLOAD_REJECTION_HEADROOM_RATIO);
  const usageWithinWindow = knownWindow && (!usage || used <= window);
  if (isPayloadRejectionSignal(status, errorText)) {
    // info 窗口未知或本地估算已接近窗口：413/请求体过大可能是被包装的溢出，允许压缩尝试
    if (!knownWindow || (estimate !== undefined && !hasHeadroom)) {
      return {
        verdict: 'indeterminate',
        allowShrink: true,
        blockAutoContinue: false,
        reason: '载荷拒绝信号但窗口未知或本地估算已接近窗口，允许尝试压缩恢复',
      };
    }
    return {
      verdict: 'payload-rejection',
      allowShrink: false,
      blockAutoContinue: true,
      reason: '请求被载荷预算拒绝（413/请求体过大），压缩上下文无法提高该上限',
    };
  }
  if (hasHeadroom && usageWithinWindow) {
    return {
      verdict: 'payload-rejection',
      allowShrink: false,
      blockAutoContinue: true,
      reason: '非溢出错误且窗口内仍有 ≥10% 余量，压缩无法改变该请求失败原因',
    };
  }
  // info 窗口未知：可尝试一次可运行方法；是否有进展由压缩进度守卫兜底
  return {
    verdict: 'indeterminate',
    allowShrink: true,
    blockAutoContinue: false,
    reason: '窗口未知，允许尝试一次恢复方法；无进展时由进度守卫阻断',
  };
}

/** 连续不完整输出恢复上限 */
export const INCOMPLETE_RECOVERY_MAX = 3;

/** 不完整输出恢复计数器（按 prompt 代际维护，可原地更新） */
export interface IncompleteRecoveryState {
  /** 当前连续无产出的恢复次数 */
  consecutive: number;
}

/** 创建不完整输出恢复计数器 */
export function createIncompleteRecoveryState(): IncompleteRecoveryState {
  return { consecutive: 0 };
}

/** 是否仍允许一次不完整输出恢复（连续次数未达上限） */
export function allowIncompleteRecovery(state: IncompleteRecoveryState): boolean {
  return state.consecutive < INCOMPLETE_RECOVERY_MAX;
}

/** 记录一次恢复：出现可执行产出（文本或工具调用）即清零，否则累加（原地更新并返回） */
export function recordIncompleteRecovery(
  state: IncompleteRecoveryState,
  hadActionableOutput: boolean,
): IncompleteRecoveryState {
  state.consecutive = hadActionableOutput ? 0 : state.consecutive + 1;
  return state;
}

/** 新用户输入到达时清零恢复计数（原地更新并返回） */
export function resetIncompleteRecovery(state: IncompleteRecoveryState): IncompleteRecoveryState {
  state.consecutive = 0;
  return state;
}

/** 后缀 token 规模上限：超过即视为候选之后仍有大量内容，不值得为置空重建缓存 */
export const USELESS_SUFFIX_MAX_TOKENS = 8000;

/** prompt 缓存回看余量：为下一次请求输入与未计入的投影保留的位置数 */
export const PROMPT_CACHE_LOOKBACK_MARGIN = 6;

/** 无用结果置空判定入参 */
export interface UselessElisionInput {
  /** 候选结果之后后缀在 provider 位置计数口径下的位置数 */
  suffixPositions: number;
  /** 命中模型的 prompt 缓存回看位置数（未知则省略） */
  lookback?: number;
  /** 会话是否已闲置超过 provider 缓存生命周期 */
  idledPastCacheLifetime: boolean;
  /** 后缀 token 估算（超热前缀阈值即不置空） */
  suffixTokens?: number;
  /** 结果本身小于占位文本（无收益） */
  smallerThanNotice?: boolean;
  /** 受保护结果（技能/计划引用等），永不置空 */
  protectedResult?: boolean;
  /**
   * 热前缀后缀 token 阈值（轮内裁剪守卫口径）：
   * undefined = 取 USELESS_SUFFIX_MAX_TOKENS 缺省；null = 无 token 守卫。
   */
  warmSuffixTokens?: number | null;
  /** 已允许改写热前缀（硬超窗等由上层判定）：跳过 lookback/热前缀守卫直接置空 */
  allowWarmRewrite?: boolean;
  /** 回看位置余量（缺省 PROMPT_CACHE_LOOKBACK_MARGIN；轮内裁剪传 1 与既有判定同口径） */
  lookbackMargin?: number;
}

/**
 * 无用结果置空判定（纯函数）：
 * 受保护结果或小于占位文本的结果永不置空；已闲置超过缓存生命周期或已允许改写热前缀时可直接置空；
 * 否则受热前缀 token 阈值与回看窗口位置约束（余量缺省 6 个位置，可按管线口径覆盖）。
 */
export function shouldElideUselessResult(input: UselessElisionInput): boolean {
  if (input.protectedResult || input.smallerThanNotice) {
    return false;
  }
  if (input.idledPastCacheLifetime) {
    return true;
  }
  // info 硬超窗/缓存冷视角：改写热前缀的代价可接受，跳过全部缓存守卫
  if (input.allowWarmRewrite === true) {
    return true;
  }
  // info 缺省口径：未显式传入阈值时取 USELESS_SUFFIX_MAX_TOKENS（null 在下方短路跳过守卫）
  const warmTokens = input.warmSuffixTokens ?? USELESS_SUFFIX_MAX_TOKENS;
  // info 无任何守卫参数：不做位置/规模约束
  if (input.lookback === undefined && input.warmSuffixTokens === undefined) {
    return true;
  }
  // info 热前缀 token 守卫：后缀规模超阈值即属已发缓存前缀，不置空（null 显式关闭该守卫）
  if (
    input.warmSuffixTokens !== null &&
    typeof input.suffixTokens === 'number' &&
    input.suffixTokens > warmTokens
  ) {
    return false;
  }
  // info 无已知回看窗口：不做位置约束
  if (input.lookback === undefined) {
    return true;
  }
  const margin = input.lookbackMargin ?? PROMPT_CACHE_LOOKBACK_MARGIN;
  return input.suffixPositions <= input.lookback - margin;
}

/** 小窗压缩护栏窗口上限（token）：不高于该窗口的模型启用冷却护栏（与窗口档位表小窗界一致） */
export const SMALL_COMPACT_WINDOW_MAX_TOKENS = 128_000;

/** 小窗压缩冷却时长（毫秒）：压缩完成后该时长内抑制再次触发 */
export const SMALL_WINDOW_COMPACTION_COOLDOWN_MS = 60_000;

/** 小窗压缩冷却护栏入参 */
export interface SmallWindowCooldownInput {
  /** 模型上下文窗口（token；非正数视为未知，不启用护栏） */
  windowTokens: number;
  /** 最近一次压缩完成时刻（毫秒；非正数视为无记录，不启用护栏） */
  lastCompactAt: number;
  /** 当前时刻（毫秒） */
  now: number;
  /** 冷却时长（毫秒；缺省 SMALL_WINDOW_COMPACTION_COOLDOWN_MS） */
  cooldownMs?: number;
}

/**
 * 小窗重复压缩护栏（纯函数）：小窗模型阈值低，压缩刚完成后残余用量极易在
 * 下一评估再次越线形成连环压缩；冷却期内判为抑制，冷却期过后恢复触发。
 * 窗口未知/超出小窗界/无压缩记录时不干预。
 */
export function shouldSuppressSmallWindowCompaction(input: SmallWindowCooldownInput): boolean {
  if (!(input.windowTokens > 0) || input.windowTokens > SMALL_COMPACT_WINDOW_MAX_TOKENS) {
    return false;
  }
  if (!(input.lastCompactAt > 0)) {
    return false;
  }
  const cooldownMs = input.cooldownMs ?? SMALL_WINDOW_COMPACTION_COOLDOWN_MS;
  return input.now - input.lastCompactAt < cooldownMs;
}
