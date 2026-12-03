// info 浏览器 PKCE 登录编排：生成 state/PKCE、本机回调、换 token、加密保存凭据

import type { OmpOAuthCredential } from './credentialGate';
import type { OmpOAuthCredentialStore } from './credentialStore';
import { startOmpOAuthCallbackServer } from './oauthCallbackServer';
import {
  buildOmpOAuthAuthorizeUrl,
  exchangeOmpOAuthCode,
  type OmpFetch,
  type OmpOAuthTokenResult,
} from './oauthFlow';
import { createOmpOAuthState, generateOmpPkce } from './oauthPkce';
import type { OmpOAuthBrowserConfig, OmpProviderDefinition } from './types';

// info 浏览器登录入参
export interface OmpBrowserLoginInput {
  // info Provider 定义
  definition: OmpProviderDefinition;
  // info 浏览器 OAuth 配置
  oauth: OmpOAuthBrowserConfig;
  // info 打开系统浏览器的注入函数
  openExternal: (url: string) => Promise<void>;
  // info 凭据存储
  credentialStore: OmpOAuthCredentialStore;
  // info token 交换 fetch 注入
  fetchImpl?: OmpFetch;
  // info 等待回调超时毫秒
  timeoutMs?: number;
  // info 调用方取消信号
  signal?: AbortSignal;
}

// info 浏览器登录结果
export type OmpBrowserLoginOutcome =
  | { status: 'ok'; credential: OmpOAuthCredential }
  | { status: 'canceled'; message: string }
  | { status: 'timeout'; message: string }
  | { status: 'failed'; reason: string; message: string; error?: string };

// info 将未知错误转为可读文本
function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 执行浏览器 PKCE 登录。
 * @param input 登录入参
 * @returns 登录结果（成功时凭据已加密保存）
 */
export async function runOmpBrowserOAuthLogin(
  input: OmpBrowserLoginInput,
): Promise<OmpBrowserLoginOutcome> {
  const { definition, oauth } = input;
  const state = createOmpOAuthState();
  const pkce = await generateOmpPkce();
  const server = await startOmpOAuthCallbackServer({
    expectedState: state,
    ...(oauth.callbackPath ? { callbackPath: oauth.callbackPath } : {}),
    ...(oauth.callbackPort !== undefined ? { callbackPort: oauth.callbackPort } : {}),
    ...(input.timeoutMs !== undefined ? { timeoutMs: input.timeoutMs } : {}),
    ...(input.signal ? { signal: input.signal } : {}),
  });

  try {
    const authorizeUrl = buildOmpOAuthAuthorizeUrl({
      authorizeUrl: oauth.authorizeUrl,
      redirectUri: server.redirectUri,
      state,
      codeChallenge: pkce.challenge,
      codeChallengeMethod: 'S256',
      ...(oauth.clientId ? { clientId: oauth.clientId } : {}),
      ...(oauth.scopes ? { scopes: oauth.scopes } : {}),
      ...(oauth.authorizeParams ? { extraParams: oauth.authorizeParams } : {}),
    });

    try {
      await input.openExternal(authorizeUrl);
    } catch (error) {
      return {
        status: 'failed',
        reason: 'browser_open_failed',
        message: '无法打开浏览器完成登录',
        error: describeError(error),
      };
    }

    const callback = await server.wait();
    if (callback.kind === 'canceled') {
      return { status: 'canceled', message: callback.reason };
    }
    if (callback.kind === 'timeout') {
      return { status: 'timeout', message: callback.message };
    }
    if (callback.kind !== 'ok') {
      return {
        status: 'failed',
        reason: callback.kind === 'failed' ? callback.code ?? 'oauth_failed' : 'oauth_failed',
        message: callback.kind === 'failed' ? callback.message : 'OAuth 回调被忽略',
      };
    }

    let token: OmpOAuthTokenResult;
    try {
      token = await exchangeOmpOAuthCode({
        tokenUrl: oauth.tokenUrl,
        code: callback.code,
        codeVerifier: pkce.verifier,
        redirectUri: server.redirectUri,
        ...(oauth.clientId ? { clientId: oauth.clientId } : {}),
        ...(oauth.tokenHeaders ? { headers: oauth.tokenHeaders } : {}),
        ...(oauth.includeStandardTokenParams === false
          ? { includeStandardParams: false }
          : {}),
        ...(oauth.expiresFallbackMs !== undefined
          ? { expiresFallbackMs: oauth.expiresFallbackMs }
          : {}),
        ...(input.fetchImpl ? { fetchImpl: input.fetchImpl } : {}),
        ...(input.signal ? { signal: input.signal } : {}),
      });
    } catch (error) {
      return {
        status: 'failed',
        reason: 'token_exchange_failed',
        message: '授权码换取令牌失败',
        error: describeError(error),
      };
    }

    const credential: OmpOAuthCredential = {
      accessToken: token.accessToken,
      ...(token.refreshToken ? { refreshToken: token.refreshToken } : {}),
      ...(token.expiresAt !== undefined ? { expiresAt: token.expiresAt } : {}),
    };
    const saved = input.credentialStore.save(definition.id, credential);
    if (!saved.ok) {
      return {
        status: 'failed',
        reason: 'credential_storage_unavailable',
        message: '安全存储不可用，已拒绝保存凭据',
        error: saved.error,
      };
    }
    return { status: 'ok', credential };
  } finally {
    await server.close();
  }
}
