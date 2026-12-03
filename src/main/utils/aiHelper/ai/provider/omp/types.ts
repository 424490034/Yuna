// info 登出凭据形状（与 OAuth 凭据结构一致，独立声明避免模块环依赖）
export interface OmpSignOutCredential {
  // info 访问令牌
  accessToken?: string;
  // info 刷新令牌
  refreshToken?: string;
  // info 过期时间 epoch ms
  expiresAt?: number;
}

// info 登出选项（取消信号）
export interface OmpSignOutOptions {
  // info 取消信号
  signal?: AbortSignal;
}

// info 登出结果（移除必达；上游撤销失败时携带错误）
export interface OmpSignOutResult {
  // info 本地凭据是否已移除
  removed: boolean;
  // info 上游 sign-out hook 失败信息（失败不阻止移除）
  signOutError?: string;
}

// info 上游 sign-out hook：失败不得阻止本地凭据移除
export type OmpSignOutHook = (
  credential: OmpSignOutCredential,
  options: OmpSignOutOptions,
) => Promise<void>;

// info OMP 新增 Provider 的鉴权方式
export type OmpProviderAuthMode =
  | 'api_key'
  | 'oauth_device'
  | 'oauth_browser'
  | 'oauth_paste';

// info OMP 新增 Provider 使用的协议族
export type OmpProviderApi =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'kiro-api'
  | 'devin-agent';

// info OMP Provider 静态种子模型（用于目录初始态）
export interface OmpSeedModel {
  // info 模型 id
  id: string;
  // info 展示名（缺省沿用 id）
  name?: string;
}

// info OMP Provider 定义（注册表唯一事实源）
export interface OmpProviderDefinition {
  // info Provider 标识
  id: string;
  // info 展示名
  name: string;
  // info 兼容别名
  aliases?: readonly string[];
  // info 协议族
  api: OmpProviderApi;
  // info 默认端点（可被环境变量或区域模板覆盖）
  defaultBaseUrl?: string;
  // info 覆盖端点的环境变量名
  baseUrlEnv?: string;
  // info 环境变量端点需要追加的路径段（如 Modal 的 /v1）
  baseUrlEnvAppend?: string;
  // info 区域环境变量名（Kiro 按区域路由）
  baseUrlRegionEnv?: string;
  // info 区域端点模板（{region} 占位）
  baseUrlRegionTemplate?: string;
  // info API Key 环境变量候选（按顺序取首个非空）
  envKeys: readonly string[];
  // info 支持的鉴权方式
  authModes: readonly OmpProviderAuthMode[];
  // info 默认鉴权方式
  defaultAuthMode: OmpProviderAuthMode;
  // info 默认模型 id
  defaultModelId?: string;
  // info 是否支持动态模型发现
  supportsDynamicModels: boolean;
  // info 是否支持连接预热
  supportsConnectionPrewarm: boolean;
  // info 是否支持思考能力探测
  supportsThinkingProbe: boolean;
  // info 登录提示（无凭据时用于 UI 引导）
  loginHint?: string;
  // info 静态种子模型
  seedModels?: readonly OmpSeedModel[];
  // info 是否仅本机密钥绑定（凭证不进入任何共享/代理存储）
  deviceBound?: boolean;
  // info 登出时上游撤销 + 本机额外清理（失败不得阻止移除）
  signOut?: OmpSignOutHook;
  // info 登录后展示名（可选）
  connectedName?: string;
}
