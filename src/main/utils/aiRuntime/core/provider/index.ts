// info Provider 核心模块导出

export { ExtensionRegistry, extensionRegistry, EndpointType } from './extensions';
export type {
  EndpointConfig,
  ProviderDefinition,
  ProviderExtensionConfig,
  ChatCompletionParams,
} from './extensions';

export { resolveProviderConfig, getDefaultEndpointConfig } from './config';
export {
  getDefaultEndpoint,
  buildApiUrl,
  extractBaseDomain,
  isStreamCompatible,
  getChatCompletionPath,
} from './endpoint';