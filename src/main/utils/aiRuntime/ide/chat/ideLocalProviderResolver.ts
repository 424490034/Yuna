/**
 * ideLocalProviderResolver — IDE 本地 Provider 模型解析纯核心（叶模块）
 *
 * 从 IDE Yuna 设置快照中解析本地 Provider（含 codex/claude/antigravity OAuth）
 * 的运行时配置。语义与 ideChatService.resolveIdeModelRuntimeConfig 的
 * 本地分支保持一致（不涉及平台账户解析与身份预设请求头构造——身份由
 * 消费方统一应用）。
 *
 * 叶模块约束：仅依赖 node 内建与类型导入，不引入任何业务服务模块。
 */

import { randomUUID } from 'node:crypto';
import type { AIAssistantRuntimeConfig } from '../../core/types';
import { resolveProviderApiKey } from '../../core/localBackendUrlCore';
import type { ProviderIdentitySettings } from './providerIdentityRuntime';

/** IDE 设置快照中模型条目形状（与渲染层 UserModelEntry 一致；编译期引用） */
export type IdeLocalModelEntry = {
  id: string;
  providerId: string;
  displayName?: string;
  requestName?: string;
  maxOutputTokens?: number;
  contextWindowTokens?: number;
};

/** IDE 设置快照中 LLM Provider 形状（与渲染层 UserLlmProvider 一致；编译期引用） */
export type IdeLocalProvider = {
  id: string;
  displayName?: string;
  paradigm?: string;
  apiKey?: string;
  baseURL?: string;
  /** codex OAuth 凭证（providerOauthRpc 登录后写入；请求期路由 Codex 后端用） */
  codexAuth?: unknown;
  /** claude/antigravity OAuth 凭证（providerOauthRpc 登录后写入；请求期形态适配用） */
  oauthAuth?: unknown;
  /** 每提供商身份预设覆盖（渲染层模型提供商卡片写入；inherit/缺省跟随全局） */
  providerIdentity?: unknown;
};

/** IDE 设置快照中模型配置段形状（编译期引用） */
export type IdeLocalModelSettingsSnapshot = {
  defaultModel?: string;
  models?: {
    providers?: IdeLocalProvider[];
    entries?: IdeLocalModelEntry[];
    /** 平台（openclaw）只读提供商的身份预设覆盖（渲染层设置页写入；key=ocp-<账户id>） */
    providerIdentityOverrides?: Record<string, unknown>;
  };
};

/**
 * 从快照定位模型条目与所属 Provider：
 * 条目按显式 modelId → 默认模型 → 首个条目的顺序解析；
 * Provider 按条目 providerId 匹配，未命中返回 null（与 ideChatService 同选择逻辑）。
 */
export function findIdeModelEntryAndProvider(
  snapshot: IdeLocalModelSettingsSnapshot | undefined,
  modelId?: string,
): { entry: IdeLocalModelEntry; provider: IdeLocalProvider | null } | null {
  const entries = snapshot?.models?.entries ?? [];
  const providers = snapshot?.models?.providers ?? [];
  const entry =
    entries.find((e) => e.id === modelId?.trim()) ??
    entries.find((e) => e.id === snapshot?.defaultModel?.trim()) ??
    entries[0];
  if (!entry) {
    return null;
  }
  const provider = providers.find((p) => p.id === entry.providerId) ?? null;
  return { entry, provider };
}

/**
 * 构造本地 Provider 的运行时配置（语义与 ideChatService 本地分支一致）：
 * apiKey / requestName 缺失返回 null；范式 → apiProtocol 映射；
 * codex/claude/antigravity OAuth 凭证构造与 codex 后端协议/地址覆盖；
 * codex 客户端标识请求头构造。不应用身份预设头（由消费方统一处理）。
 */
