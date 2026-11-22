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
}
