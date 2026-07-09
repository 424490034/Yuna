/**
 * Provider 核心类型定义
 * 定义 Provider ID、变体、Extension 配置等基础类型
 */

// ============================================================================
// Provider ID 与基础类型
// ============================================================================

/**
 * Provider 唯一标识符类型
 * 支持已注册的 ID 字面量（有自动补全）和任意字符串（动态 provider）
 */
export type ProviderId = string

/**
 * 已注册的 Provider ID 类型
 * TODO: F12 从 coreExtensions 自动提取
 */
export type RegisteredProviderId = string

// ============================================================================
// Provider 变体配置
// ============================================================================

/**
 * Provider 变体配置
 * 用于注册同一 provider 的不同模式（如 openai 的 chat、responses 模式）
 */
export interface ProviderVariant {
  /** 变体后缀（如 'chat', 'responses'） */
  suffix: string
  /** 变体可读名称 */
  name: string
  /** 模型 ID 前缀（可选），用于区分同 provider 下不同模式的模型 */
  modelIdPrefix?: string
  /** 变体描述 */
  description?: string
}

// ============================================================================
// Provider Extension 配置
// ============================================================================

/**
 * Provider 创建函数类型
 * 接收配置并返回 Provider 实例
 */
export type ProviderCreatorFunction<TSettings = Record<string, unknown>> = (settings?: TSettings) => unknown | Promise<unknown>

/**
 * Provider 模块类型
 * 动态导入的模块应包含至少一个创建函数
 */
export type ProviderModule<TSettings = Record<string, unknown>> = Record<string, unknown> & {
  [K: string]: ProviderCreatorFunction<TSettings> | unknown
}

/**
 * Provider Extension 配置基础接口
 */
interface ProviderExtensionConfigBase<TSettings = Record<string, unknown>, TName extends string = string> {
  /** Provider 唯一标识 */
  name: TName
  /** 别名列表（可选） */
  aliases?: readonly string[]
  /** 默认配置选项 */
  defaultOptions?: Partial<TSettings>
  /** 是否支持图像生成 */
  supportsImageGeneration?: boolean
  /** Provider 变体配置 */
  variants?: readonly ProviderVariant[]
}

/**
 * Provider Extension 配置 - 使用 create 函数
 */
interface ProviderExtensionConfigWithCreate<
  TSettings = Record<string, unknown>,
  TName extends string = string
> extends ProviderExtensionConfigBase<TSettings, TName> {
  create: ProviderCreatorFunction<TSettings>
  import?: never
  creatorFunctionName?: never
}

/**
 * Provider Extension 配置 - 使用动态导入
 */
interface ProviderExtensionConfigWithImport<
  TSettings = Record<string, unknown>,
  TName extends string = string
> extends ProviderExtensionConfigBase<TSettings, TName> {
  create?: never
  import: () => Promise<ProviderModule<TSettings>>
  creatorFunctionName: string
}

/**
 * Provider Extension 配置联合类型
 * create 和 import 互斥，至少提供一个
 */
export type ProviderExtensionConfig<
  TSettings = Record<string, unknown>,
  TName extends string = string
> =
  | ProviderExtensionConfigWithCreate<TSettings, TName>
  | ProviderExtensionConfigWithImport<TSettings, TName>

// ============================================================================
// 类型提取工具
// ============================================================================

/**
 * 从 Extension 配置中提取所有 Provider IDs（包括别名和变体）
 */
export type ExtractProviderIds<TConfig> = TConfig extends { name: infer TName }
  ? TName extends string
    ?
        | TName
        | (TConfig extends { aliases: infer TAliases }
            ? TAliases extends readonly string[]
              ? TAliases[number]
              : never
            : never)
        | (TConfig extends { variants: infer TVariants }
            ? TVariants extends readonly { suffix: infer TSuffix }[]
              ? TSuffix extends string
                ? `${TName}-${TSuffix}`
                : never
              : never
            : never)
    : never
  : never

/**
 * 从 ProviderExtension 实例提取 IDs
 */
export type ExtractExtensionIds<T> = T extends { config: infer TConfig } ? ExtractProviderIds<TConfig> : never

/**
 * 从 ProviderExtension 实例提取 Settings 类型
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type ExtractExtensionSettings<T> = T extends ProviderExtension<infer TSettings, any> ? TSettings : never

/**
 * 将 Extension ID 映射到 Settings 类型
 */
export type ExtensionToSettingsMap<T> = T extends ProviderExtension<infer TSettings, infer TConfig>
  ? { [K in ExtractProviderIds<TConfig> & string]: TSettings }
  : never

/**
 * 核心 Provider Settings Map 类型
 * TODO: F12 从 coreExtensions 自动推导
 */
export type CoreProviderSettingsMap = Record<string, Record<string, unknown>>

// ============================================================================
// 辅助工具类型
// ============================================================================

/**
 * Extension 配置到 ID 解析映射
 */
export type ExtensionConfigToIdResolutionMap<TConfig> = TConfig extends { name: infer TName extends string }
  ? {
      readonly [K in
        | TName
        | (TConfig extends { aliases: readonly (infer TAlias extends string)[] } ? TAlias : never)]: TName
    }
  : never

// ============================================================================
// ProviderExtension 前向声明（避免循环引用）
// ============================================================================

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type { ProviderExtensionConfigWithImport }

/* eslint-disable @typescript-eslint/no-explicit-any */

/**
 * ProviderExtension 类（前向类型声明）
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export class ProviderExtension<
  TSettings = Record<string, unknown>,
  TConfig extends ProviderExtensionConfig<TSettings, string> = ProviderExtensionConfig<TSettings, string>
> {
  config!: TConfig
}
