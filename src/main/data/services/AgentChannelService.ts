import { and, eq, inArray } from 'drizzle-orm';

import { getDb, withWriteTx } from '../db/index';
import {
  agentChannelTable,
  agentChannelTaskTable,
  type AgentChannelRow,
  type InsertAgentChannelRow,
} from '../db/schemas/agentChannel';

// info 公开的渠道实体类型
export type ChannelEntity = AgentChannelRow;

// info 创建渠道输入
export interface CreateChannelInput {
  type: string;
  name: string;
  config: Record<string, unknown>;
  agentId?: string;
  sessionId?: string;
  workspace?: Record<string, unknown>;
  isActive?: boolean;
  activeChatIds?: string[];
  permissionMode?: string;
}

// info 渠道列表过滤条件
export interface ChannelListFilters {
  agentId?: string;
  type?: string;
}

/**
 * AgentChannelService — 渠道数据 CRUD 服务
 *
 * 职责：
 * - 提供渠道配置的增删改查
 * - 管理渠道与任务的订阅关系
 * - 所有操作直接写入 SQLite（Drizzle ORM）
 */
class AgentChannelService {
  // ──────────────── 渠道 CRUD ────────────────

  /** 创建渠道 */
  createChannel(data: CreateChannelInput): AgentChannelRow {
    const db = getDb();
    const insertData: InsertAgentChannelRow = {
      type: data.type,
      name: data.name,
      config: data.config,
      agentId: data.agentId,
      sessionId: data.sessionId,
      workspace: data.workspace ?? {},
      isActive: data.isActive ?? true,
      activeChatIds: data.activeChatIds ?? [],
      permissionMode: data.permissionMode,
    };
    const result = db.insert(agentChannelTable).values(insertData).returning().all();
    if (!result[0]) {
      throw new Error('创建渠道失败：数据库插入未返回数据');
    }
    return result[0];
  }

  /** 根据 ID 获取渠道 */
  getChannel(id: string): AgentChannelRow | undefined {
    const db = getDb();
    const result = db.select().from(agentChannelTable).where(eq(agentChannelTable.id, id)).limit(1).all();
    return result[0];
  }

  /** 查询渠道列表 */
  listChannels(filters?: ChannelListFilters): AgentChannelRow[] {
    const db = getDb();
    const conditions: ReturnType<typeof eq>[] = [];

    if (filters?.agentId) {
      conditions.push(eq(agentChannelTable.agentId, filters.agentId));
    }
    if (filters?.type) {
      conditions.push(eq(agentChannelTable.type, filters.type));
    }

    const query = db.select().from(agentChannelTable);

    if (conditions.length > 0) {
      query.where(and(...conditions));
    }

    return query.all();
  }

  /** 更新渠道 */
  updateChannel(
    id: string,
    updates: Partial<Omit<AgentChannelRow, 'id' | 'createdAt'>>,
  ): AgentChannelRow | undefined {
    const db = getDb();
    const result = db
      .update(agentChannelTable)
      .set(updates)
      .where(eq(agentChannelTable.id, id))
      .returning()
      .all();
    return result[0];
  }

  /** 删除渠道 */
  deleteChannel(id: string): AgentChannelRow | undefined {
    const db = getDb();
    const result = db
      .delete(agentChannelTable)
      .where(eq(agentChannelTable.id, id))
      .returning()
      .all();
    return result[0];
  }

  // ──────────────── 任务订阅 ────────────────

  /** 订阅任务 */
  subscribeToTask(channelId: string, taskId: string): void {
    const db = getDb();
    db.insert(agentChannelTaskTable)
      .values({ channelId, taskId })
      .onConflictDoNothing()
      .run();
  }

  /** 取消订阅任务 */
  unsubscribeFromTask(channelId: string, taskId: string): void {
    const db = getDb();
    db.delete(agentChannelTaskTable)
      .where(
        and(
          eq(agentChannelTaskTable.channelId, channelId),
          eq(agentChannelTaskTable.taskId, taskId),
        ),
      )
      .run();
  }

  /** 替换任务订阅列表（全量替换） */
  replaceTaskSubscriptions(channelId: string, taskIds: string[]): void {
    withWriteTx((tx) => {
      // info 删除旧订阅
      tx.delete(agentChannelTaskTable)
        .where(eq(agentChannelTaskTable.channelId, channelId))
        .run();

      // info 插入新订阅
      if (taskIds.length > 0) {
        tx.insert(agentChannelTaskTable)
          .values(taskIds.map((taskId) => ({ channelId, taskId })))
          .run();
      }
    });
  }

  /** 获取订阅了指定任务的所有渠道 */
  getSubscribedChannels(taskId: string): AgentChannelRow[] {
    const db = getDb();
    const subs = db
      .select({ channelId: agentChannelTaskTable.channelId })
      .from(agentChannelTaskTable)
      .where(eq(agentChannelTaskTable.taskId, taskId))
      .all();

    if (subs.length === 0) return [];

    const channelIds = subs.map((s) => s.channelId);
    return db
      .select()
      .from(agentChannelTable)
      .where(inArray(agentChannelTable.id, channelIds))
      .all();
  }

  /** 获取渠道订阅的所有任务 ID */
  getSubscribedTasks(channelId: string): string[] {
    const db = getDb();
    const subs = db
      .select({ taskId: agentChannelTaskTable.taskId })
      .from(agentChannelTaskTable)
      .where(eq(agentChannelTaskTable.channelId, channelId))
      .all();
    return subs.map((s) => s.taskId);
  }
}

export const agentChannelService = new AgentChannelService();