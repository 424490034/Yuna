/**
 * 会话转录索引公共类型
 *
 * 口径：索引派生自会话 JSONL 文件，可随时重建；只收录 user/assistant 文本。
 */

import type { Fts5Probe } from './sessionTranscriptIndexFts';

/** 归档检索复合索引名（(threadId, at) 查询路径） */
export const TRANSCRIPT_ARCHIVE_INDEX_NAME = 'idx_messages_thread_at';

/** 归档索引 schema 版本键（迁移/回滚共用） */
export const TRANSCRIPT_ARCHIVE_INDEX_META_KEY = 'archive_index_v';

/** 归档索引 schema 版本 */
export const TRANSCRIPT_ARCHIVE_INDEX_VERSION = 1;

/** 索引收录的消息角色 */
export type TranscriptRole = 'user' | 'assistant';

/** 一次同步的结论 */
export type TranscriptSyncOutcome = 'synced' | 'busy' | 'unavailable';

/** 同步入参 */
export interface TranscriptSyncOptions {
  /** 会话存储根（`<root>/<workspaceKey>/<threadId>.jsonl`） */
  sessionsRoot: string;
  /** 索引库路径；缺省按 {@link defaultTranscriptIndexDbPath} 推导 */
  dbPath?: string;
  /** 可选 FTS5 能力探测器（测试或宿主可注入） */
  ftsProbe?: Fts5Probe;
}

/** 一次同步的结果 */
export interface TranscriptSyncResult {
  /** 同步结论 */
  outcome: TranscriptSyncOutcome;
  /** 有新消息写入的会话文件数 */
  files: number;
  /** 新增的可检索消息数 */
  messages: number;
}

/** 一次显式修复的入参 */
export interface TranscriptRepairOptions extends TranscriptSyncOptions {
  /** 是否在修复后压缩数据库，默认 true */
  compact?: boolean;
}

/** 一次显式修复的结论 */
export interface TranscriptRepairResult {
  /** 修复结论 */
  outcome: 'repaired' | 'busy' | 'unavailable';
  /** 同步新增的会话文件数 */
  files: number;
  /** 同步新增的消息数 */
  messages: number;
  /** 因偏移非法而重置重建的会话数 */
  resetFiles: number;
  /** 清理的孤立消息数 */
  orphanMessages: number;
  /** 是否重建了 FTS 索引 */
  ftsRebuilt: boolean;
  /** 是否完成压缩 */
  compacted: boolean;
  /** 隔离的损坏库备份路径 */
  quarantined?: string;
}

/** 索引中的会话文件行 */
export interface IndexedTranscriptFile {
  /** 自增主键 */
  id: number;
  /** 会话文件绝对路径 */
  path: string;
  /** 会话线程 id */
  threadId: string;
  /** 工作区键 */
  workspaceKey: string;
  /** 会话标题 */
  title: string;
  /** 创建时间（毫秒） */
  createdAt: number;
  /** 最近修改时间（毫秒） */
  updatedAt: number;
  /** 已索引到的字节偏移 */
  indexed: number;
  /** 已索引的消息记录数（含全部角色） */
  messages: number;
  /** 会话文件 header 版本 */
  headerVersion: number;
}

/** 索引命中的一条消息 */
export interface TranscriptMessageHit {
  /** 会话线程 id */
  sessionId: string;
  /** 消息角色 */
  role: TranscriptRole;
  /** 消息时间戳（毫秒） */
  at: number;
  /** 消息原文 */
  text: string;
}
