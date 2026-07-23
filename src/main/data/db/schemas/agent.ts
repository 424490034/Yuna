import { sql } from 'drizzle-orm';
import { index, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { createUpdateTimestamps, uuidPrimaryKey } from './_columnHelpers';

/**
 * Agent 配置表 — 存储 Agent 的完整配置
 *
 * 对应 cherry-studio 的 agent 表，但简化适配 yuan-platform 架构。
 * 提供 instructions（系统提示词）、model、disabledTools、configuration 等核心字段。
 */
export const agentTable = sqliteTable(
  'agent',
  {
    id: uuidPrimaryKey(),
    name: text().notNull(),
    description: text().notNull().default(''),
    instructions: text().notNull().default(''),
    model: text(),
    planModel: text(),
    smallModel: text(),
    mcps: text({ mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    disabledTools: text({ mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
    configuration: text({ mode: 'json' }).$type<Record<string, unknown>>().notNull().default(sql`'{}'`),
    ...createUpdateTimestamps,
  },
  (t) => [
    index('agent_name_idx').on(t.name),
  ],
);

export type AgentRow = typeof agentTable.$inferSelect;
export type InsertAgentRow = typeof agentTable.$inferInsert;