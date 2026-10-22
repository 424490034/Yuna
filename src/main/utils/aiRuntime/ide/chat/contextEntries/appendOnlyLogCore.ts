/**
 * 追加式上下文日志
 *
 * 目的：跨轮复用「已发送消息」的字节前缀，只追加新增尾部，使提供方前缀缓存
 * 命中率最大化；发生原地改写（裁剪 / 去图 / 重排）时只回退到「最长字节稳定前缀」，
 * 不整段重发。
 *
 * 实现要点：
 * - 每条消息按**身份 + 版本**计算摘要（版本变化即重算，避免改写后仍用旧摘要）；
 * - 同步时求新旧摘要序列的**最长公共前缀**，只保留该前缀并追加差异尾部；
 * - 返回本次是否回退、追加与丢弃数量，供调用方观测。
 */
import { messageEstimateVersion } from '../tokenizer/messageEstimateCache';

/** 同步结论 */
export interface AppendOnlySyncResult {
  /** 从第几条开始回退重写（等于公共前缀长度） */
  rewroteFrom: number;
  /** 追加条目数 */
  appended: number;
  /** 丢弃条目数 */
  dropped: number;
  /** 同步后总条目数 */
  total: number;
  /** 是否保持了稳定前缀（回退发生在尾部或未回退） */
  prefixPreserved: boolean;
}

/** 摘要缓存条目 */
interface DigestMemo {
  /** 消息版本 */
  version: number;
  /** 摘要 */
  digest: string;
}

/** 默认摘要（角色 + 正文的稳定序列化） */
function defaultDigest(message: unknown): string {
  try {
    return JSON.stringify(message) ?? '';
  } catch {
    return '';
  }
}

/**
 * 追加式上下文日志
 */
export class AppendOnlyLog {
  /** 已写入的摘要序列 */
  #digests: string[] = [];
  /** 摘要记忆（按消息身份 + 版本） */
  #memo = new WeakMap<object, DigestMemo>();
  /** 摘要函数 */
  #digestOf: (message: unknown) => string;

  /**
   * @param digestOf 摘要函数（缺省用稳定 JSON 序列化）
   */
  constructor(digestOf: (message: unknown) => string = defaultDigest) {
    this.#digestOf = digestOf;
  }

  /** 当前已写入的摘要（只读） */
  read(): readonly string[] {
    return this.#digests;
  }

  /** 清空日志 */
  reset(): void {
    this.#digests = [];
  }

  /** 计算单条消息摘要（身份 + 版本命中则复用） */
  #digest(message: unknown): string {
    if (message && typeof message === 'object') {
      const key = message as object;
      const version = messageEstimateVersion(key);
      const cached = this.#memo.get(key);
      if (cached && cached.version === version) {
        return cached.digest;
      }
      const digest = this.#digestOf(message);
      this.#memo.set(key, { version, digest });
      return digest;
    }
    return this.#digestOf(message);
  }

  /**
   * 同步到最新消息序列
   *
   * @param messages 最新消息序列
   * @returns 同步结论
   */
  sync(messages: readonly unknown[]): AppendOnlySyncResult {
    const next = messages.map((message) => this.#digest(message));
    const previous = this.#digests;
    let prefix = 0;
    const limit = Math.min(previous.length, next.length);
    while (prefix < limit && previous[prefix] === next[prefix]) {
      prefix += 1;
    }
    const dropped = previous.length - prefix;
    const appended = next.length - prefix;
    this.#digests = next;
    return {
      rewroteFrom: prefix,
      appended,
      dropped,
      total: next.length,
      prefixPreserved: dropped === 0,
    };
  }
}
