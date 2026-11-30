import type { AIAssistantRuntimeConfig } from '../core/types';
import type {
  AiRuntimeProviderCompatContext,
  ProviderCompatFamily,
  ProviderCompatHooks,
  ProviderPrepareExtraParamsContext,
} from './providerCompatTypes';
import { buildProviderStreamCompatFamilyHooks } from './providerStreamCompat';

// info 将字符串安全归一化为小写，避免 provider 判定受大小写影响
function normalizeLowercase(value: string | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

// info 判断当前请求是否携带工具列表
function hasTools(body: Record<string, unknown>): boolean {
  return Array.isArray(body.tools) && body.tools.length > 0;
}

// info 仅 GLM-5.2/5.3 推理档需要 tool_stream；flash/air 等非推理档不发，避免网关缓冲工具调用
function isZaiToolStreamModel(modelId: string): boolean {
  const id = normalizeLowercase(modelId);
  if (!id.includes('glm')) {
    return false;
  }
  if (id.includes('flash') || id.includes('air') || id.includes('turbo')) {
    return false;
  }
  return id.includes('glm-5.2') || id.includes('glm-5.3');
}

// info ZAI/智谱推理档在 tools + stream 场景下需要开启 tool_stream
function prepareZaiExtraParams(
  ctx: ProviderPrepareExtraParamsContext,
): Record<string, unknown> | undefined {
  if (!ctx.stream || !hasTools(ctx.body) || ctx.body.tool_stream !== undefined) {
    return undefined;
  }
  if (!isZaiToolStreamModel(ctx.compatContext.modelId)) {
    return undefined;
  }

  return {
    tool_stream: true,
  };
}

// info family 级默认 hooks 注册表
const familyHooksRegistry: Record<ProviderCompatFamily, ProviderCompatHooks> = {
  anthropic: {},
  deepseek: {
    ...buildProviderStreamCompatFamilyHooks('deepseek'),
  },
  gemini: {
    ...buildProviderStreamCompatFamilyHooks('gemini'),
  },
  openai: {
    ...buildProviderStreamCompatFamilyHooks('openai'),
  },
  zai: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
  unknown: {},
};

// info provider 级 hooks 注册表，优先级高于 family
const providerHooksRegistry: Record<string, ProviderCompatHooks> = {
  zai: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
  zhipu: {
    ...buildProviderStreamCompatFamilyHooks('zai'),
    prepareExtraParams: prepareZaiExtraParams,
  },
};

// info 根据运行时配置解析 provider 兼容族
export function resolveProviderCompatFamily(
  config: Pick<
    AIAssistantRuntimeConfig,
    'apiProtocol' | 'baseUrl' | 'modelId' | 'vendorId'
  >,
): ProviderCompatFamily {
  const vendorId = normalizeLowercase(config.vendorId);
  const modelId = normalizeLowercase(config.modelId);
  const apiProtocol = normalizeLowercase(config.apiProtocol);
  const baseUrl = normalizeLowercase(config.baseUrl);

  if (vendorId === 'zai' || vendorId === 'zhipu' || modelId.startsWith('glm')) {
    return 'zai';
  }

  if (vendorId === 'deepseek' || modelId.startsWith('deepseek')) {
    return 'deepseek';
  }

  if (
    vendorId === 'gemini' ||
    vendorId === 'google' ||
    apiProtocol === 'google-gemini' ||
    modelId.startsWith('gemini')
  ) {
    return 'gemini';
  }

  if (apiProtocol === 'anthropic-messages' || vendorId === 'anthropic') {
    return 'anthropic';
  }

  if (
    vendorId === 'openai' ||
    apiProtocol === 'openai-completions' ||
    apiProtocol === 'openai-responses' ||
    baseUrl.includes('openai.com')
  ) {
    return 'openai';
  }

  return 'unknown';
}

// info 从运行时配置创建 compat 上下文，供工具和 provider 链路复用
export function createProviderCompatContext(
  config: AIAssistantRuntimeConfig,
): AiRuntimeProviderCompatContext {
  return {
    providerKey: config.providerKey,
    vendorId: config.vendorId,
    modelId: config.modelId,
    apiProtocol: config.apiProtocol,
    baseUrl: config.baseUrl,
    family: resolveProviderCompatFamily(config),
  };
}

// info 根据 compat 上下文解析实际应使用的 hooks
export function resolveProviderCompatHooks(
  compatContext: AiRuntimeProviderCompatContext,
): ProviderCompatHooks {
  const providerHooks = providerHooksRegistry[normalizeLowercase(compatContext.vendorId)];
  if (providerHooks) {
    return providerHooks;
  }

  return familyHooksRegistry[compatContext.family] ?? familyHooksRegistry.unknown;
}

/** provider 失败标志位（与上游 flags 语义一致，供 block 映射消费） */
export type ProviderErrorFlag =
  | 'AuthFailed'
  | 'OAuthExpiry'
  | 'UsageLimit'
  | 'AccountPolicy'
  | 'Transient'
  | 'PayloadRejected';

/** OAuth 刷新失败的隔离作用域 */
export type ProviderOAuthBlockScope =
  | 'auth'
  | 'oauth-refresh-failure'
  | 'oauth-org-policy'
  | 'account-policy'
  | 'usage-limit'
  | 'none';

/** 瞬时失败退避（5 分钟） */
export const OAUTH_REFRESH_FAILURE_BLOCK_MS = 300_000;

/** 组织拒绝隔离（7 天，登录态不可被额度证据解除） */
export const OAUTH_ORG_POLICY_BLOCK_MS = 7 * 24 * 60 * 60 * 1000;

/** OAuth 刷新失败到 block 的映射结论 */
export interface ProviderOAuthBlockDecision {
  /** 作用域（none 表示不阻断） */
  scope: ProviderOAuthBlockScope;
  /** 阻断时长（scope 为 none 时缺省） */
  blockMs?: number;
  /** 是否永久禁用该 OAuth 凭据（dead-grant） */
  disableCredential: boolean;
  /** 是否进入 auth-recovery 重新取 token */
  authRecovery: boolean;
  /** 是否必须清除被拒 access token（防复用） */
  dropAccessToken: boolean;
}

/** 从状态码/错误码/文案归一 provider 失败标志位 */
export function resolveProviderErrorFlags(input: {
  status?: number;
  code?: string;
  description?: string;
  message?: string;
  deadGrant?: boolean;
  revoked?: boolean;
  orgPolicy?: boolean;
}): ProviderErrorFlag[] {
  const flags: ProviderErrorFlag[] = [];
  const text = `${input.code ?? ''} ${input.description ?? ''} ${input.message ?? ''}`;
  if (input.deadGrant === true || input.revoked === true) {
    flags.push('AuthFailed', 'OAuthExpiry');
  }
  if (input.orgPolicy === true) {
    flags.push('AccountPolicy');
  }
  // info 402 账单墙与额度文案归 UsageLimit；账户级权益拒绝归 AccountPolicy
  if (
    input.status === 402 ||
    input.status === 429 ||
    /usage.?limit|quota|insufficient.?(?:balance|quota)|credits?/i.test(text)
  ) {
    flags.push('UsageLimit');
  }
  if (
    input.status === 413 ||
    /payload.?too.?large|request.?entity.?too.?large/i.test(text)
  ) {
    flags.push('PayloadRejected');
  }
  if (
    flags.length === 0 &&
    (input.status === undefined ||
      input.status === 408 ||
      input.status === 409 ||
      (input.status >= 500 && input.status <= 599) ||
      /network|timeout|econnreset|socket|fetch failed/i.test(text))
  ) {
    flags.push('Transient');
  }
  return flags;
}

/**
 * 把一次 OAuth 刷新失败映射到 block 生命周期：
 * dead-grant→禁用；org 拒绝→7 天隔离；revoked→auth-recovery；其余→5 分钟退避。
 */
export function resolveOAuthRefreshBlock(input: {
  status?: number;
  code?: string;
  description?: string;
  message?: string;
  deadGrant?: boolean;
  revoked?: boolean;
  orgPolicy?: boolean;
}): ProviderOAuthBlockDecision {
  const flags = resolveProviderErrorFlags(input);
  if (input.orgPolicy === true) {
    return {
      scope: 'oauth-org-policy',
      blockMs: OAUTH_ORG_POLICY_BLOCK_MS,
      disableCredential: false,
      authRecovery: false,
      dropAccessToken: false,
    };
  }
  if (input.deadGrant === true) {
    return {
      scope: 'auth',
      disableCredential: true,
      authRecovery: false,
      dropAccessToken: true,
    };
  }
  if (input.revoked === true) {
    return {
      scope: 'auth',
      disableCredential: false,
      authRecovery: true,
      dropAccessToken: true,
    };
  }
  // info 402/额度墙不应反复刷新凭据，按账户策略隔离（保留凭据等待额度恢复）
  if (flags.includes('UsageLimit') || flags.includes('AccountPolicy')) {
    return {
      scope: flags.includes('AccountPolicy') ? 'account-policy' : 'usage-limit',
      disableCredential: false,
      authRecovery: false,
      dropAccessToken: false,
    };
  }
  if (flags.includes('Transient') || input.status === 400) {
    return {
      scope: 'oauth-refresh-failure',
      blockMs: OAUTH_REFRESH_FAILURE_BLOCK_MS,
      disableCredential: false,
      authRecovery: false,
      dropAccessToken: false,
    };
  }
  return {
    scope: 'none',
    disableCredential: false,
    authRecovery: false,
    dropAccessToken: false,
  };
}
