// info API Key 管理工具函数
// 提供 API Key 的标准化、校验、遮罩等操作

/** 标准化 API Key（去除空白字符） */
export function normalizeApiKey(key: string): string {
  return key.trim()
}

/** 标准化 API Keys 数组（去重、去空、标准化） */
export function normalizeApiKeys(keys: string[]): string[] {
  return [...new Set(keys.map(normalizeApiKey).filter(Boolean))]
}

/** 校验 API Key 是否有效 */
export function validateApiKey(key: string, existingKeys: string[]): string | null {
  if (!key.trim()) return 'API Key 不能为空'
  if (existingKeys.includes(key.trim())) return 'API Key 已存在'
  return null
}

/** 替换 API Key 数组中的指定项 */
export function replaceApiKey(keys: string[], oldKey: string, newKey: string): string[] {
  return keys.map((k) => (k === oldKey ? newKey : k))
}

/** 移除 API Key 数组中的指定项 */
export function removeApiKey(keys: string[], key: string): string[] {
  return keys.filter((k) => k !== key)
}

/**
 * 智能遮罩 API Key
 * - >24 字符: 显示前 6 + **** + 后 6
 * - >16 字符: 显示前 4 + **** + 后 4
 * - >8 字符: 显示前 2 + **** + 后 2
 * - <=8 字符: 全部遮罩
 */
export function maskApiKey(key: string): string {
  if (!key) return ''
  if (key.length > 24) return `${key.slice(0, 6)}****${key.slice(-6)}`
  if (key.length > 16) return `${key.slice(0, 4)}****${key.slice(-4)}`
  if (key.length > 8) return `${key.slice(0, 2)}****${key.slice(-2)}`
  return '********'
}