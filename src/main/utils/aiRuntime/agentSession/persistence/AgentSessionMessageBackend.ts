// info Agent Session 消息持久化后端
// info 提供 PersistenceBackend 接口和 AgentSessionMessageBackend 实现
// info 用于将 assistant 消息实时保存到数据库

import Store from 'electron-store';
import { aiLogger } from '../../../logger';

const logger = aiLogger;

// info 持久化后端接口
// info 定义消息持久化操作的抽象方法
export interface PersistenceBackend {
  /** 保存消息 */
  saveMessage(message: AgentSessionMessageEntity): Promise<void>;
}

// info Agent Session 消息实体
// info 包含消息的完整元数据，用于持久化存储
export interface AgentSessionMessageEntity {
  /** 会话 ID */
  sessionId: string;
  /** 主题 ID */
  topicId: string;
  /** 轮次 ID */
  turnId: string;
  /** 角色：user / assistant / tool */
  role: 'user' | 'assistant' | 'tool';
  /** 消息内容 */
  content: string;
  /** 容器级 trace ID（用于关联 trace span） */
  traceId?: string;
  /** 工具调用信息 */
  toolCalls?: Array<{ name: string; input: string; result?: string }>;
  /** Token 用量 */
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
    cacheCreationInputTokens?: number;
    cacheReadInputTokens?: number;
  };
  /** 语义时间追踪 */
  semanticTimings?: {
    firstTextAt?: number;       // 首次文本输出时间戳
    reasoningStartedAt?: number; // 推理开始时间戳
    reasoningEndedAt?: number;   // 推理结束时间戳
    toolCallStartedAt?: number;  // 工具调用开始时间戳
    toolCallEndedAt?: number;    // 工具调用结束时间戳
    streamingStartedAt?: number; // 流式开始时间戳
    streamingEndedAt?: number;   // 流式结束时间戳
  };
  /** 创建时间戳 */
  createdAt: number;
}

// info resumeToken 持久化存储结构
// info 键为 sessionId，值为最近一次 SDK session_id
interface ResumeTokenStoreSchema {
  // info resumeToken 映射表
  tokens: Record<string, string>;
}

// info resumeToken 持久化存储单例
// info 使用 electron-store 跨进程生命周期持久化（进程重启后仍可恢复）
// info 同时维护内存 Map 作为读缓存，避免频繁 IPC/磁盘读取
class ResumeTokenPersistence {
  // info 单例实例
  private static instance: ResumeTokenPersistence;
  // info electron-store 实例（进程级单例，自动持久化到磁盘）
  private readonly store: Store<ResumeTokenStoreSchema>;
  // info 内存缓存层（读时优先命中缓存，未命中查询持久化）
  private readonly cache = new Map<string, string>();

  private constructor() {
    this.store = new Store<ResumeTokenStoreSchema>({
      name: 'agent-session-resume-tokens',
      defaults: { tokens: {} },
    });
    // info 启动时将持久化数据加载到内存缓存
    // info 防御 undefined/null（兼容测试 mock 或异常的持久化数据）
    const persisted = this.store.get('tokens', {}) ?? {};
    for (const [sessionId, token] of Object.entries(persisted)) {
      if (typeof token === 'string') {
        this.cache.set(sessionId, token);
      }
    }
  }

  // info 获取单例实例
  static getInstance(): ResumeTokenPersistence {
    if (!ResumeTokenPersistence.instance) {
      ResumeTokenPersistence.instance = new ResumeTokenPersistence();
    }
    return ResumeTokenPersistence.instance;
  }

  // info 保存 resumeToken（同步写缓存 + 异步落盘）
  set(sessionId: string, token: string): void {
    this.cache.set(sessionId, token);
    this.persistToStore();
  }

  // info 获取指定会话的 resumeToken（优先命中缓存）
  get(sessionId: string): string | undefined {
    if (this.cache.has(sessionId)) {
      return this.cache.get(sessionId);
    }
    // info 缓存未命中时回查持久化存储
    const persisted = this.store.get('tokens', {}) ?? {};
    const token = persisted[sessionId];
    if (typeof token === 'string') {
      this.cache.set(sessionId, token);
      return token;
    }
    return undefined;
  }

