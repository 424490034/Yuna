import type { OcrModelPaths, OcrTextLine } from './inferenceProtocol'
import { InferenceServiceBase } from './InferenceServiceBase'

/** OCR 布局识别结果 */
export interface OcrLayoutResult {
  /** 按行拼接的纯文本 */
  text: string
  /** 带像素框的文本行 */
  lines: OcrTextLine[]
}

/**
 * 本地 OCR 推理服务
 * 在独立 Worker 中运行 PaddleOCR（ppu-paddle-ocr）推理
 */
class OcrInferenceService extends InferenceServiceBase {
  constructor() {
    super('ocr')
  }

  // 在主线程外对图片进行 OCR 识别，返回文本与带框文本行
  async recognizeLayout(
    modelPaths: OcrModelPaths,
    imagePath: string,
    signal?: AbortSignal,
  ): Promise<OcrLayoutResult> {
    const result = await this.send({ type: 'ocr.recognize', modelPaths, imagePath }, { signal })
    return { text: result.text ?? '', lines: result.lines ?? [] }
  }

  // 在主线程外对图片进行 OCR 识别，仅返回文本
  async recognize(modelPaths: OcrModelPaths, imagePath: string, signal?: AbortSignal): Promise<string> {
    const result = await this.recognizeLayout(modelPaths, imagePath, signal)
    return result.text
  }
}

export const ocrInferenceService = new OcrInferenceService()