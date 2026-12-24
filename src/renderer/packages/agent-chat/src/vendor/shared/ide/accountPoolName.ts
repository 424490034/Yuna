// info 账户池子代理映射键归一：写入与查找共用同一口径（trim + NFC + 大小写不敏感）

// info 禁止作为账户池 id / 映射键的原型键（防原型污染与静默丢键）
const UNSAFE_ACCOUNT_POOL_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * 判断账户池 id / 映射键是否可安全写入普通对象。
 * @param key 原始键
 * @returns 去空白后非空且非原型键时返回 true
 */
export function isSafeAccountPoolKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed !== '' && !UNSAFE_ACCOUNT_POOL_KEYS.has(trimmed);
}

/**
 * 归一化子代理名称（仅用于匹配，不改变用于展示的原值）。
 * @param name 原始子代理名称
 * @returns 归一化匹配键
 */
export function normalizeAccountPoolAgentName(name: string): string {
  return name.normalize('NFC').trim().toLowerCase().replace(/\s+/g, '_');
}

/**
 * 在子代理映射中按归一化键查找池 id（保留配置中的原始名称用于展示）。
 * @param mappings 子代理名到池 id 的映射
 * @param name 待查找的子代理名
 * @returns 命中的池 id；未命中返回 undefined
 */
export function findAccountPoolMapping(
  mappings: Readonly<Record<string, string>> | undefined,
  name: string,
): string | undefined {
  if (!mappings) {
    return undefined;
  }
  const key = normalizeAccountPoolAgentName(name);
  if (!key) {
    return undefined;
  }
  for (const [mappedName, poolId] of Object.entries(mappings)) {
    if (normalizeAccountPoolAgentName(mappedName) === key) {
      return poolId;
    }
  }
  return undefined;
}
