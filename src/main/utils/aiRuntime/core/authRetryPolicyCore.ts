/**
 * 鉴权失败重试策略核心：a/b/c 决策（刷新同账户 → 轮转兄弟凭据 → 停止）。
 *
 * 语义：
 * - 401：先原地刷新同一凭据并重试一次；刷新后仍失败且存在兄弟凭据时轮转；
 * - 403/429 与用量上限：跳过原地刷新，直接轮转兄弟凭据；
 * - 无兄弟凭据或达到尝试上限时停止，返回可解释原因。
 */

/** 鉴权失败分类 */
export type AuthFailureKind = 'unauthorized' | 'forbidden' | 'rate-limited' | 'none';

/** 重试动作 */
export type AuthRetryAction = 'retry-same' | 'rotate' | 'stop';

/** 重试计划 */
export interface AuthRetryPlan {
  /** 动作 */
  action: AuthRetryAction;
  /** 说明 */
  reason: string;
}

/** 决策入参 */
export interface AuthRetryPlanInput {
  /** HTTP 状态码（缺失按 none） */
  status?: number;
  /** 当前尝试序号（首次失败为 0） */
  attempt: number;
  /** 是否存在可轮转的兄弟凭据 */
  hasSibling: boolean;
  /** 最大尝试次数（缺省 3） */
  maxAttempts?: number;
}

/** 默认最大尝试次数 */
export const AUTH_RETRY_MAX_ATTEMPTS = 3;

/**
 * 判定状态码的鉴权失败分类
 *
 * @param status HTTP 状态码
 * @returns 分类
 */
export function classifyAuthFailure(status?: number): AuthFailureKind {
  if (status === 401) {
    return 'unauthorized';
  }
  if (status === 403) {
    return 'forbidden';
  }
  if (status === 429) {
    return 'rate-limited';
  }
  return 'none';
}

/**
 * 规划鉴权失败后的重试动作
 *
 * @param input 状态、尝试序号与兄弟凭据可用性
 * @returns 重试计划
 */
export function planAuthRetry(input: AuthRetryPlanInput): AuthRetryPlan {
  const maxAttempts = Math.max(1, input.maxAttempts ?? AUTH_RETRY_MAX_ATTEMPTS);
  if (input.attempt >= maxAttempts) {
    return { action: 'stop', reason: `达到重试上限（${maxAttempts}）` };
  }
  const kind = classifyAuthFailure(input.status);
  if (kind === 'none') {
    return { action: 'stop', reason: '非鉴权类失败，不重试' };
  }
  if (kind === 'unauthorized') {
    return { action: 'retry-same', reason: '401：先原地刷新凭据并重试一次' };
  }
  if (input.hasSibling) {
    return {
      action: 'rotate',
      reason: `${input.status}：跳过原地刷新，轮转到兄弟凭据`,
    };
  }
  return { action: 'stop', reason: `${input.status}：无兄弟凭据可轮转` };
}

/**
 * 从错误消息中提取 HTTP 状态码（MCP SDK 等把状态码包在文本里）
 *
 * @param error 错误对象或文本
 * @returns 状态码；未命中返回 undefined
 */
export function extractAuthStatusFromError(error: unknown): number | undefined {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  for (const status of [401, 403, 429] as const) {
    if (text.includes(String(status))) {
      return status;
    }
  }
  if (text.includes('Unauthorized')) {
    return 401;
  }
  if (text.includes('Forbidden')) {
    return 403;
  }
  if (text.toLowerCase().includes('rate limit')) {
    return 429;
  }
  return undefined;
}
