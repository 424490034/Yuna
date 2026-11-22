/**
 * MCP 会话层 OAuth 刷新与重新附加编排。
 *
 * 口径：
 * - 只在收到 401/403 时决策一次刷新与重新附加，避免鉴权死循环；
 * - 刷新成功后断开旧身份并以新 token 重新附加；
 * - 暂时失败保留 token，以原身份重试一次；凭据失效清理 token 后不重放；
 * - 原因文本已脱敏，调用方可直接写日志。
 */

import type { McpRemoteSpec } from './host/contract';
import {
  classifyMcpOAuthRefreshFailure,
  didMcpAuthIdentityRotate,
  shouldClearMcpOAuthTokens,
  type McpOAuthRefreshFailure,
} from './mcpOAuthFailureCore';

// info 会话刷新结果动作
export type McpOAuthSessionRefreshAction =
  | 'refresh-reattach'
  | 'reattach-existing'
  | 'clear-fail'
  | 'skip'
  | 'cancelled';

// info 会话刷新结果
export interface McpOAuthSessionRefreshResult {
  // info 是否已用可用连接重新附加
  ok: boolean;
  // info 执行动作
  action: McpOAuthSessionRefreshAction;
  // info 已脱敏说明
  reason: string;
  // info token 是否刷新成功
  refreshed: boolean;
  // info 刷新失败分类（存在时）
  failure?: McpOAuthRefreshFailure;
  // info 是否观察到身份轮换
  identityRotated?: boolean;
}

// info 会话刷新依赖（由运行时注入真实刷新、清理与重连）
export interface McpOAuthSessionRefreshDeps {
  // info 触发刷新的服务端状态
  status?: number;
  // info 是否存有 refresh_token
  hasRefreshToken: boolean;
  // info 调用方取消信号
  signal?: AbortSignal;
  // info 执行刷新
  refresh: (signal: AbortSignal) => Promise<void>;
  // info 清理 token
  clearTokens: () => Promise<void>;
  // info 断开旧身份连接
  detach: () => Promise<void>;
  // info 以当前存储凭据重新附加
  attach: () => Promise<boolean>;
  // info 刷新前 spec（用于身份轮换判定）
  identityBefore?: McpRemoteSpec;
  // info 刷新后 spec 读取
  identityAfter?: () => McpRemoteSpec | undefined;
}

// info 安全清理：失败不阻断后续断开
async function clearTokensQuietly(clearTokens: () => Promise<void>): Promise<void> {
  try {
    await clearTokens();
  } catch {
    // info 清理失败不覆盖原始鉴权失败
  }
}

// info 安全断开：失败不阻断结果上报
async function detachQuietly(detach: () => Promise<void>): Promise<void> {
  try {
    await detach();
  } catch {
    // info 断开失败由后续连接状态体现
  }
}

/**
 * 执行一次会话层 OAuth 刷新与重新附加。
 *
 * @param deps 刷新、清理与重连依赖
 * @returns 执行结果与脱敏原因
 */
export async function runMcpOAuthSessionRefresh(
  deps: McpOAuthSessionRefreshDeps,
): Promise<McpOAuthSessionRefreshResult> {
  if (deps.signal?.aborted) {
    return { ok: false, action: 'cancelled', reason: 'OAuth 刷新已取消', refreshed: false };
  }
  if (!deps.hasRefreshToken) {
    const failure: McpOAuthRefreshFailure = {
      kind: 'interaction-required',
      retryable: false,
      reason: '未存储 refresh_token，跳过静默刷新',
      ...(deps.status === undefined ? {} : { status: deps.status }),
    };
    if (shouldClearMcpOAuthTokens(failure, deps.status)) {
      await clearTokensQuietly(deps.clearTokens);
      await detachQuietly(deps.detach);
      return { ok: false, action: 'clear-fail', reason: failure.reason, refreshed: false, failure };
    }
    return { ok: false, action: 'skip', reason: failure.reason, refreshed: false, failure };
  }

  let failure: McpOAuthRefreshFailure | undefined;
  try {
    await deps.refresh(deps.signal ?? new AbortController().signal);
  } catch (error) {
    failure = classifyMcpOAuthRefreshFailure(error);
    if (failure.kind === 'cancelled') {
      return { ok: false, action: 'cancelled', reason: failure.reason, refreshed: false, failure };
    }
    if (shouldClearMcpOAuthTokens(failure, deps.status)) {
      await clearTokensQuietly(deps.clearTokens);
      await detachQuietly(deps.detach);
      return { ok: false, action: 'clear-fail', reason: failure.reason, refreshed: false, failure };
    }
  }

  await detachQuietly(deps.detach);
  const attached = await deps.attach();
  const identityAfter = deps.identityAfter?.();
  const identityRotated =
    deps.identityBefore !== undefined && identityAfter !== undefined
      ? didMcpAuthIdentityRotate(deps.identityBefore, identityAfter)
      : undefined;
  const action: McpOAuthSessionRefreshAction = failure ? 'reattach-existing' : 'refresh-reattach';
  return {
    ok: attached,
    action,
    reason: failure?.reason ?? (attached ? 'OAuth 刷新后已重新附加' : 'OAuth 刷新成功但重新附加失败'),
    refreshed: failure === undefined,
    ...(failure === undefined ? {} : { failure }),
    ...(identityRotated === undefined ? {} : { identityRotated }),
  };
}
