// info OMP 新增 Provider 的 UI 视图模型（纯函数）：账户列表、凭据状态、登录提示、模型目录

import {
  evaluateOmpProviderCredential,
  type OmpCredentialSkipReason,
  type OmpOAuthCredential,
} from './credentialGate';
import { buildOmpSeedCatalog } from './catalogMerge';
import {
  listOmpProviderDefinitions,
  resolveOmpProviderBaseUrl,
  type OmpEnv,
} from './registry';
import type {
  OmpProviderApi,
  OmpProviderAuthMode,
  OmpProviderDefinition,
} from './types';

// info 凭据状态视图
export interface OmpProviderCredentialView {
  // info 是否具备可用凭据
  status: 'ready' | 'skipped';
  // info 跳过原因
  reason?: OmpCredentialSkipReason;
  // info 凭据来源
  source?: 'api_key' | 'oauth';
  // info 命中的鉴权方式
  authMode?: OmpProviderAuthMode;
  // info 脱敏凭据（仅供展示）
  maskedCredential?: string;
  // info 面向用户的中文说明
  message: string;
}

// info 模型目录项视图
export interface OmpProviderModelView {
  // info 模型 id
  id: string;
  // info 展示名
  name: string;
}

// info 模型发现可用性
export type OmpProviderDiscoveryStatus = 'ready' | 'skipped' | 'unsupported';

// info Provider 账户/目录视图
export interface OmpProviderView {
  // info Provider 标识
  id: string;
  // info 展示名
  name: string;
  // info 协议族
  apiProtocol: OmpProviderApi;
  // info 支持的鉴权方式
  authModes: OmpProviderAuthMode[];
  // info 默认鉴权方式
  defaultAuthMode: OmpProviderAuthMode;
  // info 有效端点
  baseUrl?: string;
  // info 默认模型 id
  defaultModelId?: string;
  // info 登录提示
  loginHint: string;
  // info 是否支持动态模型发现
  supportsDynamicModels: boolean;
  // info 是否支持连接预热
  supportsConnectionPrewarm: boolean;
  // info 是否支持思考探测
  supportsThinkingProbe: boolean;
  // info 凭据状态
  credential: OmpProviderCredentialView;
  // info 种子模型目录
  models: OmpProviderModelView[];
  // info 模型发现可用性
  discoveryStatus: OmpProviderDiscoveryStatus;
  // info 模型发现跳过原因
  discoveryReason?: string;
}

// info 构建视图入参
export interface BuildOmpProviderViewsInput {
  // info 环境变量快照
  env?: OmpEnv;
  // info 当前时间戳
  now?: number;
  // info 按 Provider id 读取已存 OAuth 凭据（缺省无）
  oauth?: (providerId: string) => OmpOAuthCredential | undefined;
}

// info 跳过原因 → 中文说明
const REASON_MESSAGES: Readonly<Record<string, string>> = {
  missing_credentials: '缺少凭据，请先登录或配置 API Key',
  oauth_token_expired: 'OAuth 令牌已过期，请重新登录',
  oauth_token_expired_requires_refresh: 'OAuth 令牌已过期，需要刷新',
  oauth_not_configured: '未配置真实 OAuth 应用凭据，登录暂不可用',
  oauth_canceled: '已取消登录',
  oauth_timeout: '登录超时，请重试',
  browser_open_failed: '无法打开浏览器完成登录',
  oauth_login_failed: '登录流程启动失败',
  logout_failed: '退出登录失败',
  token_exchange_failed: '授权码换取令牌失败',
  credential_storage_unavailable: '安全存储不可用，已拒绝保存凭据',
  api_key_required: '该 Provider 需要配置 API Key',
  provider_specific_discovery_requires_real_account:
    '该 Provider 需要真实账号上下文，通用模型发现不可用',
  dynamic_discovery_not_supported: '该 Provider 不支持动态模型发现',
  missing_base_url: '缺少端点配置，无法发现模型',
  unknown_provider: '未知的 Provider',
};

// info 将任意原因码转为中文说明（未知原因原样透出）
export function describeOmpReason(reason: string | undefined): string {
  if (!reason) {
    return REASON_MESSAGES.missing_credentials;
  }
  return REASON_MESSAGES[reason] ?? reason;
}

// info 判定模型发现可用性
function resolveDiscovery(
  definition: OmpProviderDefinition,
  credentialStatus: 'ready' | 'skipped',
  credentialReason: string | undefined,
): { status: OmpProviderDiscoveryStatus; reason?: string } {
  if (!definition.supportsDynamicModels) {
    return { status: 'unsupported', reason: 'dynamic_discovery_not_supported' };
  }
  if (
    definition.api !== 'openai-completions' &&
    definition.api !== 'openai-responses'
  ) {
    return {
      status: 'skipped',
      reason: 'provider_specific_discovery_requires_real_account',
    };
  }
  if (credentialStatus !== 'ready') {
    return { status: 'skipped', reason: credentialReason ?? 'missing_credentials' };
  }
  return { status: 'ready' };
}

// info 构建单个 Provider 视图
function buildProviderView(
  definition: OmpProviderDefinition,
  env: OmpEnv,
  now: number,
  oauth?: (providerId: string) => OmpOAuthCredential | undefined,
): OmpProviderView {
  const storedOauth = oauth?.(definition.id);
  const credential = evaluateOmpProviderCredential({
    definition,
    ...(storedOauth ? { source: { oauth: storedOauth } } : {}),
    env,
    now,
  });
  const catalog = buildOmpSeedCatalog(definition, now);
  const baseUrl = resolveOmpProviderBaseUrl(definition, env);
  const discovery = resolveDiscovery(
    definition,
    credential.status,
    credential.reason,
  );
  return {
    id: definition.id,
    name: definition.name,
    apiProtocol: definition.api,
    authModes: [...definition.authModes],
    defaultAuthMode: definition.defaultAuthMode,
    ...(baseUrl ? { baseUrl } : {}),
    ...(definition.defaultModelId
      ? { defaultModelId: definition.defaultModelId }
      : {}),
    loginHint: definition.loginHint ?? '请先配置凭据后再使用',
    supportsDynamicModels: definition.supportsDynamicModels,
    supportsConnectionPrewarm: definition.supportsConnectionPrewarm,
    supportsThinkingProbe: definition.supportsThinkingProbe,
    credential: {
      status: credential.status,
      ...(credential.reason ? { reason: credential.reason } : {}),
      ...(credential.source ? { source: credential.source } : {}),
      ...(credential.authMode ? { authMode: credential.authMode } : {}),
      ...(credential.maskedCredential
        ? { maskedCredential: credential.maskedCredential }
        : {}),
      message:
        credential.status === 'ready'
          ? '凭据已就绪'
          : describeOmpReason(credential.reason),
    },
    models: catalog.models.map((entry) => ({
      id: entry.id,
      name: entry.name ?? entry.id,
    })),
    discoveryStatus: discovery.status,
    ...(discovery.reason ? { discoveryReason: discovery.reason } : {}),
  };
}

// info 构建全部 Provider 视图（账户列表 + 凭据状态 + 种子目录）
export function buildOmpProviderViews(
  input: BuildOmpProviderViewsInput = {},
): OmpProviderView[] {
  const env = input.env ?? process.env;
  const now = input.now ?? Date.now();
  return listOmpProviderDefinitions().map((definition) =>
    buildProviderView(definition, env, now, input.oauth),
  );
}