  // info 清除指定会话的 resumeToken（同步删缓存 + 异步落盘）
  delete(sessionId: string): void {
    const persisted = this.store.get('tokens', {}) ?? {};
    if (this.cache.delete(sessionId) || persisted[sessionId] !== undefined) {
      this.persistToStore();
    }
  }

  // info 将内存缓存同步到持久化存储
  // info 使用对象展开避免引用污染
  private persistToStore(): void {
    const snapshot: Record<string, string> = {};
    for (const [sessionId, token] of this.cache.entries()) {
      snapshot[sessionId] = token;
    }
    this.store.set('tokens', snapshot);
  }
}

// info 模块级 resumeToken 持久化存储（单例）
// info 跨进程生命周期保持（进程重启后仍可恢复）
// info 键为 sessionId，值为最近一次 SDK session_id
const resumeTokenStore = ResumeTokenPersistence.getInstance();

// info 保存 resumeToken 到持久化存储
// info 在 handleRuntimeEvent 收到 resume-token 事件时调用
export function saveRuntimeResumeToken(sessionId: string, token: string): void {
  resumeTokenStore.set(sessionId, token);
}

// info 获取指定会话的最近 resumeToken
// info 在 hydrateResumeToken 中调用，用于冷启动恢复
// info 返回 undefined 表示无历史 token（全新会话）
export function getLastRuntimeResumeToken(sessionId: string): string | undefined {
  return resumeTokenStore.get(sessionId);
}

// info 清除指定会话的 resumeToken
// info 在 closeSession 时调用，防止过期 token 干扰
export function clearRuntimeResumeToken(sessionId: string): void {
  resumeTokenStore.delete(sessionId);
}

// info 重置 resumeToken 持久化存储（仅供测试使用）
// info 清空内存缓存并重置持久化数据
export function __resetResumeTokenStoreForTesting(): void {
  const persistence = ResumeTokenPersistence.getInstance();
  // info 通过反复 delete 清空缓存
  const allKeys = Array.from(
    (persistence as unknown as { cache: Map<string, string> }).cache.keys(),
  );
  for (const key of allKeys) {
    (persistence as unknown as { cache: Map<string, string> }).cache.delete(key);
  }
  // info 重置底层 store
  (
    persistence as unknown as {
      store: { set: (key: string, value: Record<string, string>) => void };
    }
  ).store.set('tokens', {});
}

// info Agent Session 消息持久化存储结构
// info 键为 sessionId，值为该会话的消息列表（按保存顺序追加）
interface AgentSessionMessageStoreSchema {
  // info sessionId -> 消息列表
  messages: Record<string, AgentSessionMessageEntity[]>;
}

// info Agent Session 消息持久化存储单例
// info 使用 electron-store 跨进程生命周期持久化（进程重启后消息仍可恢复）
// info 同时维护内存 Map 作为读写缓存，避免频繁磁盘读写
class AgentSessionMessagePersistence {
  // info 单例实例
  private static instance: AgentSessionMessagePersistence;
  // info electron-store 实例（进程级单例，自动持久化到磁盘）
  private readonly store: Store<AgentSessionMessageStoreSchema>;
  // info 内存缓存层（读时优先命中缓存，未命中查询持久化）
  private readonly cache = new Map<string, AgentSessionMessageEntity[]>();

  private constructor() {
    this.store = new Store<AgentSessionMessageStoreSchema>({
      name: 'agent-session-messages',
      defaults: { messages: {} },
    });
    // info 启动时将持久化数据加载到内存缓存
    // info 防御 undefined/null（兼容测试 mock 或异常的持久化数据）
    const persisted = this.store.get('messages', {}) ?? {};
    for (const [sessionId, list] of Object.entries(persisted)) {
      if (Array.isArray(list)) {
        this.cache.set(sessionId, list);
      }
    }
  }

  // info 获取单例实例
  static getInstance(): AgentSessionMessagePersistence {
    if (!AgentSessionMessagePersistence.instance) {
      AgentSessionMessagePersistence.instance = new AgentSessionMessagePersistence();
    }
    return AgentSessionMessagePersistence.instance;
  }

