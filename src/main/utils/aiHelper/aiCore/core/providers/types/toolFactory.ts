/**
 * 工具工厂类型定义
 * 跨 provider 的工具能力抽象层
 */

/**
 * 跨 provider 的工具能力标识
 *
 * 各 SDK 的工具键名不同（OpenAI: webSearch, Anthropic: webSearch_20250305, Google: googleSearch），
 * 但表达的是同一种能力。Plugin 通过 ToolCapability 进行跨 provider 统一查找。
 */
export type ToolCapability = 'webSearch' | 'fileSearch' | 'codeExecution' | 'urlContext'

/**
 * 工具工厂返回的补丁
 * 描述要合并到 params 的修改
 */
export interface ToolFactoryPatch {
  /** 要合并的工具集 */
  tools?: Record<string, unknown>
  /** 要合并的 Provider 选项 */
  providerOptions?: Record<string, unknown>
}

/**
 * 工具工厂函数类型
 * 接收 provider 实例，返回具体的工具创建函数
 *
 * @typeParam TConfig - 工具配置类型，由具体实现定义
 */
export type ToolFactory = (
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  provider: any
) => (...args: unknown[]) => ToolFactoryPatch

/**
 * 工具能力到工厂函数的映射
 */
export type ToolFactoryMap = {
  [K in ToolCapability]?: ToolFactory
}

/**
 * 搜索工具配置映射
 * TODO: F12 从 coreExtensions 的 toolFactories.webSearch 声明中自动提取
 */
export type WebSearchToolConfigMap = Record<string, unknown>
