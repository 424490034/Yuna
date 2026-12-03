// info OMP Provider 浏览器 OAuth 登录/登出动作：接入真实 PKCE、回调与安全凭据存储

import { shell } from 'electron';
import { evaluateOmpProviderCredential } from '../../../aiHelper/ai/provider/omp/credentialGate';
import type { OmpOAuthCredential } from '../../../aiHelper/ai/provider/omp/credentialGate';
import {
  ompOAuthCredentialStore,
  type OmpOAuthCredentialStore,
} from '../../../aiHelper/ai/provider/omp/credentialStore';
import { runOmpBrowserOAuthLogin } from '../../../aiHelper/ai/provider/omp/oauthBrowserLogin';
import type { OmpBrowserLoginOutcome } from '../../../aiHelper/ai/provider/omp/oauthBrowserLogin';
import { runOmpSignOut } from '../../../aiHelper/ai/provider/omp/oauthFlow';
import type { OmpFetch } from '../../../aiHelper/ai/provider/omp/oauthFlow';
import { getOmpProviderDefinition } from '../../../aiHelper/ai/provider/omp/registry';
import type { OmpEnv } from '../../../aiHelper/ai/provider/omp/registry';
import type {
  OmpProviderDefinition,
  OmpSignOutHook,
} from '../../../aiHelper/ai/provider/omp/types';
import { describeOmpReason } from '../../../aiHelper/ai/provider/omp/uiView';

// info 登录结果
export interface OmpProviderLoginResult {
  // info 是否成功
  success: boolean;
  // info 凭据已存在，无需登录
  alreadyConfigured?: boolean;
  // info 直接跳过（无可用 OAuth 配置）
  skipped?: boolean;
  // info 原因码
  reason?: string;
  // info 面向用户的中文说明
  message?: string;
  // info 错误信息
  error?: string;
}

// info 登出结果
export interface OmpProviderLogoutResult {
  // info 是否成功
  success: boolean;
  // info 本地凭据是否已移除
  removed?: boolean;
  // info 上游撤销失败信息（失败不阻止本地移除）
  signOutError?: string;
  // info 原因码
  reason?: string;
  // info 面向用户的中文说明
  message?: string;
  // info 错误信息
  error?: string;
}

// info OAuth 动作依赖注入（测试可替换浏览器/存储/fetch）
export interface OmpProviderOAuthDeps {
  // info 环境变量快照
  env?: OmpEnv;
  // info 当前时间
  now?: number;
  // info token 交换 fetch
  oauthFetch?: OmpFetch;
  // info 打开系统浏览器
  openExternal?: (url: string) => Promise<void>;
  // info 凭据存储
  credentialStore?: OmpOAuthCredentialStore;
  // info 登出上游 hook 覆盖（测试注入失败场景）
  signOutHook?: OmpSignOutHook;
  // info 登录等待回调超时毫秒
  loginTimeoutMs?: number;
  // info 取消信号
  signal?: AbortSignal;
}

// info 读取字符串字段（去空白，空值视为未设置）
function readString(value: unknown): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : undefined;
}

// info 解析 Provider 定义（未知返回 undefined）
function resolveDefinition(
  providerId: string | undefined,
): OmpProviderDefinition | undefined {
  return providerId ? getOmpProviderDefinition(providerId) : undefined;
}

// info 读取已存凭据（存储异常时视为无凭据，不阻断流程）
function loadCredential(
  store: OmpOAuthCredentialStore,
  providerId: string,
): OmpOAuthCredential | undefined {
  try {
    return store.load(providerId);
  } catch {
    return undefined;
  }
}

// info 默认打开浏览器实现
function defaultOpenExternal(url: string): Promise<void> {
  return shell.openExternal(url);
}

// info 将未知错误转为可读文本
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 处理登录动作：oauth_browser 执行真实浏览器 PKCE，其他方式明确返回 blocker。
 * @param body RPC 请求体
 * @param deps 依赖注入
 * @returns 登录结果
 */