  // info 追加保存消息（同步写缓存 + 落盘）
  save(entity: AgentSessionMessageEntity): void {
    const list = this.cache.get(entity.sessionId) ?? [];
    list.push(entity);
    this.cache.set(entity.sessionId, list);
    this.persistToStore();
  }

  // info 获取指定会话的消息列表（按保存顺序，优先命中缓存）
  get(sessionId: string): AgentSessionMessageEntity[] {
    if (this.cache.has(sessionId)) {
      return [...(this.cache.get(sessionId) ?? [])];
    }
    // info 缓存未命中时回查持久化存储
    const persisted = this.store.get('messages', {}) ?? {};
    const list = persisted[sessionId];
    if (Array.isArray(list)) {
      this.cache.set(sessionId, list);
      return [...list];
    }
    return [];
  }

  // info 清除指定会话的消息（同步删缓存 + 落盘）
  clear(sessionId: string): void {
    const persisted = this.store.get('messages', {}) ?? {};
    if (this.cache.delete(sessionId) || persisted[sessionId] !== undefined) {
      this.persistToStore();
    }
  }

  // info 将内存缓存同步到持久化存储
  // info 使用数组复制避免引用污染
  private persistToStore(): void {
    const snapshot: Record<string, AgentSessionMessageEntity[]> = {};
    for (const [sessionId, list] of this.cache.entries()) {
      snapshot[sessionId] = [...list];
    }
    this.store.set('messages', snapshot);
  }

  // info 重置全部消息存储（仅供测试使用）
  __resetForTesting(): void {
    this.cache.clear();
    this.store.set('messages', {});
  }
}

// info 模块级 Agent Session 消息持久化存储（单例）
// info 跨进程生命周期保持（进程重启后消息仍可恢复）
const agentSessionMessageStore = AgentSessionMessagePersistence.getInstance();

// info 保存一条会话消息到持久化存储
// info 在 AgentSessionMessageBackend.saveMessage 中调用
export function saveAgentSessionMessage(entity: AgentSessionMessageEntity): void {
  agentSessionMessageStore.save(entity);
}

// info 获取指定会话的全部消息
// info 返回空数组表示该会话暂无持久化消息
export function getSessionMessages(sessionId: string): AgentSessionMessageEntity[] {
  return agentSessionMessageStore.get(sessionId);
}

// info 清除指定会话的全部消息
export function clearSessionMessages(sessionId: string): void {
  agentSessionMessageStore.clear(sessionId);
}

// info 重置 Agent Session 消息持久化存储（仅供测试使用）
export function __resetAgentSessionMessageStoreForTesting(): void {
  agentSessionMessageStore.__resetForTesting();
}

// info Agent Session 消息持久化后端实现
// info 基于 electron-store 真实落库，消息保存后进程重启仍可恢复
export class AgentSessionMessageBackend implements PersistenceBackend {
  /**
   * 保存消息到持久化存储
   * @param message - 消息实体
   */
  async saveMessage(message: AgentSessionMessageEntity): Promise<void> {
    try {
      saveAgentSessionMessage(message);
      logger.info('[AgentSessionMessageBackend] 保存消息', {
        sessionId: message.sessionId,
        topicId: message.topicId,
        turnId: message.turnId,
        role: message.role,
        contentLength: message.content.length,
      });
    } catch (error) {
      // info 持久化失败不应影响主流程，记录错误日志
      logger.error('[AgentSessionMessageBackend] 保存消息失败', {
        sessionId: message.sessionId,
        turnId: message.turnId,
        error,
      });
    }
  }

  /**
   * 保存消息（带语义时间追踪）
   * @param message - 消息实体
   * @param timings - 语义时间数据
   */
  async saveMessageWithTimings(
    message: AgentSessionMessageEntity,
    timings?: AgentSessionMessageEntity['semanticTimings'],
  ): Promise<void> {
    const entity = timings ? { ...message, semanticTimings: timings } : message;
    return this.saveMessage(entity);
  }
}