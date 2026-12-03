// info OMP 新增 Provider 静态定义（Kiro / Devin / Modal / Bifrost）
// info 仅承载元数据与鉴权声明，实际网络行为由 registry / discovery / oauth 模块执行

import type { OmpProviderDefinition } from './types';

// info Kiro：五路登录（Identity Center/Builder ID/API Key/Google/GitHub），按区域路由运行时端点
const KIRO_DEFINITION: OmpProviderDefinition = {
  id: 'kiro',
  name: 'Kiro',
  api: 'kiro-api',
  baseUrlRegionEnv: 'KIRO_API_REGION',
  baseUrlRegionTemplate: 'https://runtime.{region}.kiro.dev/',
  envKeys: ['KIRO_API_KEY'],
  authModes: ['oauth_device', 'api_key'],
  defaultAuthMode: 'oauth_device',
  defaultModelId: 'auto',
  // info 模型清单按凭据账号返回，必须登录后动态发现
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: false,
  loginHint: 'Kiro 需要 IAM Identity Center/Builder ID 设备登录或 ksk_ 前缀 API Key',
  seedModels: [{ id: 'auto', name: 'Kiro Auto' }],
};

// info Devin：浏览器 OAuth（PKCE）或 DEVIN_API_KEY，模型清单纯种子
const DEVIN_DEFINITION: OmpProviderDefinition = {
  id: 'devin',
  name: 'Devin',
  aliases: ['devin-cli', 'devin-windsurf'],
  api: 'devin-agent',
  defaultBaseUrl: 'https://server.codeium.com',
  envKeys: ['DEVIN_API_KEY'],
  authModes: ['oauth_browser', 'api_key'],
  defaultAuthMode: 'oauth_browser',
  // info Devin CLI 浏览器授权：PKCE + 本机 127.0.0.1 回调，令牌端点仅收 code/verifier
  oauthBrowser: {
    authorizeUrl: 'https://app.devin.ai/auth/cli/continue',
    tokenUrl: 'https://api.devin.ai/auth/cli/token',
    authorizeParams: { prompt: 'select_account' },
    callbackPath: '/callback',
    includeStandardTokenParams: false,
    tokenHeaders: { Accept: 'application/json' },
    expiresFallbackMs: 31_536_000_000,
  },
  defaultModelId: 'swe-1-6',
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: true,
  loginHint: 'Devin 需要在浏览器完成 CLI OAuth 登录，或配置 DEVIN_API_KEY',
  seedModels: [{ id: 'swe-1-6', name: 'SWE-1.6' }],
};

// info Modal：Proxy Auth Token，端点可由 MODAL_BASE_URL 覆盖并追加 /v1
const MODAL_DEFINITION: OmpProviderDefinition = {
  id: 'modal',
  name: 'Modal',
  api: 'openai-completions',
  defaultBaseUrl: 'https://inference.us-west.modal.direct/v1',
  baseUrlEnv: 'MODAL_BASE_URL',
  baseUrlEnvAppend: '/v1',
  envKeys: ['MODAL_PROXY_TOKEN'],
  authModes: ['api_key'],
  defaultAuthMode: 'api_key',
  defaultModelId: 'modal-labs--ep-kimi-k3-1-server.us-west.modal.direct',
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: true,
  loginHint: '在 modal.com/settings/proxy-auth-tokens 创建 Proxy Auth Token',
};

// info Bifrost：自托管 OpenAI 兼容网关，端点由 BIFROST_BASE_URL 覆盖
const BIFROST_DEFINITION: OmpProviderDefinition = {
  id: 'bifrost',
  name: 'Bifrost',
  api: 'openai-completions',
  defaultBaseUrl: 'http://localhost:8080/v1',
  baseUrlEnv: 'BIFROST_BASE_URL',
  envKeys: ['BIFROST_API_KEY'],
  authModes: ['api_key'],
  defaultAuthMode: 'api_key',
  defaultModelId: 'anthropic/claude-opus-5-5',
  supportsDynamicModels: true,
  supportsConnectionPrewarm: true,
  supportsThinkingProbe: true,
  loginHint: '启动 Bifrost 网关并复制 virtual key',
};

// info 新 Provider 定义表（注册表初始化输入）
export const OMP_PROVIDER_DEFINITIONS: readonly OmpProviderDefinition[] = [
  KIRO_DEFINITION,
  DEVIN_DEFINITION,
  MODAL_DEFINITION,
  BIFROST_DEFINITION,
];
