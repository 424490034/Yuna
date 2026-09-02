// info Agent Session 消息 SQLite 持久化后端（适配器）
// info 实现 PersistenceBackend 接口，内部委托 AgentSessionMessageService（对齐 cherry Sessions 表）
// info 映射规则（Design 3.3）：content→text part、toolCalls→tool part、usage/semanticTimings→stats

import { randomUUID } from 'crypto';
import { aiLogger } from '../../../logger';
import type {
  PersistenceBackend,
  AgentSessionMessageEntity,
} from './AgentSessionMessageBackend';
import {
  AgentSessionMessageService,
  type AgentSessionMessageRecord,
} from './AgentSessionMessageService';

const logger = aiLogger;

// info 默认 ID 生成器（UUID）
function defaultGenerateId(): string {
  return randomUUID();
}

// info AgentSessionMessageEntity → AgentSessionMessageRecord 映射（导出供测试）
// info options 可选：测试单参调用时 ID/时间自动生成
export function entityToRecord(
  entity: AgentSessionMessageEntity,
  options?: {
    // info 消息 ID（确定性注入供测试）
    id: string;
    // info 时间戳（确定性注入供测试）
    now: number;
    // info 附加 timings（saveMessageWithTimings 传入）
    timings?: AgentSessionMessageEntity['semanticTimings'];
  },
): AgentSessionMessageRecord {
  const id = options?.id ?? defaultGenerateId();
  const now = options?.now ?? Date.now();
  // info 构建 parts：content 非空生成 text part，toolCalls 逐个生成 tool part
  const parts: unknown[] = [];
  if (entity.content) {
    parts.push({ type: 'text', text: entity.content });
  }
  for (const call of entity.toolCalls ?? []) {
    parts.push({
      type: 'tool',
      toolName: call.name,
      state: call.result !== undefined ? 'output-available' : 'input-available',
      input: call.input,
      output: call.result,
    });
  }

  // info stats 组装：turnId 常驻（诊断用），usage/timings 有则并入
  const stats: Record<string, unknown> = { turnId: entity.turnId };
  if (entity.usage) stats.usage = entity.usage;
  if (entity.semanticTimings) stats.timings = entity.semanticTimings;
  if (options?.timings) stats.timings = options.timings;
  if (entity.traceId) stats.traceId = entity.traceId;

  return {
    id,
    sessionId: entity.sessionId,
    role: entity.role,
    data: { parts },
    // info 一期全文检索列只写入不建索引
    searchableText: entity.content,
    status: 'success',
    stats: stats as AgentSessionMessageRecord['stats'],
    createdAt: entity.createdAt,
    updatedAt: now,
  };
}

// info SQLite 后端实现（对齐 cherry upsert 语义：同 turn 重持久化 merge 不重复插入）
export class AgentSessionSqliteBackend implements PersistenceBackend {
  // info 持久化服务
  private readonly service: AgentSessionMessageService;
  // info ID 生成器（测试可注入确定性实现）
  private readonly generateId: () => string;
  // info 时间源（测试可注入确定性实现）
  private readonly now: () => number;

  constructor(
    service?: AgentSessionMessageService,
    generateId?: () => string,
    now?: () => number,
  ) {
    // info 默认生产 service 单例（Knex store）；测试注入内存实现
    // info defaultService 声明在模块尾部（const），构造时机在首次 new 时，无 TDZ 问题
    this.service = service ?? defaultService;
    this.generateId = generateId ?? defaultGenerateId;
    this.now = now ?? (() => Date.now());
  }

  // info 保存消息（委托 service upsert，吞错保证不阻塞主流程）
  async saveMessage(message: AgentSessionMessageEntity): Promise<void> {
    try {
      await this.service.saveMessage(
        entityToRecord(message, {
          id: this.generateId(),
          now: this.now(),
        }),
      );
    } catch (error) {
      // info 持久化失败不应影响主流程，记录错误日志
      logger.error('[AgentSessionSqliteBackend] 保存消息失败', {
        sessionId: message.sessionId,
        turnId: message.turnId,
        error,
      });
    }
  }

  // info 保存消息（带语义时间追踪）
  async saveMessageWithTimings(
    message: AgentSessionMessageEntity,
    timings?: AgentSessionMessageEntity['semanticTimings'],
  ): Promise<void> {
    try {
      await this.service.saveMessage(
        entityToRecord(message, {
          id: this.generateId(),
          now: this.now(),
          timings,
        }),
      );
      logger.info('[AgentSessionSqliteBackend] 保存消息', {
        sessionId: message.sessionId,
        turnId: message.turnId,
        role: message.role,
      });
    } catch (error) {
      logger.error('[AgentSessionSqliteBackend] 保存消息失败', {
        sessionId: message.sessionId,
        turnId: message.turnId,
        error,
      });
    }
  }
}

// info 生产 service 单例（模块级，Knex 实现，全后端实例共享）
const defaultService = new AgentSessionMessageService();

// info 获取生产 AgentSessionMessageService 单例
// info 供 resumeToken 读写与 boot reconcile 等非后端场景复用同一 service
export function getAgentSessionMessageService(): AgentSessionMessageService {
  return defaultService;
}
