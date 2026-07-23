// info 文件处理器预设配置
// info 参考 cherry-studio src/shared/data/presets/fileProcessing.ts

/** 处理器类型 */
export const FILE_PROCESSOR_TYPES = ['api', 'builtin'] as const;
export type FileProcessorType = (typeof FILE_PROCESSOR_TYPES)[number];

/** 处理器功能 */
export const FILE_PROCESSOR_FEATURES = [
  'image_to_text',
  'document_to_markdown',
] as const;
export type FileProcessorFeature = (typeof FILE_PROCESSOR_FEATURES)[number];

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
] as const;
export type FileProcessorId = (typeof FILE_PROCESSOR_IDS)[number];

/** 处理器能力配置 */
export interface FileProcessorCapabilityConfig {
  apiKey?: boolean;
  apiHost?: boolean;
  modelId?: boolean;
  languages?: string[];
}

/** 处理器能力定义 */
export interface FileProcessorCapability {
  feature: FileProcessorFeature;
  inputs: string[];
  output: string;
  apiHost?: string;
  modelId?: string;
  config?: FileProcessorCapabilityConfig;
}

/** 处理器预设 */
export interface FileProcessorPreset {
  id: FileProcessorId;
  type: FileProcessorType;
  displayName: string;
  description: string;
  capabilities: FileProcessorCapability[];
}

/** 处理器预设映射 */
export const FILE_PROCESSOR_PRESET_MAP: Record<
  FileProcessorId,
  Omit<FileProcessorPreset, 'id'>
