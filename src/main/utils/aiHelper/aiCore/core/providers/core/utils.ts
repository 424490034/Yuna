/**
 * Provider 工具函数和错误类
 * 提供 ID 解析、私钥格式化等实用工具
 */

/**
 * Provider 创建错误
 * 当创建 provider 实例失败时抛出
 */
export class ProviderCreationError extends Error {
  constructor(
    message: string,
    public readonly providerId: string,
    public readonly cause: Error
  ) {
    super(message)
    this.name = 'ProviderCreationError'
  }
}

/**
 * 格式化私钥，确保包含正确的 PEM 头部和尾部
 *
 * @param privateKey - 原始私钥字符串
 * @returns 格式化后的 PEM 私钥
 */
export function formatPrivateKey(privateKey: string): string {
  if (!privateKey || typeof privateKey !== 'string') {
    throw new Error('Private key must be a non-empty string')
  }

  // 先处理 JSON 字符串中的转义换行符
  const key = privateKey.replace(/\\n/g, '\n')

  // 检查是否已经是正确格式的 PEM 私钥
  const hasBeginMarker = key.includes('-----BEGIN PRIVATE KEY-----')
  const hasEndMarker = key.includes('-----END PRIVATE KEY-----')

  if (hasBeginMarker && hasEndMarker) {
    return normalizePemFormat(key)
  }

  // 重新构建 PEM 私钥
  return reconstructPemKey(key)
}

/**
 * 标准化 PEM 格式
 */
function normalizePemFormat(pemKey: string): string {
  const lines = pemKey
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)

  let keyContent = ''
  let foundBegin = false
  let foundEnd = false

  for (const line of lines) {
    if (line === '-----BEGIN PRIVATE KEY-----') {
      foundBegin = true
      continue
    }
    if (line === '-----END PRIVATE KEY-----') {
      foundEnd = true
      break
    }
    if (foundBegin && !foundEnd) {
      keyContent += line
    }
  }

  if (!foundBegin || !foundEnd || !keyContent) {
    throw new Error('Invalid PEM format: missing BEGIN/END markers or key content')
  }

  const formattedContent = keyContent.match(/.{1,64}/g)?.join('\n') || keyContent
  return `-----BEGIN PRIVATE KEY-----\n${formattedContent}\n-----END PRIVATE KEY-----`
}

/**
 * 重新构建 PEM 私钥
 */
function reconstructPemKey(key: string): string {
  let cleanKey = key.replace(/\s+/g, '')
  cleanKey = cleanKey.replace(/-----BEGIN[^-]*-----/g, '')
  cleanKey = cleanKey.replace(/-----END[^-]*-----/g, '')

  if (!cleanKey) {
    throw new Error('Private key content is empty after cleaning')
  }

  if (!/^[A-Za-z0-9+/=]+$/.test(cleanKey)) {
    throw new Error('Private key contains invalid characters (not valid Base64)')
  }

  const formattedKey = cleanKey.match(/.{1,64}/g)?.join('\n') || cleanKey
  return `-----BEGIN PRIVATE KEY-----\n${formattedKey}\n-----END PRIVATE KEY-----`
}

/**
 * 解析 Provider ID，提取基础 ID 和变体后缀
 *
 * @example
 * parseProviderId('openai-chat')  // => { baseId: 'openai', variantSuffix: 'chat' }
 * parseProviderId('openai')       // => { baseId: 'openai', variantSuffix: undefined }
 *
 * @param id - 完整的 Provider ID
 * @returns 解析结果
 */
export function parseProviderId(id: string): { baseId: string; variantSuffix: string | undefined } {
  const lastDashIndex = id.lastIndexOf('-')

  // 没有连字符或连字符在开头（如 -chat），视为无变体
  if (lastDashIndex <= 0) {
    return { baseId: id, variantSuffix: undefined }
  }

  const possibleSuffix = id.slice(lastDashIndex + 1)
  // 常见变体后缀长度通常在 2-20 个字符之间
  if (possibleSuffix.length >= 2 && possibleSuffix.length <= 20) {
    return {
      baseId: id.slice(0, lastDashIndex),
      variantSuffix: possibleSuffix
    }
  }

  return { baseId: id, variantSuffix: undefined }
}

/**
 * 构建完整 Provider ID（基础 ID + 变体后缀）
 *
 * @example
 * buildProviderId('openai', 'chat')  // => 'openai-chat'
 *
 * @param baseId - 基础 Provider ID
 * @param variantSuffix - 变体后缀
 * @returns 完整的 Provider ID
 */
export function buildProviderId(baseId: string, variantSuffix: string): string {
  return `${baseId}-${variantSuffix}`
}

/**
 * 计算 Settings 哈希值
 * 用于 Provider 实例缓存键生成
 *
 * @param settings - Provider 设置对象
 * @returns 稳定哈希字符串
 */
export function hashSettings(settings: Record<string, unknown>): string {
  // 按 key 排序后 JSON 序列化，保证稳定性
  const sortedKeys = Object.keys(settings).sort()
  const sorted: Record<string, unknown> = {}
  for (const key of sortedKeys) {
    sorted[key] = settings[key]
  }
  return JSON.stringify(sorted)
}
