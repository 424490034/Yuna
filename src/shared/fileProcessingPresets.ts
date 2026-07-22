// info 文件处理器预设配置
// info 参考 cherry-studio src/shared/data/presets/fileProcessing.ts

/** 处理器类型 */
export const FILE_PROCESSOR_TYPES = ['api', 'builtin'] as const
export type FileProcessorType = (typeof FILE_PROCESSOR_TYPES)[number]

/** 处理器功能 */
export const FILE_PROCESSOR_FEATURES = ['image_to_text', 'document_to_markdown'] as const
export type FileProcessorFeature = (typeof FILE_PROCESSOR_FEATURES)[number]

/** 处理器 ID 列表 */
export const FILE_PROCESSOR_IDS = [
  'tesseract',
  'system',
  'local-paddleocr',
  'paddleocr',
  'ovocr',
  'mineru',
  'open-mineru',
  'doc2x',
  'mistral',
] as const
export type FileProcessorId = (typeof FILE_PROCESSOR_IDS)[number]

/** 处理器能力配置 */
export interface FileProcessorCapabilityConfig {
  apiKey?: boolean
  apiHost?: boolean
  modelId?: boolean
  languages?: string[]
}

/** 处理器能力定义 */
export interface FileProcessorCapability {
  feature: FileProcessorFeature
  inputs: string[]
  output: string
  apiHost?: string
  modelId?: string
  config?: FileProcessorCapabilityConfig
}

/** 处理器预设 */
export interface FileProcessorPreset {
  id: FileProcessorId
  type: FileProcessorType
  displayName: string
  description: string
  capabilities: FileProcessorCapability[]
}

/** 处理器预设映射 */
export const FILE_PROCESSOR_PRESET_MAP: Record<FileProcessorId, Omit<FileProcessorPreset, 'id'>> = {
  tesseract: {
    type: 'builtin',
    displayName: 'Tesseract.js',
    description: '开源 OCR 引擎，支持多语言',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text', config: { languages: ['eng', 'chi_sim', 'jpn', 'kor'] } },
    ],
  },
  system: {
    type: 'builtin',
    displayName: '系统 OCR',
    description: '使用操作系统内置 OCR 能力',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
    ],
  },
  'local-paddleocr': {
    type: 'builtin',
    displayName: '本地 PaddleOCR',
    description: '基于 PP-OCRv6 的本地 OCR 引擎',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
      { feature: 'document_to_markdown', inputs: ['image', 'pdf'], output: 'markdown' },
    ],
  },
  paddleocr: {
    type: 'api',
    displayName: '远程 PaddleOCR API',
    description: '通过 API 调用远程 PaddleOCR 服务',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text', apiHost: 'https://paddleocr.aistudio-app.com/', modelId: 'PP-OCRv6' },
      { feature: 'document_to_markdown', inputs: ['image', 'pdf'], output: 'markdown', apiHost: 'https://paddleocr.aistudio-app.com/', modelId: 'PP-OCRv6' },
    ],
  },
  ovocr: {
    type: 'builtin',
    displayName: 'OpenVINO OCR',
    description: '基于 OpenVINO 的本地 OCR 推理引擎',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
      { feature: 'document_to_markdown', inputs: ['image', 'pdf'], output: 'markdown' },
    ],
  },
  mineru: {
    type: 'builtin',
    displayName: 'MinerU',
    description: '高性能文档解析引擎，支持 PDF 转 Markdown',
    capabilities: [
      { feature: 'document_to_markdown', inputs: ['pdf'], output: 'markdown' },
    ],
  },
  'open-mineru': {
    type: 'builtin',
    displayName: 'Open MinerU',
    description: 'MinerU 开源版，轻量文档解析',
    capabilities: [
      { feature: 'document_to_markdown', inputs: ['pdf'], output: 'markdown' },
    ],
  },
  doc2x: {
    type: 'api',
    displayName: 'Doc2X',
    description: '通过 API 调用 Doc2X 文档解析服务',
    capabilities: [
      { feature: 'document_to_markdown', inputs: ['pdf', 'docx'], output: 'markdown', apiHost: 'https://api.doc2x.com/', config: { apiKey: true, apiHost: true } },
    ],
  },
  mistral: {
    type: 'api',
    displayName: 'Mistral OCR',
    description: 'Mistral AI 的 OCR API 服务',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text', modelId: 'mistral-ocr-latest', config: { apiKey: true, modelId: true } },
      { feature: 'document_to_markdown', inputs: ['image', 'pdf'], output: 'markdown', modelId: 'mistral-ocr-latest', config: { apiKey: true, modelId: true } },
    ],
  },
}

/** 处理器预设列表 */
export const PRESETS_FILE_PROCESSORS: FileProcessorPreset[] = FILE_PROCESSOR_IDS.map((id) => ({
  id,
  ...FILE_PROCESSOR_PRESET_MAP[id],
}))