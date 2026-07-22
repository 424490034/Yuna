/** 处理器能力类型 */
export type FileProcessorFeature = 'image_to_text' | 'document_to_markdown'

/** 处理器能力配置模板 */
export interface FileProcessorCapabilityConfig {
  apiKey?: boolean
  apiHost?: boolean
  modelId?: boolean
  languages?: string[]
}

/** 处理器能力定义 */
export interface FileProcessorCapability {
  feature: FileProcessorFeature
  config?: FileProcessorCapabilityConfig
}

/** 处理器预设 */
export interface FileProcessorPreset {
  id: string
  type: string
  displayName: string
  description: string
  abilities: string[]
  capabilities: FileProcessorCapability[]
  options?: Record<string, unknown>
}

/** 配置弹窗状态 */
export interface ConfigModalState {
  open: boolean
  processorId: string
  processorName: string
}