// 远程 PaddleOCR API 服务
// 通过 @paddleocr/api-sdk 调用远程 PaddleOCR 服务
class RemotePaddleOcrService {
  // 远程 OCR 识别
  async recognize(
    imagePath: string,
    config: { token?: string; host?: string },
    _signal?: AbortSignal,
  ): Promise<{ text: string }> {
    const { PaddleOCRClient } = await import('@paddleocr/api-sdk')
    const client = new PaddleOCRClient({
      ...(config.token ? { token: config.token } : {}),
      ...(config.host ? { host: config.host } : {}),
    })
    const result = await client.ocr({ filePath: imagePath })
    const parsed = result as unknown as { content?: string; text?: string }
    return { text: parsed.content ?? parsed.text ?? '' }
  }
}

export const remotePaddleOcrService = new RemotePaddleOcrService()