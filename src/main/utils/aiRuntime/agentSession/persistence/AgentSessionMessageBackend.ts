// info Agent Session 消息持久化后端
// info 提供 PersistenceBackend 接口和 AgentSessionMessageBackend 实现
// info 用于将 assistant 消息实时保存到数据库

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