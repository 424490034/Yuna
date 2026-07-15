/**
 * aiCore 主入口文件
 *  @cherrystudio/ai-core/src/index.ts
 *
 * 导出全部公共 API：
 * - 运行时：createAgent, createExecutor, streamText, generateText, generateImage, embedMany, rerank
 * - 插件系统：definePlugin, PluginEngine, PluginManager
 * - 类型：各种请求/响应/插件类型
 * - Provider：ProviderExtension, ExtensionRegistry, extensionRegistry
 * - 错误：AiCoreError 等
 * - 工具：isV2Model, isV3Model 等
 */

// ============================================================================
// 运行时 API
// ============================================================================

export {
  createAgent,
  createExecutor,
  embedMany,
  generateImage,
  generateText,
  rerank,
  streamText,
} from './core/runtime';

// ============================================================================
// 插件系统
// ============================================================================

export { definePlugin, PluginManager, createContext } from './core/plugins';
export { PluginEngine } from './core/runtime/pluginEngine';

// ============================================================================
// Provider 系统
// ============================================================================

export {
  ProviderExtension,
  ExtensionRegistry,
  extensionRegistry,
} from './core/providers';

// ============================================================================
// 模型工具
// ============================================================================

export {
  hasModelId,
  isV2Model,
  isV3Model,
  normalizeModelId,
  parseModelRef,
} from './core/models';

// ============================================================================
// 错误系统
// ============================================================================

export {
  AiCoreError,
  ErrorCodes,
  ModelResolutionError,
  ParameterValidationError,
  PluginExecutionError,
  ProviderConfigError,
  RecursiveDepthError,
  TemplateLoadError,
} from './core/errors';

export {
  ImageGenerationError,
  ImageModelResolutionError,
  ModelNotSupportedError,
  RuntimeInitializationError,
} from './core/runtime/errors';

// ============================================================================
// 工具函数
// ============================================================================

export {
  delay,
  generateRequestId,
  hashArray,
  hashObject,
  mergeDeep,
  safeJsonParse,
} from './core/utils';

// ============================================================================
// 类型导出（使用 export type）
// ============================================================================

export type {
  AiPlugin,
  AiRequestContext,
  CreateAgentOptions,
  EmbedManyParams,
  EmbedManyResult,
  GenerateImageParams,
  GenerateImageResult,
  GenerateTextParams,
  GenerateTextResult,
  ProviderId,
  RegisteredProviderId,
  RerankParams,
  RerankResult,
  RuntimeConfig,
  StreamTextParams,
  StreamTextResult,
  ToolCapability,
  ToolFactory,
  ToolFactoryMap,
  ToolFactoryPatch,
} from './types';
