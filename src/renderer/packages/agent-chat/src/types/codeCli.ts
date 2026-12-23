// info 编码 CLI 面板数据层类型定义
// info 供应商账户/厂商/模型目录类型为跨窗口契约（数据全部来自 nodeServer 快照，替代 zustand store）

// info 供应商类型枚举（受管 preset 类型集合，自定义类型不在其中）
export const PROVIDER_TYPES = [
  'zai',
  'zai-global',
  'minimax-portal-cn',
  'moonshot',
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

// info 供应商类型（preset id 或 custom）
export type ProviderType = (typeof PROVIDER_TYPES)[number];

// info 供应商基础配置（账户与带 key 视图共用的字段集）
export interface ProviderConfig {
  id: string;
  name: string;
  type: ProviderType;
  baseUrl?: string;
  // info 供应商协议（CLI 配置展开与协议过滤使用）
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  // info 供应商自定义请求头
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走系统代理）
  proxyUrl?: string;
  model?: string;
  // info 备用模型列表（裸模型 id）
  fallbackModels?: string[];
  // info 备用供应商 id 列表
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

// info 带 key 信息的供应商视图（key 脱敏展示用）
export interface ProviderWithKeyInfo extends ProviderConfig {
  hasKey: boolean;
  keyMasked: string | null;
}

// info 模型能力描述（上下文窗口/推理/多模态输入）
export interface ModelCapability {
  contextWindow?: number;
  reasoning?: boolean;
  input?: Array<'text' | 'image' | 'document'>;
}

// info 供应商 UI 元信息（图标/占位符/默认模型等展示与表单约定）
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
  docsUrl?: string;
  docsUrlZh?: string;
  codePlanPresetBaseUrl?: string;
  codePlanPresetModelId?: string;
  codePlanDocsUrl?: string;
  defaultModelCapabilities?: ModelCapability;
}

// info 供应商认证模式（API key / 设备码 OAuth / 浏览器 OAuth / 本地服务）
export type ProviderAuthMode = 'api_key' | 'oauth_device' | 'oauth_browser' | 'local';

// info 厂商分类（官方 / 兼容端点 / 本地 / 自定义）
export type ProviderVendorCategory = 'official' | 'compatible' | 'local' | 'custom';

// info 厂商定义（在类型 UI 元信息之上补充账户体系约束）
export interface ProviderVendorInfo extends ProviderTypeInfo {
  category: ProviderVendorCategory;
  // info 厂商对应的环境变量名（部分厂商 key 可经环境变量注入）
  envVar?: string;
  supportedAuthModes: ProviderAuthMode[];
  defaultAuthMode: ProviderAuthMode;
  supportsMultipleAccounts: boolean;
}

// info 供应商账户（账户化注册表的持久单元，CodeCli 配置链路的核心数据源）
export interface ProviderAccount {
  id: string;
  vendorId: ProviderType;
  label: string;
  authMode: ProviderAuthMode;
  baseUrl?: string;
  // info 供应商协议（CLI 配置展开与协议过滤使用）
  apiProtocol?:
    | 'openai-completions'
    | 'openai-responses'
    | 'anthropic-messages'
    | 'google-gemini';
  // info 供应商自定义请求头
  headers?: Record<string, string>;
  // info Provider 级 HTTP(S) 代理（如 http://127.0.0.1:7890 / socks5://host:port；空走系统代理）
  proxyUrl?: string;
  model?: string;
  // info 备用模型列表（裸模型 id）
  fallbackModels?: string[];
  // info 备用账户 id 列表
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
  };
  createdAt: string;
  updatedAt: string;
}

// info 模型目录项（网关模型目录透传条目，模型选择与元数据写入使用）
export interface ModelCatalogItem {
  // info 模型 ID
  id: string;
  // info 模型显示名称
  name?: string;
  // info 提供商
  provider?: string;
  // info 上下文窗口大小
  contextWindow?: number;
  // info 是否支持推理
  supportsReasoning?: boolean;
  // info 是否支持图片
  supportsImage?: boolean;
  // info 是否支持文档
  supportsDocument?: boolean;
  // info 输入价格（每百万 token）
  inputPrice?: number;
  // info 输出价格（每百万 token）
  outputPrice?: number;
  // info 模型类型（text/embedding/rerank/image 等，网关透传）
  type?: string;
}

// info 供应商账户快照响应（nodeServer GET 信封，替代主渲染 zustand store 读取）
export interface OpenClawProviderSnapshotResponse {
  success: boolean;
  data?: {
    accounts?: ProviderAccount[];
    statuses?: Record<string, unknown>;
    vendors?: ProviderVendorInfo[];
    defaultAccountId?: string;
  };
}
