/**
 * usageLedgerCore — 用量入账去重账本（纯内存，无 IO）
 *
 * 口径：
 * - 同一逻辑用量（同一次轮末结算）只允许入账一次，重复声明返回 false；
 * - 键按声明顺序有界保留，超出上限淘汰最旧键，避免长会话无界增长；
 * - 调用方可按维度（线程/用途）各持一本账，互不影响。
 */

/** 账本容量缺省上限（覆盖长会话轮次与子代理轮次，超出淘汰最旧） */
export const DEFAULT_USAGE_LEDGER_MAX_KEYS = 4096;

/** 账本选项 */
export interface UsageLedgerOptions {
  /** 键容量上限（非正数回退缺省值） */
  maxKeys?: number;
}

/** 用量去重账本 */
export interface UsageLedger {
  /**
   * 声明一次用量键
   *
   * @param key 逻辑用量键（空键视为无需去重）
   * @returns 首次声明返回 true；已声明返回 false
   */
  claim(key: string): boolean;
  /** 判定键是否已声明 */
  has(key: string): boolean;
  /** 释放键（入账失败回滚时使用，允许后续重试） */
  release(key: string): void;
  /** 清空全部键（存储重置） */
  clear(): void;
  /** 当前保留键数量 */
  size(): number;
}

/**
 * 创建用量去重账本
 *
 * @param options 容量选项
 * @returns 账本实例
 */
export function createUsageLedger(options?: UsageLedgerOptions): UsageLedger {
  const rawMax = options?.maxKeys;
  const maxKeys =
    typeof rawMax === 'number' && Number.isFinite(rawMax) && rawMax > 0
      ? Math.trunc(rawMax)
      : DEFAULT_USAGE_LEDGER_MAX_KEYS;
  // info Map 保持插入顺序：超限时按最旧键淘汰，保证 O(1) 摊还
  const keys = new Map<string, true>();
  return {
    claim(key) {
      const normalized = typeof key === 'string' ? key.trim() : '';
      if (!normalized) {
        return true;
      }
      if (keys.has(normalized)) {
        return false;
      }
      keys.set(normalized, true);
      while (keys.size > maxKeys) {
        const oldest = keys.keys().next().value;
        if (oldest === undefined) {
          break;
        }
        keys.delete(oldest);
      }
      return true;
    },
    has(key) {
      return keys.has(key);
    },
    release(key) {
      keys.delete(key);
    },
    clear() {
      keys.clear();
    },
    size() {
      return keys.size;
    },
  };
}
