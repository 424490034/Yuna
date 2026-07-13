import type { OcrModelPaths } from './inferenceProtocol'
import { InferenceServiceBase } from './InferenceServiceBase'

/**
 * 本地 OCR 推理服务
 * 在独立 Worker 中运行 PaddleOCR（ppu-paddle-ocr）推理
 */
class OcrInferenceService extends InferenceServiceBase {
  constructor() {
    super('ocr')
  }

  // 在主线程外对图片进行 OCR 识别
  async recognize(modelPaths: OcrModelPaths, imagePath: string, signal?: AbortSignal): Promise<string> {
    const result = await this.send({ type: 'ocr.recognize', modelPaths, imagePath }, { signal })
    return result.text ?? ''
  }
}

export const ocrInferenceService = new OcrInferenceService()