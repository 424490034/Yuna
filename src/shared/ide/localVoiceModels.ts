// info 本地语音模型目录契约
// info 定义 STT 档位与 TTS 模型规格，供下载服务、推理线与前端共同消费

/** 本地 STT 档位 */
export type LocalSttTier = 'tiny' | 'base' | 'small'

/** 本地 STT 模型规格 */
export interface LocalSttModelSpec {
  /** 档位标识 */
  tier: LocalSttTier
  /** transformers.js 兼容仓库 */
  repo: string
  /** 量化精度 */
  dtype: 'q8' | 'fp32'
  /** 约略体积（MB） */
  approxSizeMb: number
  /** 是否支持多语种 */
  multilingual: boolean
  /** 展示名称 */
  label: string
  /** 展示描述 */
  description: string
}

/** 本地 TTS 推理后端（transformers=原生 pipeline；kokoro=kokoro-js 独立后端；gptsovits=本地服务） */
export type LocalTtsBackend = 'transformers' | 'kokoro' | 'gptsovits'

/** 本地 TTS 模型标识 */
export type LocalTtsModelId = 'kokoro' | 'mms-en' | 'gptsovits'

/** 本地 TTS 模型规格 */
export interface LocalTtsModelSpec {
  /** 模型标识 */
  id: LocalTtsModelId
  /** 推理后端 */
  backend: LocalTtsBackend
  /** 主仓库 */
  repo: string
  /** 伴随仓库（如声码器） */
  companionRepo?: string
  /** 约略体积（MB） */
  approxSizeMb: number
  /** 展示名称 */
  label: string
  /** 展示描述 */
  description: string
  /** 是否支持 voice 音色参数 */
  supportsVoice: boolean
}

/** 本地 STT 模型目录 */
export const LOCAL_STT_MODELS: Record<LocalSttTier, LocalSttModelSpec> = {
  tiny: {
    tier: 'tiny',
    repo: 'Xenova/whisper-tiny',
    dtype: 'q8',
    approxSizeMb: 40,
    multilingual: true,
    label: 'Whisper Tiny',
    description: '体积最小，适合快速语音转写',
  },
  base: {
    tier: 'base',
    repo: 'Xenova/whisper-base',
    dtype: 'q8',
    approxSizeMb: 150,
    multilingual: true,
    label: 'Whisper Base',
    description: '速度与准确率均衡，默认档位',
  },
  small: {
    tier: 'small',
    repo: 'Xenova/whisper-small',
    dtype: 'q8',
    approxSizeMb: 500,
    multilingual: true,
    label: 'Whisper Small',
    description: '准确率更高，占用空间更大',
  },
}

/** 本地 TTS 模型目录 */
export const LOCAL_TTS_MODELS: Record<LocalTtsModelId, LocalTtsModelSpec> = {
  kokoro: {
    id: 'kokoro',
    backend: 'kokoro',
    repo: 'onnx-community/Kokoro-82M-v1.1-zh-ONNX',
    approxSizeMb: 330,
    label: 'Kokoro 82M 中文',
    description: '中文自然语音合成，音质优先',
    supportsVoice: true,
  },
  'mms-en': {
    id: 'mms-en',
    backend: 'transformers',
    repo: 'Xenova/mms-tts-eng',
    approxSizeMb: 120,
    label: 'MMS English',
    description: '轻量英文语音合成，下载体积小',
    supportsVoice: false,
  },
  gptsovits: {
    id: 'gptsovits',
    backend: 'gptsovits',
    repo: 'GPT-SoVITS',
    approxSizeMb: 11_400,
    label: 'GPT-SoVITS 本地音色',
    description: '本地 GPU 语音合成，支持自定义音色与训练',
    supportsVoice: true,
  },
}

/** 默认本地 STT 档位 */
export const DEFAULT_LOCAL_STT_TIER: LocalSttTier = 'base'

/** 默认本地 TTS 模型 */
export const DEFAULT_LOCAL_TTS_MODEL: LocalTtsModelId = 'kokoro'
