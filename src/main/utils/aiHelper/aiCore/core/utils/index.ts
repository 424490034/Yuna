/**
 * aiCore 通用工具函数
 * 提供对象序列化、JSON 解析、异步延迟、深度合并和请求 ID 生成
 */

import type { PlainObject } from '../types'

/**
 * 判断值是否为普通 JSON 对象（非数组、非 null）
 */
export const isPlainObject = (value: unknown): value is PlainObject => {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * 对象序列化哈希
 * 将任意对象稳定序列化为字符串，用于缓存键生成
 * 处理循环引用、函数、undefined 等特殊情况
 *
 * @param obj - 要哈希的对象
 * @returns 稳定的序列化字符串
 */
export function hashObject(obj: unknown): string {
  if (obj === null || obj === undefined) {
    return 'null'
  }
  if (typeof obj === 'function') {
    return '"[function]"'
  }
  if (typeof obj !== 'object') {
    return JSON.stringify(obj)
  }

  const seen = new WeakSet<object>()
  const stableStringify = (value: unknown): string => {
    if (value === null || value === undefined) {
      return 'null'
    }
    if (typeof value === 'function') {
      return '"[function]"'
    }
    if (typeof value !== 'object') {
      return JSON.stringify(value)
    }
    if (seen.has(value as object)) {
      return '"[circular]"'
    }
    seen.add(value as object)

    if (Array.isArray(value)) {
      const items = value.map((item) => stableStringify(item))
      return `[${items.join(',')}]`
    }

    const keys = Object.keys(value).sort()
    const pairs = keys.map((key) => {
      const val = (value as Record<string, unknown>)[key]
      return `${JSON.stringify(key)}:${stableStringify(val)}`
    })
    return `{${pairs.join(',')}}`
  }

  return stableStringify(obj)
}

/**
 * 数组序列化哈希
 * 将数组元素逐个哈希后拼接
 *
 * @param arr - 要哈希的数组
 * @returns 稳定的序列化字符串
 */
export function hashArray(arr: unknown[]): string {
  const hashed = arr.map((item) => hashObject(item))
  return `[${hashed.join(',')}]`
}

/**
 * 安全 JSON 解析
 * 解析失败时返回 undefined 而非抛出异常
 *
 * @param value - 要解析的 JSON 字符串
 * @returns 解析结果，失败时返回 undefined
 */
export function safeJsonParse<T = unknown>(value: string): T | undefined {
  try {
    return JSON.parse(value) as T
  } catch {
    return undefined
  }
}

/**
 * Promise 延迟
 * 创建一个在指定毫秒后 resolve 的 Promise
 *
 * @param ms - 延迟的毫秒数
 * @returns 在指定时间后 resolve 的 Promise
 */
export function delay(ms: number): Promise<void> {
  return new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * 深度合并多个对象
 * 嵌套对象递归合并，原始值直接覆盖
 *
 * @param target - 目标对象
 * @param source - 源对象
 * @returns 合并后的新对象
 */
export function mergeDeep<T extends PlainObject>(target: T, source: PlainObject): T {
  const result: PlainObject = { ...target }
  const entries = Object.entries(source) as Array<[string, unknown]>

  for (const [key, value] of entries) {
    if (isPlainObject(value) && isPlainObject(result[key])) {
      result[key] = mergeDeep(result[key] as PlainObject, value as PlainObject)
    } else {
      result[key] = value
    }
  }

  return result as T
}

/**
 * 生成唯一请求 ID
 * 格式：`{prefix}-{timestamp}-{random}`
 *
 * @param prefix - ID 前缀（如 providerId）
 * @returns 唯一请求 ID
 */
export function generateRequestId(prefix: string): string {
  const timestamp = Date.now()
  const random = Math.random().toString(36).slice(2, 10)
  return `${prefix}-${timestamp}-${random}`
}