export function buildIdeLocalProviderRuntimeConfig(
  entry: IdeLocalModelEntry,
  provider: IdeLocalProvider | null,
): {
  config: AIAssistantRuntimeConfig;
  providerId: string;
  providerIdentity?: ProviderIdentitySettings;
} | null {
  if (!provider) {
    return null;
  }
  const apiKey = resolveProviderApiKey(provider.apiKey, provider.baseURL);
  if (!apiKey) {
    return null;
  }
  const requestName = (entry.requestName ?? '').trim();
  if (!requestName) {
    return null;
  }

  // info 渲染层范式 → aiRuntime API 协议映射
  const apiProtocol =
    provider.paradigm === 'anthropic'
      ? ('anthropic-messages' as const)
      : provider.paradigm === 'gemini'
        ? ('google-gemini' as const)
        : ('openai-completions' as const);

  // info OAuth provider 请求形态路由（请求期适配语义）：
  // info codex → openai-responses 协议 + ChatGPT codex 后端（Bearer + Codex 客户端标识头）；
  // info claude/antigravity → 保留原协议，oauthAuth 透传 modelFactory 做请求形态适配
  const oauthRecord =
    provider.codexAuth && typeof provider.codexAuth === 'object'
      ? ({
          provider: 'codex',
          ...(provider.codexAuth as Record<string, unknown>),
        } as Record<string, unknown>)
      : provider.oauthAuth && typeof provider.oauthAuth === 'object'
        ? (provider.oauthAuth as Record<string, unknown>)
        : null;
  const oauthKind = String(oauthRecord?.provider ?? '');
  const oauthAccessToken = String(oauthRecord?.accessToken ?? '').trim();
  const oauthConfig: AIAssistantRuntimeConfig['oauthAuth'] | undefined =
    oauthRecord && oauthAccessToken
      ? {
          provider: oauthKind as 'claude' | 'codex' | 'antigravity',
          accessToken: oauthAccessToken,
          ...(typeof oauthRecord.accountId === 'string' && oauthRecord.accountId
            ? { accountId: oauthRecord.accountId }
            : {}),
          ...(typeof oauthRecord.projectId === 'string' && oauthRecord.projectId
            ? { projectId: oauthRecord.projectId }
            : {}),
        }
      : undefined;
  const isCodexOauth = oauthConfig?.provider === 'codex';
  // info claude/antigravity OAuth 官方端点缺省（vendorId=custom 的回退链不适合 OAuth 端点）
  const oauthBaseUrl =
    oauthConfig?.provider === 'claude'
      ? 'https://api.anthropic.com/v1'
      : oauthConfig?.provider === 'antigravity'
        ? 'https://cloudcode-pa.googleapis.com'
        : undefined;
  const oauthHeaders: Record<string, string> | undefined = isCodexOauth
    ? {
        Originator: 'codex-tui',
        'User-Agent':
          'codex-tui/0.118.0 (Mac OS 26.3.1; arm64) iTerm.app/3.6.9 (codex-tui; 0.118.0)',
        Session_id: randomUUID(),
        ...(typeof oauthRecord?.accountId === 'string' && oauthRecord.accountId
          ? { 'Chatgpt-Account-Id': oauthRecord.accountId }
          : {}),
      }
    : undefined;

  // info 每提供商身份预设覆盖（渲染层卡片写入；非法形状回退 undefined 由消费方查覆盖层）
  const rawIdentity = provider.providerIdentity;
  const providerIdentity =
    rawIdentity && typeof rawIdentity === 'object' && !Array.isArray(rawIdentity)
      ? (rawIdentity as ProviderIdentitySettings)
      : undefined;

  return {
    config: {
      providerKey: provider.id,
      accountId: entry.id,
      modelId: requestName,
      modelRef: `${provider.id}/${requestName}`,
      baseUrl: isCodexOauth
        ? 'https://chatgpt.com/backend-api/codex'
        : (provider.baseURL ?? '').trim() || oauthBaseUrl || '',
      apiKey,
      apiProtocol: isCodexOauth ? ('openai-responses' as const) : apiProtocol,
      vendorId: 'custom',
      ...(oauthConfig ? { oauthAuth: oauthConfig } : {}),
      ...(oauthHeaders ? { headers: oauthHeaders } : {}),
    },
    providerId: provider.id,
    ...(providerIdentity ? { providerIdentity } : {}),
  };
}
