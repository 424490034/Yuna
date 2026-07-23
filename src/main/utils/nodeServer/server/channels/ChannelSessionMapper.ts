import { v4 as uuidv4 } from 'uuid';
import { store } from '../../store/basicsModel';
import type { ChannelSession } from './types';
import { StoreStorageKey } from '../../../../consts';

// info 渠道会话持久化存储 key
const SESSION_STORE_KEY = StoreStorageKey.ChannelSessionMapStore;

// info 渠道会话映射器
// info 维护 channelType + externalChatId → sessionId 的映射
class ChannelSessionMapper {
  // info 最大 Session 数量限制
  private readonly MAX_SESSIONS = 1000;

  // info 内存缓存
  private cache: Map<string, ChannelSession> = new Map();

  // info 并发防护：同一 chat 的并发解析请求合并
  private pendingResolutions = new Map<string, Promise<string>>();

  // info 生成缓存 key
  private cacheKey(channelType: string, externalChatId: string): string {
    return `${channelType}:${externalChatId}`;
  }

  // info 初始化：从持久化存储加载
  async init(): Promise<void> {
    try {
      const stored = store.get<Record<string, ChannelSession>>(SESSION_STORE_KEY);
      if (stored) {
        for (const session of Object.values(stored)) {
          this.cache.set(this.cacheKey(session.channelType, session.externalChatId), session);
        }
      }
    } catch {
      // info 首次启动无缓存，忽略
    }
  }

  // info 持久化到存储
  private persist(): void {
    const data: Record<string, ChannelSession> = {};
    for (const [, session] of this.cache) {
      data[this.cacheKey(session.channelType, session.externalChatId)] = session;
    }
    store.set(SESSION_STORE_KEY, data);
  }

  // info 根据 channelType + externalChatId 获取或创建 sessionId（内部方法，无并发防护）
  private async _resolveOrCreate(channelType: string, externalChatId: string): Promise<string> {
    const key = this.cacheKey(channelType, externalChatId);
    const existing = this.cache.get(key);

    if (existing) {
      // info 更新最后活跃时间
      existing.lastActiveAt = Date.now();
      this.persist();
      return existing.sessionId;
    }

    // info 容量检查：超出限制时淘汰最旧 session
    if (this.cache.size >= this.MAX_SESSIONS) {
      let oldestKey = '';
      let oldestTime = Infinity;
      for (const [k, v] of this.cache) {
        if (v.lastActiveAt < oldestTime) {
          oldestTime = v.lastActiveAt;
          oldestKey = k;
        }
      }
      if (oldestKey) {
        this.cache.delete(oldestKey);
      }
    }

    // info 创建新会话
    const session: ChannelSession = {
      channelType,
      externalChatId,
      sessionId: `${channelType}-${externalChatId}-${uuidv4().slice(0, 8)}`,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };

    this.cache.set(key, session);
    this.persist();
    return session.sessionId;
  }

  // info resolve 带并发防护：同一 chat 的并发解析请求合并返回同一个 Promise
  async resolve(channelType: string, externalChatId: string): Promise<string> {
    const key = this.cacheKey(channelType, externalChatId);

    // info 并发防护：同一 chat 的并发解析请求合并
    const pending = this.pendingResolutions.get(key);
    if (pending) return pending;

    const promise = this._resolveOrCreate(channelType, externalChatId);
    this.pendingResolutions.set(key, promise);
    try {
      return await promise;
    } finally {
      this.pendingResolutions.delete(key);
    }
  }

  // info 显式重置会话
  async reset(channelType: string, externalChatId: string): Promise<string> {
    const key = this.cacheKey(channelType, externalChatId);
    this.cache.delete(key);

    const session: ChannelSession = {
      channelType,
      externalChatId,
      sessionId: `${channelType}-${externalChatId}-${uuidv4().slice(0, 8)}`,
      createdAt: Date.now(),
      lastActiveAt: Date.now(),
    };

    this.cache.set(key, session);
    this.persist();
    return session.sessionId;
  }

  // info 获取会话信息
  async get(channelType: string, externalChatId: string): Promise<ChannelSession | null> {
    const key = this.cacheKey(channelType, externalChatId);
    return this.cache.get(key) || null;
  }

  // info 列出某渠道的所有会话
  listByChannel(channelType: string): ChannelSession[] {
    const result: ChannelSession[] = [];
    for (const [, session] of this.cache) {
      if (session.channelType === channelType) {
        result.push({ ...session });
      }
    }
    return result;
  }

  // info 删除某渠道的所有会话
  deleteByChannel(channelType: string): void {
    for (const [key, session] of this.cache) {
      if (session.channelType === channelType) {
        this.cache.delete(key);
      }
    }
    this.persist();
  }
}

// info 单例导出
export const channelSessionMapper = new ChannelSessionMapper();