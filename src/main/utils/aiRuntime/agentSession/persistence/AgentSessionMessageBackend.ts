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

// info Agent Session 消息持久化后端实现
// info 目前使用 TODO 占位实际的数据库存储，通过 aiLogger 记录日志
export class AgentSessionMessageBackend implements PersistenceBackend {
  /**
   * 保存消息到数据库
   * @param message - 消息实体
   */
  async saveMessage(message: AgentSessionMessageEntity): Promise<void> {
    try {
      // TODO: 实现实际的数据库存储逻辑
      // 当前使用日志记录占位，后续接入数据库后替换为真实存储
      logger.info('[AgentSessionMessageBackend] 保存消息', {
        sessionId: message.sessionId,
        topicId: message.topicId,
        turnId: message.turnId,
        role: message.role,
        contentLength: message.content.length,
        hasToolCalls: (message.toolCalls?.length ?? 0) > 0,
        hasUsage: !!message.usage,
        hasSemanticTimings: !!message.semanticTimings,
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
    logger.info('[AgentSessionMessageBackend] 保存消息（带语义时间）', {
      sessionId: message.sessionId,
      turnId: message.turnId,
      role: message.role,
      contentLength: message.content.length,
      timings: timings ? JSON.stringify(timings) : undefined,
    });
    return this.saveMessage(entity);
  }
}