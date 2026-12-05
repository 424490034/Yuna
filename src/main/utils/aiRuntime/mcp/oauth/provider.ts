// info MCP OAuth 客户端 Provider
// info 实现 @modelcontextprotocol/sdk 的 OAuthClientProvider 接口
// info 负责:token 读写、浏览器重定向、PKCE 验证器管理、令牌过期清理

import crypto from 'node:crypto';
import { shell } from 'electron';
import type { OAuthClientProvider } from '@modelcontextprotocol/sdk/client/auth';
import type {
  OAuthClientInformation,
  OAuthClientInformationMixed,
  OAuthTokens,
} from '@modelcontextprotocol/sdk/shared/auth.js';
import { aiLogger } from '../../../logger';
import { sanitizeDiagnosticText } from '../host/errors';
import { ElectronOAuthStorage } from './storage';
import type { OAuthAuthResourceHint } from './types';

// info Provider 选项
export interface McpOAuthClientProviderOptions {
  // info server URL 的 hash 值(用作存储 key)
  serverUrlHash: string;
  // info OAuth 回调 URL(由 CallbackServer 提供)
  callbackUrl: string;
  // info 静默模式：redirectToAuthorization 抛错替代弹浏览器（自动重连路径不允许用户交互）
  silent?: boolean;
  // info 授权请求 scope（step-up 时取 granted∪advertised∪challenged 并集）
  scopes?: string;
  // info 授权地址回调：真实流程产出授权 URL 时回传宿主（供界面展示/复制，禁止自造）
  onAuthorizationUrl?: (url: string) => void;
}

// info MCP OAuth 客户端 Provider
export class McpOAuthClientProvider implements OAuthClientProvider {
  private storage: ElectronOAuthStorage;
  public readonly callbackUrl: string;
  // info 静默模式（自动重连路径：401 时 SDK 调 redirectToAuthorization 前会先尝试 refresh，
  // info 真要弹浏览器说明需要交互授权——静默路径直接抛错交由上层判定）
  private silent: boolean;
  // info OAuth state（防 CSRF：SDK 下发到授权 URL，回调服务器据此强校验）
  private oauthState: string | null = null;
  // info 本次授权请求的 scope（并集）
  private scopes: string | undefined;
  // info 授权地址回调（真实流程产出后交由宿主展示）
  private onAuthorizationUrl: ((url: string) => void) | undefined;

  constructor(options: McpOAuthClientProviderOptions) {
    this.storage = new ElectronOAuthStorage(options.serverUrlHash);
    this.callbackUrl = options.callbackUrl;
    this.silent = options.silent === true;
    this.scopes = options.scopes?.trim() || undefined;
    this.onAuthorizationUrl = options.onAuthorizationUrl;
  }

  // info 生成/返回 OAuth state（SDK 构建授权 URL 时调用，同一轮授权复用同一值）
  async state(): Promise<string> {
    if (!this.oauthState) {
      this.oauthState = crypto.randomUUID();
    }
    return this.oauthState;
  }

  // info 读取当前 OAuth state（回调服务器校验用；SDK 尚未生成时为 null，跳过校验）
  getAuthorizationState(): string | null {
    return this.oauthState;
  }

  // info 回调 URL(SDK transport 用此作为 OAuth 重定向目标)
  get redirectUrl(): string | URL {
    return this.callbackUrl;
  }

  // info 客户端元数据(向授权服务器声明能力)
  get clientMetadata() {
    return {
      redirect_uris: [this.callbackUrl],
      token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      client_name: 'yuna-platform',
      client_uri: 'https://github.com/',
      ...(this.scopes ? { scope: this.scopes } : {}),
    };
  }

  // info 读取已注册的客户端信息
  async clientInformation(): Promise<OAuthClientInformation | undefined> {
    return this.storage.getClientInformation();
  }

  // info 保存客户端注册信息
  async saveClientInformation(info: OAuthClientInformationMixed | undefined): Promise<void> {
    await this.storage.saveClientInformation(info);
  }

  // info 读取已有 token
  async tokens(): Promise<OAuthTokens | undefined> {
    return this.storage.getTokens();
  }

  // info 保存新 token(OAuth 授权成功后调用)
  async saveTokens(tokens: OAuthTokens): Promise<void> {
    await this.storage.saveTokens(tokens);
  }

  // info 打开浏览器引导用户授权
  // info 静默模式抛错：自动重连路径禁止交互（SDK 捕获后连接失败，交由上层决定是否走完整授权流程）
  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    if (this.silent) {
      throw new Error('silent OAuth provider requires interactive authorization');
    }
    const url = authorizationUrl.toString();
    // info 授权地址含 state/code_challenge 等一次性参数，日志只保留脱敏结果
    aiLogger.info(`[OAuthProvider] 打开浏览器进行 OAuth 授权: ${sanitizeDiagnosticText(url)}`);
    // info 先回传真实授权地址：浏览器未能自动打开（无头/受限环境）时界面仍可展示并复制
    this.onAuthorizationUrl?.(url);
    try {
      await shell.openExternal(url);
    } catch (error) {
      // info 已回传地址时浏览器打开失败不中止等待：用户可复制地址手动完成授权
      if (!this.onAuthorizationUrl) {
        throw error;
      }
      aiLogger.warn(
        `[OAuthProvider] 打开系统浏览器失败，改为等待手动授权: ${sanitizeDiagnosticText(
          error instanceof Error ? error.message : String(error),
        )}`,
      );
    }
  }

  // info 保存 PKCE code verifier(重定向到授权页面前调用)
  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    await this.storage.saveCodeVerifier(codeVerifier);
  }

  // info 读取 PKCE code verifier(完成授权时调用)
  async codeVerifier(): Promise<string> {
    return this.storage.getCodeVerifier();
  }

  // info 读取授权资源线索（RFC 9728：刷新时复现 challenge 声明的元数据地址与 scope）
  async getAuthResourceHint(): Promise<OAuthAuthResourceHint | undefined> {
    return this.storage.getAuthResourceHint();
  }

  // info 保存授权资源线索（来自 WWW-Authenticate challenge）
  async saveAuthResourceHint(hint: OAuthAuthResourceHint | undefined): Promise<void> {
    await this.storage.saveAuthResourceHint(hint);
  }

  // info token 过期/授权失败时清理凭据(SDK 按 scope 调用)
  async invalidateCredentials(scope: 'all' | 'client' | 'tokens' | 'verifier'): Promise<void> {
    aiLogger.warn(`[OAuthProvider] 凭据失效,scope=${scope}`);
    switch (scope) {
      case 'all':
        await this.storage.clear();
        break;
      case 'tokens':
        await this.storage.saveTokens(undefined);
        break;
      case 'client':
        await this.storage.saveClientInformation(undefined);
        break;
      case 'verifier':
        await this.storage.saveCodeVerifier('');
        break;
    }
  }
}

