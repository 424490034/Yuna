/**
 * Providers 模块统一导出
 */

// 核心管理器
export { coreExtensions, hasProviderConfig } from './core/initialization'

// Extension 核心类和类型
export {
  ProviderExtension,
  type ProviderExtensionConfig
} from './core/ProviderExtension'

// Extension Registry
export { ExtensionRegistry, extensionRegistry } from './core/ExtensionRegistry'

// Provider 子模块
export { ProviderCreationError } from './core/utils'

// 类型定义 - 使用 export type
export type {
  CoreProviderSettingsMap,
  ExtensionConfigToIdResolutionMap,
  ExtensionToSettingsMap,
  ExtractExtensionIds,
  ExtractExtensionSettings,
  ExtractProviderIds,
  ProviderCreatorFunction,
  ProviderExtensionConfigWithImport,
  ProviderId,
  ProviderModule,
  ProviderVariant,
  RegisteredProviderId
} from './types'

// 工具工厂类型
export type {
  ToolCapability,
  ToolFactory,
  ToolFactoryMap,
  ToolFactoryPatch,
  WebSearchToolConfigMap
} from './types/toolFactory'
