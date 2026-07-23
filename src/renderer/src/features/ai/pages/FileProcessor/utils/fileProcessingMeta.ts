// info 处理器元数据工具
// 提供处理器名称、图标、描述、API Key 网站链接等元数据

import { getProcessorMeta } from '../../../../../../../shared/fileProcessingPresets'

export { getProcessorMeta }

/** 获取处理器图标 */
export function getProcessorIcon(processorId: string): string {
  return getProcessorMeta(processorId)?.icon ?? '🔧'
}

/** 获取处理器描述 */
export function getProcessorDescription(processorId: string): string {
  return getProcessorMeta(processorId)?.description ?? ''
}

/** 获取获取 API Key 的网站 URL */
export function getProcessorApiKeyWebsite(processorId: string): string | undefined {
  return getProcessorMeta(processorId)?.apiKeyWebsite
}

/** 判断处理器是否为 API 类型 */
export function isApiProcessor(processorId: string): boolean {
  return getProcessorMeta(processorId)?.type === 'api'
}

/** 判断处理器是否为内置类型 */
export function isBuiltinProcessor(processorId: string): boolean {
  return getProcessorMeta(processorId)?.type === 'builtin'
}

/** 获取处理器特性标签 */
export function getProcessorFeatureTags(processorId: string): string[] {
  return getProcessorMeta(processorId)?.features ?? []
}

/** 获取处理器文档链接 */
export function getProcessorDocsUrl(processorId: string): string | undefined {
  return getProcessorMeta(processorId)?.docsUrl
}