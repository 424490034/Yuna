// info 旧 electron-store 存储读取器
// info 为 AgentSessionStoreMigrator 提供生产读取入口：
// info 消息 JSON（agent-session-messages）、resumeToken（agent-session-resume-tokens）、迁移标记
// info 旧 JSON 保留一个版本周期，本读取器只读不写

import Store from 'electron-store';
import type { AgentSessionStoreMigratorDeps } from './AgentSessionStoreMigrator';
import type { AgentSessionMessageEntity } from './AgentSessionMessageBackend';

// info 旧消息存储 schema（与 AgentSessionMessageBackend 内部结构一致）
interface LegacyMessageStoreSchema {
  // info sessionId → 消息列表
  messages: Record<string, AgentSessionMessageEntity[]>;
}

// info 旧 resumeToken 存储 schema
interface LegacyResumeTokenStoreSchema {
  // info sessionId → token
  tokens: Record<string, string>;
}

// info 迁移标记存储 schema（独立 electron-store 文件）
interface MigrationFlagStoreSchema {
  // info 标记键 → 是否已迁移
  flags: Record<string, boolean>;
}

// info 构造迁移器生产依赖（直读旧 electron-store 文件）
export function readLegacyAgentSessionStores(): AgentSessionStoreMigratorDeps {
  // info 旧消息存储实例（只读语义）
  const messageStore = new Store<LegacyMessageStoreSchema>({
    name: 'agent-session-messages',
    defaults: { messages: {} },
  });
  // info 旧 resumeToken 存储实例（只读语义）
  const tokenStore = new Store<LegacyResumeTokenStoreSchema>({
    name: 'agent-session-resume-tokens',
    defaults: { tokens: {} },
  });
  // info 迁移标记存储实例（读写）
  const flagStore = new Store<MigrationFlagStoreSchema>({
    name: 'agent-session-migration-flags',
    defaults: { flags: {} },
  });

  return {
    // info 读取旧消息 JSON 全量
    readJsonStore: () => messageStore.get('messages', {}) ?? {},
    // info 读取指定会话的旧 resumeToken
    readResumeToken: (sessionId: string) => tokenStore.get('tokens', {})[sessionId],
    // info 查询迁移标记
    hasMigrated: (key: string) => flagStore.get('flags', {})[key] ?? false,
    // info 写入迁移标记
    markMigrated: (key: string) => {
      const flags = flagStore.get('flags', {}) ?? {};
      flags[key] = true;
      flagStore.set('flags', flags);
    },
    // info 迁移标记键名
    migrationFlagKey: 'agent-session-json-to-sqlite-v1',
  };
}
