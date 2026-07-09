/**
 * Runtime 专用错误类
 * 扩展 AiCoreError 基类
 */

import { AiCoreError } from '../errors'

/**
 * 运行时初始化错误
 * 当运行时执行器初始化失败时抛出
 */
export class RuntimeInitializationError extends AiCoreError {
  constructor(providerId: string, reason: string, cause?: Error) {
    super(
      'RUNTIME_INITIALIZATION_FAILED',
      `Failed to initialize runtime for provider '${providerId}': ${reason}`,
      { providerId, reason },
      cause
    )
    this.name = 'RuntimeInitializationError'
  }
}

/**
 * 模型不支持错误
 * 当请求的模型不被当前 provider 支持时抛出
 */
export class ModelNotSupportedError extends AiCoreError {
  constructor(modelId: string, providerId: string) {
    super(
      'MODEL_NOT_SUPPORTED',
      `Model '${modelId}' is not supported by provider '${providerId}'`,
      { modelId, providerId }
    )
    this.name = 'ModelNotSupportedError'
  }
}

/**
 * 图像生成错误
 * 当图像生成失败时抛出
 */
export class ImageGenerationError extends Error {
  constructor(
    message: string,
    public readonly providerId?: string,
    public readonly modelId?: string,
    public readonly cause?: Error
  ) {
    super(message)
    this.name = 'ImageGenerationError'

    if (Error.captureStackTrace) {
      Error.captureStackTrace(this, ImageGenerationError)
    }
  }
}

/**
 * 图像模型解析错误
 * 当图像模型解析失败时抛出
 */
export class ImageModelResolutionError extends ImageGenerationError {
  constructor(modelId: string, providerId?: string, cause?: Error) {
    super(
      `Failed to resolve image model: ${modelId}${providerId ? ` for provider: ${providerId}` : ''}`,
      providerId,
      modelId,
      cause
    )
    this.name = 'ImageModelResolutionError'
  }
}
