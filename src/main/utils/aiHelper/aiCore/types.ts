/**
 * aiCore 顶层类型重导出
 * 重新导出公共类型，方便外部使用
 */

// 插件类型
export type { AiPlugin, AiRequestContext } from './core/plugins/types'

// Provider 类型
export type {
  ProviderId,
  ProviderVariant,
  RegisteredProviderId
} from './core/providers/types'

// 工具工厂类型
export type {
  ToolCapability,
  ToolFactory,
  ToolFactoryMap,
  ToolFactoryPatch
} from './core/providers/types/toolFactory'

// 运行时类型
export type {
  CreateAgentOptions,
  EmbedManyParams,
  EmbedManyResult,
  GenerateImageParams,
  GenerateImageResult,
  GenerateTextParams,
  GenerateTextResult,
  RerankParams,
  RerankResult,
  RuntimeConfig,
  StreamTextParams,
  StreamTextResult
} from './core/runtime'