export async function handleOmpProviderLogin(
  body: Record<string, unknown>,
  deps: OmpProviderOAuthDeps,
): Promise<OmpProviderLoginResult> {
  const definition = resolveDefinition(readString(body.providerId));
  if (!definition) {
    return {
      success: false,
      reason: 'unknown_provider',
      message: describeOmpReason('unknown_provider'),
    };
  }
  const store = deps.credentialStore ?? ompOAuthCredentialStore;
  const storedOauth = loadCredential(store, definition.id);
  const credential = evaluateOmpProviderCredential({
    definition,
    ...(storedOauth ? { source: { oauth: storedOauth } } : {}),
    env: deps.env ?? process.env,
    now: deps.now ?? Date.now(),
  });
  if (credential.status === 'ready') {
    return { success: true, alreadyConfigured: true, message: '凭据已就绪' };
  }
  const hasOAuth = definition.authModes.some((mode) => mode.startsWith('oauth'));
  if (!hasOAuth) {
    return {
      success: false,
      reason: 'api_key_required',
      message: describeOmpReason('api_key_required'),
    };
  }
  if (
    !definition.oauthBrowser ||
    !definition.authModes.includes('oauth_browser')
  ) {
    return {
      success: false,
      skipped: true,
      reason: 'oauth_not_configured',
      message: describeOmpReason('oauth_not_configured'),
    };
  }

  let outcome: OmpBrowserLoginOutcome;
  try {
    outcome = await runOmpBrowserOAuthLogin({
      definition,
      oauth: definition.oauthBrowser,
      openExternal: deps.openExternal ?? defaultOpenExternal,
      credentialStore: store,
      ...(deps.oauthFetch ? { fetchImpl: deps.oauthFetch } : {}),
      ...(deps.loginTimeoutMs !== undefined
        ? { timeoutMs: deps.loginTimeoutMs }
        : {}),
      ...(deps.signal ? { signal: deps.signal } : {}),
    });
  } catch (error) {
    return {
      success: false,
      reason: 'oauth_login_failed',
      message: '登录流程启动失败',
      error: describeError(error),
    };
  }
  if (outcome.status === 'ok') {
    return { success: true, message: '登录成功，凭据已加密保存' };
  }
  if (outcome.status === 'canceled') {
    return { success: false, reason: 'oauth_canceled', message: outcome.message };
  }
  if (outcome.status === 'timeout') {
    return { success: false, reason: 'oauth_timeout', message: outcome.message };
  }
  return {
    success: false,
    reason: outcome.reason,
    message: outcome.message,
    ...(outcome.error ? { error: outcome.error } : {}),
  };
}

/**
 * 处理登出动作：上游撤销失败仍移除本地凭据并回传 signOutError。
 * @param body RPC 请求体
 * @param deps 依赖注入
 * @returns 登出结果
 */
export async function handleOmpProviderLogout(
  body: Record<string, unknown>,
  deps: OmpProviderOAuthDeps,
): Promise<OmpProviderLogoutResult> {
  const definition = resolveDefinition(readString(body.providerId));
  if (!definition) {
    return {
      success: false,
      reason: 'unknown_provider',
      message: describeOmpReason('unknown_provider'),
    };
  }
  const store = deps.credentialStore ?? ompOAuthCredentialStore;
  const credential = loadCredential(store, definition.id);
  const hook = deps.signOutHook ?? definition.signOut;
  try {
    const result = await runOmpSignOut({
      ...(credential ? { credential } : {}),
      ...(hook ? { hook } : {}),
      options: {},
      remove: () => store.remove(definition.id),
    });
    return {
      success: true,
      removed: result.removed,
      ...(result.signOutError ? { signOutError: result.signOutError } : {}),
      message: result.removed
        ? '已退出登录并移除本地凭据'
        : '当前没有可移除的登录凭据',
    };
  } catch (error) {
    return {
      success: false,
      reason: 'logout_failed',
      message: '退出登录失败',
      error: describeError(error),
    };
  }
}
