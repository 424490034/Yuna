/**
 * autoRetryGateCore — 轮次同模型自动重试的重放安全门（洋葱圈纯核心）。
 *
 * 口径：先判定是否可安全重放、再谈重试：
 * - 仅「本轮无任何可见产出」（无正文、无工具产出）且错误被判为瞬态可重试时，
 *   才允许同模型退避后重跑整轮；
 * - 已有可见产出绝不重放——重发整轮会重复展示/重复执行，改为保留 partial 交由
 *   用户手动「重试本轮」；
 * - 用量上限类失败不参与同模型重跑（同模型重试必然复现，应交给模型回退链/凭据轮换）；
 * - provider 统一分类为内容拒绝、鉴权失败或余额不足时同样禁止同模型重跑；
 * - 退避 500ms 起倍增、封顶 8s、75-100% 抖动（防并发请求同时重试形成尖峰）。
 */

import {
  shouldBlockSameModelRetry,
  type ProviderFailureClassification,
} from '../session/providerRefusalCore';

/** 同模型自动重试预算（含首轮；耗尽后进入既有回退链/终态收尾） */
export const IDE_TURN_AUTO_RETRY_MAX = 3;

/** 首次退避基数（毫秒） */
export const AUTO_RETRY_BASE_DELAY_MS = 500;

/** 纯退避增长封顶（毫秒；provider retry-after 提示可另行覆盖） */
export const AUTO_RETRY_BACKOFF_CEILING_MS = 8_000;

/** 重放安全门判定入参 */
export interface AutoRetryGateInput {
  /** 用户中止 / 超时中止的轮次不重跑（中止语义优先） */
  aborted: boolean;
  /** 本轮是否已产出可见内容（正文或工具调用） */
  hasVisibleOutput: boolean;
  /** 错误分类是否标记为可重试（瞬态网络/5xx/429 等） */
  retryable: boolean;
  /** 是否为用量上限类失败（同模型重跑无意义） */
  usageLimit: boolean;
  /** 已消耗的自动重试次数（0 = 首次失败） */
  attempt: number;
  /** 预算上限（缺省 IDE_TURN_AUTO_RETRY_MAX，注入便于测试） */
  maxAttempts?: number;
  /** provider 统一分类（内容拒绝/鉴权/余额会额外否决同模型重跑） */
  providerFailure?: ProviderFailureClassification;
  /** Anthropic 签名内容拒绝：同请求/同模型必然复现 */
  signedContentRejection?: boolean;
  /** 传输层重试已耗尽：禁止同模型重放，但允许回退链 */
  transportRetriesExhausted?: boolean;
  /**
   * 推理抽取拒答的三段式恢复阶段：resample / lower-effort 时允许本次同模型重放，
   * 绕过内容拒绝的同模型重跑否决；其余阶段（缺省）行为完全不变。
   */
  reasoningRefusalStage?: 'resample' | 'lower-effort';
}

/** 重放安全门结论：是否执行同模型自动重跑 */
export function shouldAutoRetryTurn(input: AutoRetryGateInput): boolean {
  if (input.aborted) {
    return false;
  }
  if (input.hasVisibleOutput) {
    return false;
  }
  // info 推理抽取拒答恢复：内容拒绝本禁止同模型重跑，但三段式恢复允许有界重采样/降档重放
  if (
    input.reasoningRefusalStage === 'resample' ||
    input.reasoningRefusalStage === 'lower-effort'
  ) {
    return input.attempt < (input.maxAttempts ?? IDE_TURN_AUTO_RETRY_MAX);
  }
  // info 签名拒绝与传输耗尽均禁止同模型重放（耗尽后交给回退链）
  if (input.signedContentRejection || input.transportRetriesExhausted) {
    return false;
  }
  // provider 分类独立否决：即便上游误标 retryable，内容拒绝等也不得重放
  if (input.providerFailure && shouldBlockSameModelRetry(input.providerFailure)) {
    return false;
  }
  if (!input.retryable || input.usageLimit) {
    return false;
  }
  return input.attempt < (input.maxAttempts ?? IDE_TURN_AUTO_RETRY_MAX);
}

/**
 * 计算第 attempt 次失败后的退避时长（毫秒）。
 *
 * @param attempt 已消耗的重试次数（0 = 首次失败）
 * @param random 随机源（注入便于测试；缺省 Math.random）
 * @returns 500ms 起倍增、封顶 8s、再乘 75-100% 抖动后的时长
 */
export function computeTurnAutoRetryDelayMs(
  attempt: number,
  random: () => number = Math.random,
): number {
  const growth = Math.min(
    AUTO_RETRY_BASE_DELAY_MS * 2 ** Math.max(0, attempt),
    AUTO_RETRY_BACKOFF_CEILING_MS,
  );
  return Math.round(growth * (0.75 + random() * 0.25));
}

/** 自动重试原因码（渲染层据此映射本地化文案；不参与重试判定） */
export type AutoRetryReason = 'rate-limit' | 'network' | 'server' | 'timeout' | 'transient';

/** 自动重试原因判定入参 */
export interface AutoRetryReasonInput {
  /** 错误码（AIRUNTIME_* / STREAM_* 等） */
  code?: string;
  /** HTTP 状态码 */
  statusCode?: number;
}

/**
 * 从错误码/状态码推导自动重试原因码（仅用于展示）。
 * @param input 错误码与状态码
 */
export function describeAutoRetryReason(input: AutoRetryReasonInput): AutoRetryReason {
  const code = input.code ?? '';
  // info 限流优先级最高：429 或显式限流码
  if (input.statusCode === 429 || code.includes('RATE_LIMIT')) {
    return 'rate-limit';
  }
  // info 空闲/请求超时归入 timeout
  if (code === 'STREAM_IDLE_TIMEOUT' || code.includes('TIMEOUT')) {
    return 'timeout';
  }
  // info 网络层瞬态错误
  if (code === 'AIRUNTIME_NETWORK_ERROR') {
    return 'network';
  }
  // info 服务端错误码或 5xx 归入 server
  if (code === 'AIRUNTIME_SERVER_ERROR' || (input.statusCode !== undefined && input.statusCode >= 500)) {
    return 'server';
  }
  return 'transient';
}
