import { existsSync } from 'node:fs'
import path from 'node:path'

import { app } from 'electron'
import { LOCAL_MODELS } from './localModelCatalog'

// OCR 模型文件路径接口
export interface OcrModelPaths {
  detection: string
  recognition: string
  charactersDictionary: string
}

const { weights, dictionary } = LOCAL_MODELS.ocr

// OCR 模型目录
export function ocrModelDir(): string {
  return path.join(app.getPath('userData'), 'local-models', 'ocr', 'paddleocr')
}

// 获取 OCR 模型文件路径
export function ocrModelPaths(): OcrModelPaths {
  const dir = ocrModelDir()
  return {
    detection: path.join(dir, weights.detection.fileName),
    recognition: path.join(dir, weights.recognition.fileName),
    charactersDictionary: path.join(dir, dictionary.fileName),
  }
}

// 检查本地 PaddleOCR 模型文件是否齐全
export function isLocalPaddleocrModelDownloaded(): boolean {
  const paths = ocrModelPaths()
  return existsSync(paths.detection) && existsSync(paths.recognition) && existsSync(paths.charactersDictionary)
}