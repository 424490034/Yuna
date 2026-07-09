/**
 * 选项构造工厂
 * 从运行时配置构造 Provider 选项，支持合并和覆盖
 */

import { mergeDeep } from '../utils'
import type { PlainObject } from '../types'
import type { ProviderOptions } from './types'

/**
 * 从运行时配置构造 Provider 选项
 * 将分散的配置参数组装为结构化的 ProviderOptions
 *
 * @param params - 运行时配置参数
 * @returns 结构化的 ProviderOptions
 */
export function createProviderOptions(params: {
  apiKey?: string
  baseURL?: string
  headers?: Record<string, string>
  modelId?: string
}): ProviderOptions {
  return {
    apiKey: params.apiKey,
    baseURL: params.baseURL,
    headers: params.headers,
    modelId: params.modelId
  }
}

/**
 * 深度合并 Provider 选项
 * 嵌套对象递归合并，原始值以后者覆盖前者
 *
 * @param base - 基础选项
 * @param override - 覆盖选项
 * @returns 合并后的新选项对象
 */
export function mergeProviderOptions(base: ProviderOptions, override: Partial<ProviderOptions>): ProviderOptions {
  return mergeDeep(base as PlainObject, override as PlainObject) as unknown as ProviderOptions
}
