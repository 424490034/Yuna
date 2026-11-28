// info 本地模型路径常量
// info 统一管理所有本地模型文件路径，避免硬编码分散在各文件中
// info 所有路径均基于 app.getPath('userData')
// info 路径结构：
// info   {userData}/local-models/
// info     ├── onnxruntime/         ← OnnxRuntimeBinaryService
// info     ├── embedding/models/    ← LocalEmbeddingDownloadService / EmbeddingInferenceService
// info     ├── ocr/paddleocr/       ← LocalOcrDownloadService / ocrModelPaths
// info     ├── stt/                 ← LocalSttDownloadService / 语音识别推理
// info     └── tts/                 ← LocalTtsDownloadService / 语音合成推理
// info

import fs from 'node:fs'
import path from 'node:path'

import { app } from 'electron'

// 本地模型根目录
export const LOCAL_MODELS_ROOT = 'local-models'

// 旧版本 productName/name 对应的 userData 目录名（升级后模型仍留在旧目录）
const LEGACY_APP_NAMES = ['猿平台', 'yuan', 'Yuan']

// 当前 userData 下的本地模型根目录
const CURRENT_LOCAL_MODELS_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT)

// info 判断目录是否存在且非空（空目录视为尚未下载）
function hasEntries(dir: string): boolean {
  try {
    return fs.readdirSync(dir).length > 0
  } catch {
    return false
  }
}

// info 尝试把旧版本模型目录整体迁移到当前目录；无法迁移时直接复用旧目录
function resolveLocalModelsDir(): string {
  if (hasEntries(CURRENT_LOCAL_MODELS_DIR)) return CURRENT_LOCAL_MODELS_DIR
  // info 测试/无 appData 环境下直接使用当前目录
  let appData = ''
  try {
    appData = app.getPath('appData')
  } catch {
    appData = ''
  }
  if (!appData) return CURRENT_LOCAL_MODELS_DIR
  for (const name of LEGACY_APP_NAMES) {
    const legacyDir = path.join(appData, name, LOCAL_MODELS_ROOT)
    if (!hasEntries(legacyDir)) continue
    try {
      // info 同盘 rename 瞬时完成；空目录先清理避免 rename 目标已存在
      fs.rmSync(CURRENT_LOCAL_MODELS_DIR, { recursive: true, force: true })
      fs.mkdirSync(path.dirname(CURRENT_LOCAL_MODELS_DIR), { recursive: true })
      fs.renameSync(legacyDir, CURRENT_LOCAL_MODELS_DIR)
      return CURRENT_LOCAL_MODELS_DIR
    } catch {
      // info 跨盘/占用等无法迁移时直接复用旧目录，保证已下载模型可被识别
      return legacyDir
    }
  }
  return CURRENT_LOCAL_MODELS_DIR
}

// 生效的本地模型根目录（升级后自动兼容旧 userData 目录）
export const LOCAL_MODELS_DIR = resolveLocalModelsDir()

// onnxruntime 二进制目录
export const ONNXRUNTIME_DIR = path.join(LOCAL_MODELS_DIR, 'onnxruntime')

// Embedding 模型目录
export const EMBEDDING_MODELS_DIR = path.join(LOCAL_MODELS_DIR, 'embedding', 'models')

// OCR 模型目录
export const OCR_MODELS_DIR = path.join(LOCAL_MODELS_DIR, 'ocr', 'paddleocr')

// 语音识别模型目录
export const STT_MODELS_DIR = path.join(LOCAL_MODELS_DIR, 'stt')

// 语音合成模型目录
export const TTS_MODELS_DIR = path.join(LOCAL_MODELS_DIR, 'tts')

// FFmpeg 运行时目录（按固定版本分目录存放，供语音合成与文件转换共用）
export const FFMPEG_RUNTIME_DIR = path.join(LOCAL_MODELS_DIR, 'ffmpeg')

// 整合包用户数据根目录（不随整合包替换而删除）
export const LOCAL_MODEL_PACK_DATA_DIR = path.join(app.getPath('userData'), 'local-model-pack-data')

// GPT-SoVITS 整合包专属数据目录（音色、参考音频、训练产物）
export const LOCAL_MODEL_PACK_GPTSOVITS_DATA_DIR = path.join(LOCAL_MODEL_PACK_DATA_DIR, 'gptsovits')
