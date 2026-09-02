// info Agent Session 消息存储迁移器
// info 将 electron-store JSON（agent-session-messages + resume-tokens）一次性迁移到
// info SQLite agent_session_message 表（对齐 cherry Sessions 表结构）
// info 语义：幂等（迁移标记）、失败不阻塞启动、原 JSON 保留一个版本周期

import { aiLogger } from '../../../logger';
import { AgentSessionMessageService } from './AgentSessionMessageService';
import { getAgentSessionMessageService } from './AgentSessionSqliteBackend';
import { entityToRecord } from './AgentSessionSqliteBackend';
import type { AgentSessionMessageEntity } from './AgentSessionMessageBackend';

const logger = aiLogger;

// info 迁移器依赖（全部可注入，测试用内存实现）
export interface AgentSessionStoreMigratorDeps {
  // info 目标持久化服务（默认生产单例）
  service?: AgentSessionMessageService;
  // info 读取旧 JSON 存储（sessionId → 消息列表）
  readJsonStore: () => Record<string, AgentSessionMessageEntity[]>;
  // info 读取指定会话的旧 resumeToken
  readResumeToken: (sessionId: string) => string | undefined;
  // info 查询迁移标记
  hasMigrated: (key: string) => boolean;
  // info 写入迁移标记
  markMigrated: (key: string) => void;
  // info 迁移标记键名
  migrationFlagKey: string;
}

// info Agent Session 存储迁移器
export class AgentSessionStoreMigrator {
  // info 持久化服务
  private readonly service: AgentSessionMessageService;
  // info 依赖集合
  private readonly deps: AgentSessionStoreMigratorDeps;

  constructor(deps: AgentSessionStoreMigratorDeps) {
    // info 默认生产 service 单例；测试注入内存实现
    this.service = deps.service ?? getAgentSessionMessageService();
    this.deps = deps;
  }

  // info 执行迁移（幂等：已迁移直接返回；失败不抛出且不写标记以便重试）
  async runMigration(): Promise<void> {
    try {
      // info 已迁移则跳过（二次启动直接返回）
      if (this.deps.hasMigrated(this.deps.migrationFlagKey)) {
        logger.info('[AgentSessionStoreMigrator] 已迁移过，跳过');
        return;
      }

      const jsonStore = this.deps.readJsonStore() ?? {};
      const sessionIds = Object.keys(jsonStore);

      // info 空存储：直接写标记（无需迁移任何数据）
      if (sessionIds.length === 0) {
        this.deps.markMigrated(this.deps.migrationFlagKey);
        logger.info('[AgentSessionStoreMigrator] 旧存储为空，标记完成');
        return;
      }

      let migratedSessions = 0;
      for (const sessionId of sessionIds) {
        const entities = jsonStore[sessionId];
        if (!Array.isArray(entities) || entities.length === 0) continue;

        // info Entity → Record 映射（复用写入侧同一映射，保持 data.parts/stats 结构一致）
        const now = Date.now();
        const records = entities.map((entity, index) =>
          entityToRecord(entity, {
            // info 稳定 ID（sessionId:turnId:序号，同 turn 重放幂等 upsert）
            id: `${sessionId}:${entity.turnId}:${index}`,
            now: now + index,
          }),
        );
        await this.service.saveMessages({ sessionId, messages: records });

        // info resumeToken 迁移：写入会话最新消息行
        const token = this.deps.readResumeToken(sessionId);
        if (token) {
          await this.service.updateLatestMessageToken(sessionId, token);
        }

        migratedSessions++;
      }

      // info 全部成功后写标记（失败会提前抛出，不写标记以便下次重试）
      this.deps.markMigrated(this.deps.migrationFlagKey);
      logger.info('[AgentSessionStoreMigrator] 迁移完成', {
        migratedSessions,
      });
    } catch (error) {
      // info 迁移失败不阻塞启动；不写标记，下次启动自动重试
      logger.warn('[AgentSessionStoreMigrator] 迁移失败（将在下次启动重试）', {
        error,
      });
    }
  }
}