> = {
  tesseract: {
    type: 'builtin',
    displayName: 'Tesseract.js',
    description: '开源 OCR 引擎，支持多语言',
    capabilities: [
      {
        feature: 'image_to_text',
        inputs: ['image'],
        output: 'text',
        config: { languages: ['eng', 'chi_sim', 'jpn', 'kor'] },
      },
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
    ],
  },
  paddleocr: {
    type: 'api',
    displayName: '远程 PaddleOCR API',
    description: '通过 API 调用远程 PaddleOCR 服务',
    capabilities: [
      {
        feature: 'image_to_text',
        inputs: ['image'],
        output: 'text',
        apiHost: 'https://paddleocr.aistudio-app.com/',
        modelId: 'PP-OCRv6',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
      {
        feature: 'document_to_markdown',
        inputs: ['image', 'pdf'],
        output: 'markdown',
        apiHost: 'https://paddleocr.aistudio-app.com/',
        modelId: 'PP-OCRv6',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
    ],
  },
  ovocr: {
    type: 'builtin',
    displayName: 'OpenVINO OCR',
    description: '基于 OpenVINO 的本地 OCR 推理引擎',
    capabilities: [
      { feature: 'image_to_text', inputs: ['image'], output: 'text' },
    ],
  },
  mineru: {
    type: 'api',
    displayName: 'MinerU',
    description: '高性能文档解析引擎，支持 PDF 转 Markdown',
    capabilities: [
      {
        feature: 'document_to_markdown',
        inputs: ['pdf'],
        output: 'markdown',
        apiHost: 'https://mineru.net',
        modelId: 'pipeline',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
    ],
  },
  'open-mineru': {
    type: 'api',
    displayName: 'Open MinerU',
    description: 'MinerU 开源版，轻量文档解析',
    capabilities: [
      {
        feature: 'document_to_markdown',
        inputs: ['pdf'],
        output: 'markdown',
        apiHost: 'http://127.0.0.1:8000',
        config: { apiKey: true, apiHost: true },
      },
    ],
  },
  doc2x: {
    type: 'api',
    displayName: 'Doc2X',
    description: '通过 API 调用 Doc2X 文档解析服务',
    capabilities: [
      {
        feature: 'document_to_markdown',
        inputs: ['pdf', 'docx'],
        output: 'markdown',
        apiHost: 'https://v2.doc2x.noedgeai.com',
        modelId: 'v3-2026',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
    ],
  },
  mistral: {
    type: 'api',
    displayName: 'Mistral OCR',
    description: 'Mistral AI 的 OCR API 服务，支持图片文字识别和文档解析',
    capabilities: [
      {
        feature: 'image_to_text',
        inputs: ['image'],
        output: 'text',
        apiHost: 'https://api.mistral.ai',
        modelId: 'mistral-ocr-latest',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
      {
        feature: 'document_to_markdown',
        inputs: ['image', 'pdf'],
        output: 'markdown',
        apiHost: 'https://api.mistral.ai',
        modelId: 'mistral-ocr-latest',
        config: { apiKey: true, apiHost: true, modelId: true },
      },
    ],
  },
};

/** 处理器预设列表 */
export const PRESETS_FILE_PROCESSORS: FileProcessorPreset[] =
  FILE_PROCESSOR_IDS.map((id) => ({
    id,
    ...FILE_PROCESSOR_PRESET_MAP[id],
  }));

/** 处理器元数据 */
export interface ProcessorMeta {
  icon: string;
  description: string;
  type: FileProcessorType;
  features: string[];
  apiKeyWebsite?: string;
  docsUrl?: string;
}

/** 处理器元数据映射 */
const FILE_PROCESSOR_META_MAP: Record<FileProcessorId, ProcessorMeta> = {
  tesseract: {
    icon: '📄',
    description: '开源 OCR 引擎，支持多语言',
    type: 'builtin',
    features: ['ocr', 'local'],
  },
  system: {
    icon: '🖥️',
    description: '使用操作系统内置 OCR 能力',
    type: 'builtin',
    features: ['ocr', 'local'],
  },
  'local-paddleocr': {
    icon: '📦',
    description: '基于 PP-OCRv6 的本地 OCR 引擎',
    type: 'builtin',
    features: ['ocr', 'local'],
  },
  paddleocr: {
    icon: '🌐',
    description: '通过 API 调用远程 PaddleOCR 服务',
    type: 'api',
    features: ['ocr', 'api'],
    apiKeyWebsite: 'https://paddleocr.aistudio-app.com/',
  },
  ovocr: {
    icon: '⚡',
    description: '基于 OpenVINO 的本地 OCR 推理引擎',
    type: 'builtin',
    features: ['ocr', 'local'],
  },
  mineru: {
    icon: '📑',
    description: '高性能文档解析引擎，支持 PDF 转 Markdown',
    type: 'api',
    features: ['document', 'api'],
  },
  'open-mineru': {
    icon: '📑',
    description: 'MinerU 开源版，轻量文档解析',
    type: 'api',
    features: ['document', 'api'],
  },
  doc2x: {
    icon: '📝',
    description: '通过 API 调用 Doc2X 文档解析服务',
    type: 'api',
    features: ['document', 'api'],
    apiKeyWebsite: 'https://doc2x.com/',
  },
  mistral: {
    icon: '🔮',
    description: 'Mistral AI 的 OCR API 服务，支持图片文字识别和文档解析',
    type: 'api',
    features: ['ocr', 'document', 'api'],
    apiKeyWebsite: 'https://console.mistral.ai/',
  },
};

/** 获取处理器元数据 */
export function getProcessorMeta(
  processorId: string,
): ProcessorMeta | undefined {
  return FILE_PROCESSOR_META_MAP[processorId as FileProcessorId];
}

/** 兼容旧引用名 */
export const PROCESSOR_META_MAP = FILE_PROCESSOR_META_MAP;

// ====== 三层预设模式：Override 类型定义 ======

/** 用户覆盖层：per-feature 的 apiHost/modelId 覆盖 */
export interface FileProcessorCapabilityOverride {
  apiHost?: string;
  modelId?: string;
}

/** 用户覆盖层：处理器级别的覆盖配置 */
export interface FileProcessorOverride {
  apiKeys?: string[];
  capabilities?: Record<string, FileProcessorCapabilityOverride>;
  options?: Record<string, unknown>;
}

/** 以 processorId 为 key 的覆盖映射 */
export type FileProcessorOverrides = Record<string, FileProcessorOverride | undefined>;

// ====== 配置合并工具 ======

/**
 * 将预设配置与用户覆盖合并为最终配置
 * @param preset 预设配置（含 id, feature, displayName, type, apiKey, apiHost, modelId, languages）
 * @param overrides 用户覆盖
 * @returns 合并后的完整配置
 */
export function mergeProcessorConfig(
  preset: {
    id: string;
    feature: string;
    displayName: string;
    type: string;
    description: string;
    apiKey: string | string[] | undefined;
    apiHost: string | undefined;
    modelId: string | undefined;
    languages: string[] | undefined;
  },
  overrides?: FileProcessorOverride,
): {
  id: string;
  feature: string;
  displayName: string;
  type: string;
  description: string;
  apiKeys: string[];
  apiHost: string;
  modelId: string;
  languages: string[];
} {
  // 将 apiKey 统一为数组
  const defaultApiKeys: string[] = Array.isArray(preset.apiKey)
    ? preset.apiKey
    : preset.apiKey
      ? [preset.apiKey]
      : [];

  return {
    id: preset.id,
    feature: preset.feature,
    displayName: preset.displayName,
    type: preset.type,
    description: preset.description,
    apiKeys: overrides?.apiKeys ?? defaultApiKeys,
    apiHost: overrides?.capabilities?.[preset.feature]?.apiHost ?? preset.apiHost ?? '',
    modelId: overrides?.capabilities?.[preset.feature]?.modelId ?? preset.modelId ?? '',
    languages: (overrides?.options?.langs as string[]) ?? preset.languages ?? [],
  };
}
