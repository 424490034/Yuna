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

import path from 'node:path'

import { app } from 'electron'

// 本地模型根目录
export const LOCAL_MODELS_ROOT = 'local-models'

// onnxruntime 二进制目录
export const ONNXRUNTIME_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT, 'onnxruntime')

// Embedding 模型目录
export const EMBEDDING_MODELS_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT, 'embedding', 'models')

// OCR 模型目录
export const OCR_MODELS_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT, 'ocr', 'paddleocr')

// 语音识别模型目录
export const STT_MODELS_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT, 'stt')

// 语音合成模型目录
export const TTS_MODELS_DIR = path.join(app.getPath('userData'), LOCAL_MODELS_ROOT, 'tts')