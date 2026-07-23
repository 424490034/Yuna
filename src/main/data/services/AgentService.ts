import { eq } from 'drizzle-orm';

import { getDb } from '../db/index';
import { agentTable, type AgentRow, type InsertAgentRow } from '../db/schemas/agent';

/**
 * Agent 数据服务 — 提供 Agent 配置的 CRUD 操作
 *
 * 参考：Cherry Studio AgentService (src/main/data/services/AgentService.ts)
 */
class AgentDataService {
  /**
   * 创建 Agent
   */
  createAgent(data: Omit<InsertAgentRow, 'id' | 'createdAt' | 'updatedAt'>): AgentRow {
    const db = getDb();
    // info 默认启用 Plan 模式
    const dataWithDefaults = {
      ...data,
      configuration: {
        ...data.configuration,
        permissionMode: data.configuration?.permissionMode ?? 'plan',
      },
    };
    const result = db.insert(agentTable).values(dataWithDefaults).returning().all();
    if (!result[0]) {
      throw new Error('创建 Agent 失败：数据库插入未返回数据');
    }
    return result[0];
  }

  /**
   * 按 ID 获取 Agent
   */
  getAgent(id: string): AgentRow | undefined {
    const db = getDb();
    const result = db.select().from(agentTable).where(eq(agentTable.id, id)).limit(1).all();
    return result[0];
  }

  /**
   * 查看所有 Agent 列表
   */
  listAgents(): AgentRow[] {
    const db = getDb();
    return db.select().from(agentTable).all();
  }

  /**
   * 更新 Agent
   */
  updateAgent(
    id: string,
    data: Partial<Omit<InsertAgentRow, 'id' | 'createdAt' | 'updatedAt'>>,
  ): AgentRow | undefined {
    const db = getDb();
    const result = db
      .update(agentTable)
      .set(data)
      .where(eq(agentTable.id, id))
      .returning()
      .all();
    return result[0];
  }

  /**
   * 删除 Agent
   */
  deleteAgent(id: string): AgentRow | undefined {
    const db = getDb();
    const result = db
      .delete(agentTable)
      .where(eq(agentTable.id, id))
      .returning()
      .all();
    return result[0];
  }
}

export const agentDataService = new AgentDataService();