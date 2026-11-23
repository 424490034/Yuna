// info Provider 模块统一入口
// info 导出扩展注册、配置构建、端点解析、ID 映射、验证工具和自定义 Provider

export { initializeProviderExtensions, coreExtensions, appExtensions } from './extensions/index';
export { buildProviderConfig } from './config';
export type { ProviderConfig } from './config';
export { resolveEndpoint } from './endpoint';
export type { ResolvedEndpoint } from './endpoint';
export { resolveAiSdkProviderId } from './aiSdkProviderId';
export type { AiSdkProviderId } from './aiSdkProviderId';
export { safeParseSchema, providerConfigSchema, streamChatParamsSchema } from './validation/safeParse';

// info OMP 新增 Provider 能力（Kiro / Devin / Modal / Bifrost）
export * from './omp';

// info 自定义 Provider 导出
export {
  createSiliconProvider,
  createZhipuProvider,
  createDashScopeProvider,
  createPpioProvider,
  createModelscopeProvider,
  createAihubmixProvider,
  createNewApiProvider,
  createDmxapiProvider,
  createOvmsProvider,
  createGatewayProvider,
  createOllamaProvider,
} from './custom';
export type {
  SiliconProviderSettings,
  ZhipuProviderSettings,
  DashScopeProviderSettings,
  PpioProviderSettings,
  ModelscopeProviderSettings,
  AihubmixProviderSettings,
  NewApiProviderSettings,
  DmxapiProviderSettings,
  OvmsProviderSettings,
  GatewayProviderSettings,
  OllamaProviderSettings,
} from './custom';
