// info Provider 扩展注册表模块导出

export { ExtensionRegistry, extensionRegistry } from './ExtensionRegistry';

// info 各厂商扩展注册（side-effect imports，自动注册到 extensionRegistry）
import './amazonBedrock';
import './googleVertex';
import './groq';
import './perplexity';
import './together';
import './mistral';
import './huggingface';
import './cerebras';
import './bytedance';

export { EndpointType } from './types';
export type {
  EndpointConfig,
  ProviderDefinition,
  ProviderExtensionConfig,
  ChatCompletionParams,
} from './types';