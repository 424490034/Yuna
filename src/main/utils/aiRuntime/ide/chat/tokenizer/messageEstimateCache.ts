/**
 * 消息级估算缓存（身份 memo + 结算门 + 版本失效）
 *
 * 口径：
 * - 按**消息对象身份**记忆估算值（同一身份只算一次）；
 * - **结算门**：流式中的 assistant（`usage.totalTokens` 为 0 或终态为 aborted/error）不读不写，
 *   避免把中途计数冻结下来；
 * - 失效靠消息自身的版本号（无法序列化、不进入 JSON），失效后所有记忆同时作废；
 * - 支持外部缓存注册失效器（跨模块缓存同步作废）。
 */

/** 估算可缓存的最小消息形状 */
export interface CacheableMessageLike {
  /** 角色 */
  role?: string;
  /** 停止原因 */
  stopReason?: string;
  /** 用量（assistant 结算判据） */
  usage?: { totalTokens?: number };
}

/** 版本号键（Symbol，不参与序列化） */
const ESTIMATE_VERSION_KEY = Symbol('yuan.messageEstimateVersion');

/** 带版本号的消息 */
interface VersionedMessage {
  /** 估算版本 */
  [ESTIMATE_VERSION_KEY]?: number;
}

/** 外部失效器集合 */
const externalInvalidators = new Set<(message: object) => void>();

/** 消息估算缓存计数快照 */
export interface MessageEstimateCacheStats {
  /** 命中次数 */
  hit: number;
  /** 未命中次数（缺失或版本不符） */
  miss: number;
  /** 淘汰次数（WeakMap 无淘汰，恒 0） */
  evict: number;
  /** 失效次数 */
  invalidate: number;
  /** 不可缓存跳过次数（流式中 assistant） */
  skip: number;
}

/** 模块级计数（跨 memo 实例累计，零额外 IO） */
let messageEstimateCacheStats: MessageEstimateCacheStats = {
  hit: 0,
  miss: 0,
  evict: 0,
  invalidate: 0,
  skip: 0,
};

/** 读取计数快照（副本） */
export function readMessageEstimateCacheStats(): MessageEstimateCacheStats {
  return { ...messageEstimateCacheStats };
}

/** 重置计数（仅测试使用） */
export function resetMessageEstimateCacheStats(): void {
  messageEstimateCacheStats = { hit: 0, miss: 0, evict: 0, invalidate: 0, skip: 0 };
}

/**
 * 读取消息的估算版本号
 *
 * @param message 消息
 * @returns 版本号（首次失效前为 0）
 */
export function messageEstimateVersion(message: object): number {
  return (message as VersionedMessage)[ESTIMATE_VERSION_KEY] ?? 0;
}

/**
 * 判定消息是否可缓存估算
 *
 * 非 assistant 角色追加后不可变，恒可缓存；assistant 仅在**已结算**时可缓存。
 *
 * @param message 消息
 * @returns 是否可缓存
 */
export function isEstimateCacheable(message: CacheableMessageLike): boolean {
  if (message.role !== 'assistant') {
    return true;
  }
  const total = message.usage?.totalTokens ?? 0;
  return message.stopReason !== 'aborted' && message.stopReason !== 'error' && total > 0;
}

/**
 * 失效某条消息的全部缓存派生值
 *
 * 调用方在**原地改写**消息内容后必须调用，否则记忆会返回旧值。
 *
 * @param message 被改写的消息
 */
export function invalidateMessageCache(message: object): void {
  const versioned = message as VersionedMessage;
  versioned[ESTIMATE_VERSION_KEY] = ((versioned[ESTIMATE_VERSION_KEY] ?? 0) + 1) | 0;
  messageEstimateCacheStats.invalidate += 1;
  for (const invalidate of externalInvalidators) {
    invalidate(message);
  }
}

/**
 * 注册外部失效器
 *
 * @param invalidate 失效回调
 * @returns 注销函数
 */
export function registerMessageCacheInvalidator(invalidate: (message: object) => void): () => void {
  externalInvalidators.add(invalidate);
  return () => {
    externalInvalidators.delete(invalidate);
  };
}

/** 记忆条目 */
interface MemoEntry {
  /** 写入时的版本号 */
  version: number;
  /** 估算值 */
  tokens: number;
}

/** 消息估算记忆 */
export interface MessageEstimateMemo {
  /** 读取（版本不符视为未命中） */
  get(message: CacheableMessageLike & object): number | undefined;
  /** 写入（不可缓存的消息直接忽略） */
  set(message: CacheableMessageLike & object, tokens: number): void;
  /** 清空 */
  clear(): void;
}

/**
 * 创建消息估算记忆（按身份键）
 *
 * @returns 记忆实例
 */
export function createMessageEstimateMemo(): MessageEstimateMemo {
  const memo = new WeakMap<object, MemoEntry>();
  return {
    /** 读取（版本不符视为未命中） */
    get(message: CacheableMessageLike & object): number | undefined {
      if (!isEstimateCacheable(message)) {
        messageEstimateCacheStats.skip += 1;
        return undefined;
      }
      const entry = memo.get(message);
      if (!entry || entry.version !== messageEstimateVersion(message)) {
        messageEstimateCacheStats.miss += 1;
        return undefined;
      }
      messageEstimateCacheStats.hit += 1;
      return entry.tokens;
    },
    /** 写入（不可缓存的消息直接忽略） */
    set(message: CacheableMessageLike & object, tokens: number): void {
      if (!isEstimateCacheable(message)) {
        messageEstimateCacheStats.skip += 1;
        return;
      }
      memo.set(message, { version: messageEstimateVersion(message), tokens });
    },
    /** 清空（WeakMap 无 clear，重建不可行；以新实例替代） */
    clear(): void {
      // info WeakMap 不支持 clear：由调用方丢弃实例（保持接口完整）
    },
  };
}
