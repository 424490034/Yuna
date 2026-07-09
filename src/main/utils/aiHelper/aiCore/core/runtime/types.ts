/**
 * Runtime 层类型定义
 * 定义运行时执行器配置和请求/响应类型
 */

import type { PlainObject } from '../types'

/**
 * TODO: 这些类型在 F12 中需要从 AI SDK 导入实际类型
 * import type { embedMany, generateImage, generateText, rerank, streamText } from 'ai'
 */

/**
 * 运行时执行器配置
 *
 * @typeParam TSettingsMap - Provider Settings Map
 * @typeParam T - Provider ID 类型
 */
export interface RuntimeConfig<
  TSettingsMap extends PlainObject = PlainObject,
  T extends string = string
> {
  /** Provider 唯一标识 */
  providerId: T
  /** Provider 实例 */
  // TODO: F12 替换为 ProviderV3 类型
  provider: unknown
  /** Provider 配置 */
  providerSettings: TSettingsMap[T & keyof TSettingsMap]
  /** 插件列表 */
  plugins?: AiPlugin[]
}

/**
 * 请求作用域
 */
export interface RequestScope {
  /** Provider 标识符 */
  providerId: string
  /** 模型标识符 */
  modelId: string
  /** 请求唯一 ID */
  requestId: string
}

// ============================================================================
// 前向声明（避免循环依赖）
// ============================================================================

// AiPlugin 的前向声明，避免循环引用
import type { AiPlugin } from '../plugins/types'

// ============================================================================
// AI SDK 参数和结果类型（F12 替换为实际 AI SDK 类型）
// ============================================================================

/**
 * 流式文本生成参数
 * TODO: F12 替换为 Parameters<typeof streamText>[0]
 */
export type StreamTextParams = PlainObject & {
  /** 模型标识符（字符串）或模型实例 */
  model: string | unknown
}

/**
 * 流式文本生成结果
 * TODO: F12 替换为 ReturnType<typeof streamText>
 */
export type StreamTextResult = unknown

/**
 * 文本生成参数
 * TODO: F12 替换为 Parameters<typeof generateText>[0]
 */
export type GenerateTextParams = PlainObject & {
  /** 模型标识符（字符串）或模型实例 */
  model: string | unknown
}

/**
 * 文本生成结果
 * TODO: F12 替换为 ReturnType<typeof generateText>
 */
export type GenerateTextResult = unknown

/**
 * 图像生成参数
 * TODO: F12 替换为 Omit<Parameters<typeof generateImage>[0], 'model'> & { model: string | ImageModelV3 }
 */
export interface GenerateImageParams extends PlainObject {
  /** 模型标识符（字符串）或模型实例 */
  model: string | unknown
}

/**
 * 图像生成结果
 * TODO: F12 替换为 Awaited<ReturnType<typeof generateImage>>
 */
export type GenerateImageResult = unknown

/**
 * 批量嵌入参数
 * TODO: F12 替换为 Omit<Parameters<typeof embedMany>[0], 'model'> & { model: string | EmbeddingModelV3 }
 */
export interface EmbedManyParams extends PlainObject {
  /** 模型标识符（字符串）或模型实例 */
  model: string | unknown
}

/**
 * 批量嵌入结果
 * TODO: F12 替换为 Awaited<ReturnType<typeof embedMany>>
 */
export type EmbedManyResult = unknown

/**
 * Rerank 参数
 * TODO: F12 替换为 Omit<Parameters<typeof rerank>[0], 'model'> & { model: string | RerankingModelV3 }
 */
export interface RerankParams {
  /** 模型标识符（字符串）或模型实例 */
  model: string | unknown
}

/**
 * Rerank 结果
 * TODO: F12 替换为 Awaited<ReturnType<typeof rerank>>
 */
export type RerankResult = unknown
