const _PROVIDER_TYPES = [
  'zai',
  'zai-global',
  'zhipu',
  'minimax-portal-cn',
  'moonshot',
  'moonshot-global',
  'deepseek',
  'siliconflow',
  'ark',
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'minimax-portal',
  'qwen-portal',
  'ollama',
  'refuseless',
  'arkanecloud',
  'custom',
] as const;

export const BUILTIN_PROVIDER_TYPES = [
  'zai',
  'zai-global',
  'zhipu',
  'minimax-portal-cn',
  'moonshot',
  'moonshot-global',
  'deepseek',
  'siliconflow',
  'ark',
  'anthropic',
  'openai',
  'google',
  'openrouter',
  'minimax-portal',
  'qwen-portal',
  'ollama',
  'refuseless',
  'arkanecloud',
] as const;

export type ProviderType = (typeof _PROVIDER_TYPES)[number];
export type BuiltinProviderType = (typeof BUILTIN_PROVIDER_TYPES)[number];

export type ProviderProtocol =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages';

type ProviderAuthMode =
  | 'api_key'
  | 'oauth_device'
  | 'oauth_browser'
  | 'local';

type ProviderVendorCategory =
  | 'official'
  | 'compatible'
  | 'local'
  | 'custom';

/** 压缩专用端点/模型覆盖（opt-in，缺省关闭：压缩沿用主模型与主协议） */
export interface ProviderRemoteCompactionOverride {
  /** 是否启用压缩专用配置 */
  enabled?: boolean;
  /** 压缩端点协议覆盖 */
  api?: string;
  /** 压缩模型覆盖（允许与主模型不同） */
  model?: string;
}

export interface ProviderConfig {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl?: string;
  apiProtocol?: ProviderProtocol;
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走 session 默认代理）
  proxyUrl?: string;
  // info Anthropic 接口版本覆盖（opt-in，如 2026-10-21；缺省 2023-06-01）
  anthropicApiVersion?: string;
  // info 压缩专用端点/模型覆盖（opt-in，缺省关闭）
  remoteCompaction?: ProviderRemoteCompactionOverride;
  model?: string;
  fallbackModels?: string[];
  fallbackProviderIds?: string[];
  metadata?: {
    region?: string;
    email?: string;
    resourceUrl?: string;
    customModels?: string[];
    hideOAuth?: boolean;
    enableVision?: boolean;
  };
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderWithKeyInfo extends ProviderConfig {
  hasKey: boolean;
  keyMasked: string | null;
}

export interface ProviderTypeInfo {
  id: ProviderType;
  name: string;
  icon: string;
  placeholder: string;
  model?: string;
  requiresApiKey: boolean;
  defaultBaseUrl?: string;
  showBaseUrl?: boolean;
  showModelId?: boolean;
  showModelIdInDevModeOnly?: boolean;
  modelIdPlaceholder?: string;
  defaultModelId?: string;
  isOAuth?: boolean;
  supportsApiKey?: boolean;
  apiKeyUrl?: string;
  codePlanPresetBaseUrl?: string;
  codePlanPresetModelId?: string;
  codePlanDocsUrl?: string;
}

export interface ProviderModelEntry extends Record<string, unknown> {
  id: string;
  name: string;
}

export interface ProviderBackendConfig {
  baseUrl: string;
  api: ProviderProtocol;
  apiKeyEnv: string;
  models?: ProviderModelEntry[];
  headers?: Record<string, string>;
}

export interface ProviderDefinition extends ProviderTypeInfo {
  category: ProviderVendorCategory;
  envVar?: string;
  providerConfig?: ProviderBackendConfig;
  supportedAuthModes: ProviderAuthMode[];
  defaultAuthMode: ProviderAuthMode;
  supportsMultipleAccounts: boolean;
}

export interface ProviderAccount {
  id: string;
  vendorId: ProviderType;
  label: string;
  authMode: ProviderAuthMode;
  baseUrl?: string;
  apiProtocol?: ProviderProtocol;
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走 session 默认代理）
  proxyUrl?: string;
  // info Anthropic 接口版本覆盖（opt-in，如 2026-10-21；缺省 2023-06-01）
  anthropicApiVersion?: string;
  // info 压缩专用端点/模型覆盖（opt-in，缺省关闭）
  remoteCompaction?: ProviderRemoteCompactionOverride;
  model?: string;
  fallbackModels?: string[];
  fallbackAccountIds?: string[];
  enabled: boolean;
  isDefault: boolean;
  metadata?: {
    region?: string;
    email?: string;
    resourceUrl?: string;
    customModels?: string[];
    hideOAuth?: boolean;
    enableVision?: boolean;
    /** IDE 存量迁移标记：来源本地 provider id（yunaProviderMigration 写入） */
    migratedFromProviderId?: string;
    /** 轮转白名单（opt-in）：声明的账户 id 集合外，兄弟账户不参与鉴权轮转 */
    rotationKeyAllowlist?: string[];
    /** 主 Key 回收开关（opt-in）：轮转出去的流量在主 Key 排名胜出（恢复健康）时回切 */
    rotationReclaimPrimaryKey?: boolean;
    /** Gemini 兼容网关不接受回放的 base64 思考签名（opt-in，缺省保持回放） */
    base64SkipThoughtSignature?: boolean;
    /** Gemini 请求体不携带采样参数（opt-in，缺省保持既有采样参数） */
    googleOmitSampling?: boolean;
    /** Gemini 输出上限固定为模型最大值（opt-in，缺省沿用调用方上限） */
    googlePinMaxOutputTokens?: boolean;
    /** Gemini 原生回放：保留 provider 元数据与思考签名（opt-in） */
    googleNativeReplay?: boolean;
    /** 端点类型（本地 serving-engine 显式声明，opt-in；缺省按指纹探测或历史推断） */
    endpointType?: string;
  };
  createdAt: string;
  updatedAt: string;
}

export type ProviderSecret =
  | {
    type: 'api_key';
    accountId: string;
    apiKey: string;
  }
  | {
    type: 'oauth';
    accountId: string;
    accessToken: string;
    refreshToken: string;
    expiresAt: number;
    scopes?: string[];
    email?: string;
    subject?: string;
  }
  | {
    type: 'local';
    accountId: string;
    apiKey?: string;
  };