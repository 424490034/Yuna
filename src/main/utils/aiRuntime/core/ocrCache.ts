import fs from 'node:fs'

interface OcrCacheEntry {
  text: string
  cachedAt: number
}

/** OCR 缓存：基于 filePath:mtime:size 的 30 分钟 TTL 缓存 */
class OcrCache {
  private cache = new Map<string, OcrCacheEntry>()
  private readonly TTL_MS = 30 * 60 * 1000 // 30 分钟

  /** 生成缓存键 */
  private getKey(filePath: string): string | null {
    try {
      const stat = fs.statSync(filePath)
      return `${filePath}:${stat.mtimeMs}:${stat.size}`
    } catch {
      return null
    }
  }

  /** 获取缓存（如果未过期） */
  get(filePath: string): string | null {
    const key = this.getKey(filePath)
    if (!key) return null

    const entry = this.cache.get(key)
    if (!entry) return null

    // 检查是否过期
    if (Date.now() - entry.cachedAt > this.TTL_MS) {
      this.cache.delete(key)
      return null
    }

    return entry.text
  }

  /** 设置缓存 */
  set(filePath: string, text: string): void {
    const key = this.getKey(filePath)
    if (!key) return

    this.cache.set(key, { text, cachedAt: Date.now() })
  }

  /** 清理过期缓存 */
  cleanup(): void {
    const now = Date.now()
    for (const [key, entry] of this.cache.entries()) {
      if (now - entry.cachedAt > this.TTL_MS) {
        this.cache.delete(key)
      }
    }
  }
}

export const ocrCache = new OcrCache()