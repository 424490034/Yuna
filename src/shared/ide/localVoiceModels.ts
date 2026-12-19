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

/** 本地 TTS 推理后端（transformers=原生 pipeline；gptsovits=本地服务；kokoro=神经语音；dsh=Matcha 本地模型；dsh-cloud=dsh 云端语音） */
export type LocalTtsBackend = 'transformers' | 'gptsovits' | 'kokoro' | 'piper' | 'dsh' | 'dsh-cloud'

/** 本地 TTS 模型标识（dsh-cloud 为官方云端支撑，无本地下载面） */
export type LocalTtsModelId = 'mms-en' | 'gptsovits' | 'kokoro' | 'piper-zh' | 'dsh-matcha' | 'dsh-cloud'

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
  kokoro: {
    id: 'kokoro',
    backend: 'kokoro',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    approxSizeMb: 95,
    label: 'Kokoro-82M',
    description: '多音色英文神经语音合成，音质自然、体积适中',
    supportsVoice: true,
  },
  'piper-zh': {
    id: 'piper-zh',
    backend: 'piper',
    repo: 'piper',
    approxSizeMb: 63,
    label: 'Piper 中文 · huayan',
    description: '轻量中文女声，CPU 实时合成，适合弱性能设备',
    supportsVoice: false,
  },
  'dsh-matcha': {
    id: 'dsh-matcha',
    backend: 'dsh',
    repo: 'dsh-orb voice/tts（matcha-icefall-zh-baker / en_US-ljspeech + vocos）',
    approxSizeMb: 195,
    label: 'dsh 本地语音',
    description: 'dsh Matcha 本地合成模型，中英双语',
    supportsVoice: false,
  },
  'dsh-cloud': {
    id: 'dsh-cloud',
    backend: 'dsh-cloud',
    repo: '',
    approxSizeMb: 0,
    label: 'dsh 云端语音',
    description: 'dsh 官方云端合成（stella/tide 音色，凭据走 dsh 账号）',
    supportsVoice: false,
  },
}

/** 默认本地 STT 档位 */
export const DEFAULT_LOCAL_STT_TIER: LocalSttTier = 'base'

/** 默认本地 TTS 模型 */
export const DEFAULT_LOCAL_TTS_MODEL: LocalTtsModelId = 'mms-en'
