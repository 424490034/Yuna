/**
 * 会话转录索引连接层
 *
 * 口径：
 * - SQLite（node:sqlite）+ FTS5，派生数据，可随时重建；
 * - 按 dbPath 缓存连接，重开前需 closeTranscriptIndex。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { aiLogger } from '../../../logger';
import { TranscriptIndexHandle } from './sessionTranscriptIndexStore';

/** 索引库表结构（WAL + 规范化文本上的 FTS5 + 同步触发器） */
const TRANSCRIPT_INDEX_DDL = `
PRAGMA journal_mode=WAL;
PRAGMA synchronous=NORMAL;
PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS files (
  id INTEGER PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  thread_id TEXT NOT NULL,
  workspace_key TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  indexed INTEGER NOT NULL,
  messages INTEGER NOT NULL,
  header_version INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY,
  file INTEGER NOT NULL,
  role TEXT NOT NULL,
  at INTEGER NOT NULL,
  text TEXT NOT NULL,
  search_text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_file ON messages(file);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
CREATE VIRTUAL TABLE IF NOT EXISTS messages_fts USING fts5(search_text, content='messages', content_rowid='id');
CREATE TRIGGER IF NOT EXISTS messages_ai AFTER INSERT ON messages BEGIN
  INSERT INTO messages_fts(rowid, search_text) VALUES (new.id, new.search_text);
END;
CREATE TRIGGER IF NOT EXISTS messages_ad AFTER DELETE ON messages BEGIN
  INSERT INTO messages_fts(messages_fts, rowid, search_text) VALUES ('delete', old.id, old.search_text);
END;
`;

/** 已打开的连接缓存（按绝对路径） */
const openHandles = new Map<string, TranscriptIndexHandle>();

/** 打开失败的路径（避免重复告警） */
const failedPaths = new Set<string>();

/**
 * 打开索引库（按绝对路径缓存）
 *
 * @param dbPath 索引库路径
 * @returns 句柄；无法打开时返回 undefined
 */
export function openTranscriptIndex(dbPath: string): TranscriptIndexHandle | undefined {
  const resolved = path.resolve(dbPath);
  const cached = openHandles.get(resolved);
  if (cached) {
    return cached;
  }
  if (failedPaths.has(resolved)) {
    return undefined;
  }
  try {
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    const db = new DatabaseSync(resolved);
    db.exec(TRANSCRIPT_INDEX_DDL);
    const handle = new TranscriptIndexHandle(resolved, db);
    openHandles.set(resolved, handle);
    return handle;
  } catch (error) {
    failedPaths.add(resolved);
    aiLogger.warn(`[session-index] 索引库不可用: ${String(error)}`);
    return undefined;
  }
}

/**
 * 关闭索引连接
 *
 * @param dbPath 指定路径；缺省关闭全部并清除失败缓存
 */
export function closeTranscriptIndex(dbPath?: string): void {
  if (dbPath === undefined) {
    for (const handle of openHandles.values()) {
      handle.close();
    }
    openHandles.clear();
    failedPaths.clear();
    return;
  }
  const resolved = path.resolve(dbPath);
  const handle = openHandles.get(resolved);
  if (handle) {
    handle.close();
    openHandles.delete(resolved);
  }
}
