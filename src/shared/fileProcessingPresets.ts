// info 文件处理器预设配置
// info 参考 cherry-studio src/shared/data/presets/fileProcessing.ts

/** 处理器类型 */
export const FILE_PROCESSOR_TYPES = ['api', 'builtin'] as const
export type FileProcessorType = (typeof FILE_PROCESSOR_TYPES)[number]

/** 处理器功能 */
export const FILE_PROCESSOR_FEATURES = ['image_to_text'] as const
export type FileProcessorFeature = (typeof FILE_PROCESSOR_FEATURES)[number]

/** 处理器 ID 列表 */
export const FILE_PROCESSOR_IDS = [
  'tesseract',
  'system',
  'local-paddleocr',
  'paddleocr',
] as const
export type FileProcessorId = (typeof FILE_PROCESSOR_IDS)[number]

/** 处理器能力定义 */
export interface FileProcessorCapability {
  feature: FileProcessorFeature
  inputs: string[]
  output: string
  apiHost?: string
  modelId?: string
}

/** 处理器预设 */
export interface FileProcessorPreset {
  id: FileProcessorId
  type: FileProcessorType
  capabilities: FileProcessorCapability[]
}

/** 处理器预设映射 */
export const FILE_PROCESSOR_PRESET_MAP: Record<FileProcessorId, { type: FileProcessorType; capabilities: FileProcessorCapability[] }> = {
  tesseract: {
    type: 'builtin',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
    ],
  },
  system: {
    type: 'builtin',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
    ],
  },
  'local-paddleocr': {
    type: 'builtin',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
    ],
  },
  paddleocr: {
    type: 'api',
    capabilities: [
      {
        feature: 'image_to_text',
        inputs: ['image'],
        output: 'text',
        apiHost: 'https://paddleocr.aistudio-app.com/',
        modelId: 'PP-OCRv6',
      },
    ],
  },
} as const

/** 处理器预设列表 */
export const PRESETS_FILE_PROCESSORS: FileProcessorPreset[] = FILE_PROCESSOR_IDS.map((id) => ({
  id,
  ...FILE_PROCESSOR_PRESET_MAP[id],
}))
