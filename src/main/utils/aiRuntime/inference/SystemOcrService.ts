// 系统默认 OCR 服务
// 通过 @napi-rs/system-ocr 调用操作系统内置 OCR
// macOS：Vision API
// Windows：WinRT OCR
// Linux：不支持，抛出错误
class SystemOcrService {
  // 识别图片中的文字
  async recognize(imagePath: string, _langs?: string, _signal?: AbortSignal): Promise<{ text: string }> {
    if (process.platform === 'linux') {
      throw new Error('System OCR is not supported on Linux')
    }
    // 动态导入 @napi-rs/system-ocr
    const systemOcr = await import('@napi-rs/system-ocr')
    const result = await systemOcr.recognize(imagePath)
    return { text: result.text }
  }
}

export const systemOcrService = new SystemOcrService()