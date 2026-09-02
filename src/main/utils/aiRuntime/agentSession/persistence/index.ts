// info Agent Session 持久化模块导出
// info 提供消息持久化后端接口、SQLite 实现与消息服务

export { AgentSessionMessageBackend } from './AgentSessionMessageBackend';
export type { PersistenceBackend, AgentSessionMessageEntity } from './AgentSessionMessageBackend';
export {
  AgentSessionSqliteBackend,
  entityToRecord,
} from './AgentSessionSqliteBackend';
export {
  AgentSessionMessageService,
  InMemoryAgentSessionMessageStore,
  KnexAgentSessionMessageStore,
} from './AgentSessionMessageService';
export type {
  AgentSessionMessageRecord,
  AgentSessionMessageStore,
  OrphanedMessage,
} from './AgentSessionMessageService';
export { AgentSessionStoreMigrator } from './AgentSessionStoreMigrator';
export type { AgentSessionStoreMigratorDeps } from './AgentSessionStoreMigrator';
export { readLegacyAgentSessionStores } from './legacyStoreReader';
