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

/** 本地 TTS 模型标识（当前仅 kokoro） */
export type LocalTtsModelId = 'kokoro' | 'speecht5'

/** 本地 TTS 模型规格 */
export interface LocalTtsModelSpec {
  /** 模型标识 */
  id: LocalTtsModelId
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
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    approxSizeMb: 330,
    label: 'Kokoro 82M',
    description: '多语种自然语音合成，默认模型',
  },
  speecht5: {
    id: 'speecht5',
    repo: 'Xenova/speecht5_tts',
    companionRepo: 'Xenova/speecht5_hifigan',
    approxSizeMb: 200,
    label: 'SpeechT5',
    description: '轻量语音合成，需搭配声码器权重',
  },
}

/** 默认本地 STT 档位 */
export const DEFAULT_LOCAL_STT_TIER: LocalSttTier = 'base'

/** 默认本地 TTS 模型 */
export const DEFAULT_LOCAL_TTS_MODEL: LocalTtsModelId = 'kokoro'
