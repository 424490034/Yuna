import { FileProcessorHandler, FileProcessorFeature } from './FileProcessorHandler'

/** 处理器注册与可用性检查 */
export class FileProcessorRegistry {
  private handlers = new Map<string, FileProcessorHandler>()

  /** 注册处理器 */
  register(handler: FileProcessorHandler): void {
    this.handlers.set(handler.id, handler)
  }

  /** 获取指定能力的所有可用处理器 */
  getAvailable(feature: FileProcessorFeature): FileProcessorHandler[] {
    const result: FileProcessorHandler[] = []
    for (const handler of this.handlers.values()) {
      if (handler.supportedFeatures.includes(feature) && handler.isAvailable()) {
        result.push(handler)
      }
    }
    return result
  }

  /** 检查指定处理器是否可用 */
  isAvailable(id: string): boolean {
    const handler = this.handlers.get(id)
    return handler ? handler.isAvailable() : false
  }

  /** 获取处理器 */
  get(id: string): FileProcessorHandler | undefined {
    return this.handlers.get(id)
  }

  /** 获取所有已注册的处理器 */
  getAll(): FileProcessorHandler[] {
    return Array.from(this.handlers.values())
  }
}

/** 全局单例 */
export const fileProcessorRegistry = new FileProcessorRegistry()