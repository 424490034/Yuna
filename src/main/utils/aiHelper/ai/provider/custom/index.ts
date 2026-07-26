// info 自定义 Provider 统一导出入口

export { createSiliconProvider } from './silicon';
export type { SiliconProviderSettings } from './silicon';

export { createZhipuProvider } from './zhipu';
export type { ZhipuProviderSettings } from './zhipu';

export { createDashScopeProvider } from './dashScope';
export type { DashScopeProviderSettings } from './dashScope';

export { createPpioProvider } from './ppio';
export type { PpioProviderSettings } from './ppio';

export { createModelscopeProvider } from './modelscope';
export type { ModelscopeProviderSettings } from './modelscope';

export { createOvmsProvider } from './ovms';
export type { OvmsProviderSettings } from './ovms';

export { createAihubmixProvider } from './aihubmix';
export type { AihubmixProviderSettings } from './aihubmix';

export { createNewApiProvider } from './newapi';
export type { NewApiProviderSettings } from './newapi';

export { createDmxapiProvider } from './dmxapi';
export type { DmxapiProviderSettings } from './dmxapi';

// info Gateway Provider（包装 createGateway，扩展 Gemini 图像模型支持）
export { createGatewayProvider } from './gateway';
export type { GatewayProviderSettings } from './gateway';

// info Ollama Provider（本地推理服务，OpenAI 兼容协议）
export { createOllamaProvider } from './ollama';
export type { OllamaProviderSettings } from './ollama';
