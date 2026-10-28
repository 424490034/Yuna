/**
 * ChannelThreadBindingStore — 渠道线程绑定持久化存储
 *
 * 以 channelType:accountId:externalChatId 为 key 维护 thread 绑定，
 * 提供容量 LRU 淘汰、损坏数据兜底、账号级清理与孤儿清理。
 */

import { StoreStorageKey } from '../../../../../consts';
import { store } from '../../../store/basicsModel';
import {
  CHANNEL_THREAD_BINDING_MAX,
  buildChannelThreadBindingKey,
  parseStoredChannelBinding,
  pickLruEvictionKeys,
  type ChannelThreadBinding,
} from './channelThreadCore';

/** 持久化 key */
const STORE_KEY = StoreStorageKey.ChannelThreadBindingStore;

/** 绑定存储后端（便于单测注入内存实现） */
export interface ChannelThreadBindingBackend {
  /** 读取原始持久化值 */
  read(): unknown;
  /** 写入原始持久化值 */
  write(value: unknown): void;
}

/** 存储构造参数 */
export interface ChannelThreadBindingStoreOptions {
  /** 自定义后端 */
  backend?: ChannelThreadBindingBackend;
  /** 容量上限 */
  capacity?: number;
  /** 时钟 */
  now?: () => number;
}

/** 默认 electron-store 后端 */
function createDefaultBackend(): ChannelThreadBindingBackend {
  return {
    read: () => {
      try {
        return store.get<unknown>(STORE_KEY);
      } catch {
        // info 存储不可用时按空数据降级
        return undefined;
      }
    },
    write: (value) => {
      store.set(STORE_KEY, value);
    },
  };
}

/** 渠道线程绑定存储 */
export class ChannelThreadBindingStore {
  /** 内存索引 */
  private readonly bindings = new Map<string, ChannelThreadBinding>();

  /** 持久化后端 */
  private readonly backend: ChannelThreadBindingBackend;

  /** 容量上限 */
  private readonly capacity: number;

  /** 时钟 */
  private readonly now: () => number;

  constructor(options: ChannelThreadBindingStoreOptions = {}) {
    this.backend = options.backend ?? createDefaultBackend();
    this.capacity = Math.max(1, Math.floor(options.capacity ?? CHANNEL_THREAD_BINDING_MAX));
    this.now = options.now ?? Date.now;
    this.load();
  }

  /** 从后端加载并过滤损坏数据 */
  private load(): void {
    let stored: unknown;
    try {
      stored = this.backend.read();
    } catch {
      // info 读取失败按空存储处理
      return;
    }
    if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
      return;
    }
    for (const raw of Object.values(stored as Record<string, unknown>)) {
      const binding = parseStoredChannelBinding(raw);
      if (binding) {
        this.bindings.set(binding.key, binding);
      }
    }
    if (this.evict() > 0) {
      this.persist();
    }
  }

  /** 全量写入后端 */
  private persist(): void {
    const data: Record<string, ChannelThreadBinding> = {};
    for (const [key, binding] of this.bindings) {
      data[key] = binding;
    }
    try {
      this.backend.write(data);
    } catch {
      // info 持久化失败不阻塞内存态
    }
  }

  /** 按容量淘汰最久未活跃绑定，返回淘汰数量 */
  private evict(): number {
    const keys = pickLruEvictionKeys([...this.bindings.values()], this.capacity);
    for (const key of keys) {
      this.bindings.delete(key);
    }
    return keys.length;
  }

  /** 读取指定 key 的绑定 */
  get(key: string): ChannelThreadBinding | null {
    return this.bindings.get(key) ?? null;
  }

  /** 按渠道、账号与会话读取绑定 */
  getByChat(
    channelType: string,
    accountId: string,
    externalChatId: string,
  ): ChannelThreadBinding | null {
    return this.get(
      buildChannelThreadBindingKey(channelType, accountId, externalChatId),
    );
  }

  /** 列出全部绑定（副本） */
  list(): ChannelThreadBinding[] {
    return [...this.bindings.values()].map((binding) => ({ ...binding }));
  }

  /** 写入或更新绑定 */
  upsert(binding: ChannelThreadBinding): ChannelThreadBinding {
    this.bindings.set(binding.key, { ...binding });
    this.evict();
    this.persist();
    return binding;
  }

  /** 刷新绑定活跃时间 */
  touch(key: string, at?: number): boolean {
    const existing = this.bindings.get(key);
    if (!existing) {
      return false;
    }
    this.bindings.set(key, { ...existing, lastActiveAt: at ?? this.now() });
    this.persist();
    return true;
  }

  /** 删除指定 key 的绑定 */
  delete(key: string): boolean {
    const deleted = this.bindings.delete(key);
    if (deleted) {
      this.persist();
    }
    return deleted;
  }

  /** 删除某渠道账号的全部绑定，返回删除数量 */
  deleteByAccount(channelType: string, accountId: string): number {
    const type = channelType.trim().toLowerCase();
    const account = accountId.trim();
    let deleted = 0;
    for (const [key, binding] of this.bindings) {
      if (binding.channelType.toLowerCase() === type && binding.accountId === account) {
        this.bindings.delete(key);
        deleted += 1;
      }
    }
    if (deleted > 0) {
      this.persist();
    }
    return deleted;
  }

  /** 清理线程已不存在的绑定，返回删除数量 */
  pruneOrphans(liveThreadIds: ReadonlySet<string>): number {
    let deleted = 0;
    for (const [key, binding] of this.bindings) {
      if (!liveThreadIds.has(binding.threadId)) {
        this.bindings.delete(key);
        deleted += 1;
      }
    }
    if (deleted > 0) {
      this.persist();
    }
    return deleted;
  }

  /** 当前绑定数量 */
  size(): number {
    return this.bindings.size;
  }
}

/** 默认单例 */
export const channelThreadBindingStore = new ChannelThreadBindingStore();
