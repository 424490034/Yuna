// Worker 推理协议 — 进程无关的消息协议
// 目前使用 worker_threads，协议使用结构化克隆安全的值
// 未来迁移到 Electron utilityProcess 时协议不变

// 模型源：transformers.js 从何处获取 ONNX 权重
export interface InferenceModelSource {
  remoteHost: string
  remotePathTemplate: string
  revision: string
}

// main → worker 消息

// 初始化消息
export interface InferenceInitMessage {
  type: 'init'
  cacheDir: string
  appPath: string
  onnxRuntimeBindingPath: string
}

// 加载 Embedding 管线
export interface EmbeddingLoadMessage {
  type: 'embedding.load'
  id: string
  modelRepo: string
  dtype: string
  source: InferenceModelSource
}

// Embedding 文本
export interface EmbeddingEmbedMessage {
  type: 'embedding.embed'
  id: string
  modelRepo: string
  dtype: string
  source: InferenceModelSource
  texts: string[]
}

// Token 计数
export interface EmbeddingCountTokensMessage {
  type: 'embedding.countTokens'
  id: string
  modelRepo: string
  dtype: string
  source: InferenceModelSource
  texts: string[]
}

// OCR 模型路径
export interface OcrModelPaths {
  detection: string
  recognition: string
  charactersDictionary: string
}

// OCR 单行文本与像素框（坐标基于被识别图片的像素）
export interface OcrTextLine {
  text: string
  x: number
  y: number
  width: number
  height: number
  confidence?: number
}

// OCR 识别
export interface OcrRecognizeMessage {
  type: 'ocr.recognize'
  id: string
  modelPaths: OcrModelPaths
  imagePath: string
}

// 本地语音转写（音频驻留 worker 推理，主进程不加载模型）
export interface SttTranscribeMessage {
  type: 'stt.transcribe'
  id: string
  /** 模型仓库名（已下载到本地缓存） */
  modelRepo: string
  /** 模型缓存目录 */
  modelsDir: string
  /** 16kHz 单声道采样 */
  audio: Float32Array
  /** 识别语言（缺省自动） */
  language?: string
}

export type InferenceRequest =
  | EmbeddingLoadMessage
  | EmbeddingEmbedMessage
  | EmbeddingCountTokensMessage
  | OcrRecognizeMessage
  | SttTranscribeMessage

// worker → main 消息

// 进度
export interface InferenceProgressMessage {
  type: 'progress'
  id: string
  status: string
  file?: string
  loaded?: number
  total?: number
  progress?: number
}

// 日志
export interface InferenceLogMessage {
  type: 'log'
  level: 'info' | 'warn' | 'error'
  message: string
}

// 结果
export interface InferenceResultMessage {
  type: 'result'
  id: string
  embeddings?: number[][] | null
  text?: string | null
  lines?: OcrTextLine[] | null
  tokenCounts?: number[] | null
}

// 错误
export interface InferenceErrorMessage {
  type: 'error'
  id: string
  message: string
}

export type InferenceResponse =
  | InferenceProgressMessage
  | InferenceLogMessage
  | InferenceResultMessage
  | InferenceErrorMessage