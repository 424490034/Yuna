// info 会话持久化模块 — 公共导出
export type {
  SessionMeta,
  Session,
  Topic,
  TopicStatus,
  TopicPermissions,
  PersistentMessage,
  PersistentMessagePart,
  MessageStatus,
  MessagePart,
  MessageFilePart,
} from './types';

export type { PersistenceBackend } from './PersistenceBackend';
import { MemoryBackend } from './MemoryBackend';
import { SqliteBackend } from './SqliteBackend';
export { MemoryBackend, SqliteBackend };
export { PersistenceListener } from './PersistenceListener';

// info MemoryBackend 单例（进程内共享）
let memoryBackendInstance: MemoryBackend | null = null;

/** 获取 MemoryBackend 单例 */
export function getMemoryBackend(): MemoryBackend {
  if (!memoryBackendInstance) {
    memoryBackendInstance = new MemoryBackend();
  }
  return memoryBackendInstance;
}

/** 重置 MemoryBackend 单例（仅测试用） */
export function resetMemoryBackend(): void {
  memoryBackendInstance = null;
}

// info SqliteBackend 单例（进程内共享，所有 FeatureAgent 共用同一实例）
// info A10: 从 TerminalAiAgent.ts 迁移到 session 模块，供 main.ts boot 时 reconcile 使用
let sqliteBackendInstance: SqliteBackend | null = null;

/** 获取 SqliteBackend 单例 */
export function getSqliteBackend(): SqliteBackend {
  if (!sqliteBackendInstance) {
    sqliteBackendInstance = new SqliteBackend();
  }
  return sqliteBackendInstance;
}

/** 重置 SqliteBackend 单例（仅测试用） */
export function resetSqliteBackend(): void {
  sqliteBackendInstance = null;
}
