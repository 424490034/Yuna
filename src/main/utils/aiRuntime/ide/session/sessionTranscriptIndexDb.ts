/**
 * 会话转录索引连接层
 *
 * 口径：
 * - SQLite（node:sqlite）+ FTS5，派生数据，可随时重建；
 * - 按 dbPath 缓存连接，库文件被替换（含损坏隔离重建）时按文件身份重开；
 * - 损坏库在恢复锁内备份隔离后重建，备份按数量保留，避免无限占盘。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

import { aiLogger } from '../../../logger';
import { tryAcquireTranscriptIndexLock } from './sessionTranscriptIndexLock';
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

/** 库文件及其 WAL/SHM 旁路文件 */
const STORE_SUFFIXES = ['-wal', '-shm', ''] as const;

/** 保留的损坏库备份组数 */
const MAX_CORRUPT_BACKUPS = 3;

/** 已打开的连接缓存（按绝对路径） */
const openHandles = new Map<string, { handle: TranscriptIndexHandle; identity: string | undefined }>();

/** 打开失败的路径（避免重复告警） */
const failedPaths = new Set<string>();

/** 读取库文件身份；文件不存在或不可访问时返回 undefined */
function storeIdentity(dbPath: string): string | undefined {
  try {
    const stat = fs.statSync(dbPath);
    return `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
  } catch {
    return undefined;
  }
}

/** 判断是否为 SQLite 损坏错误（含非数据库文件） */
export function isTranscriptIndexCorruption(error: unknown): boolean {
  if (error === null || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code === 'string' && (code.startsWith('SQLITE_CORRUPT') || code === 'SQLITE_NOTADB')) {
    return true;
  }
  const errcode = (error as { errcode?: unknown }).errcode;
  if (errcode === 11 || errcode === 26) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return /database disk image is malformed|file is not a database|malformed database schema/i.test(message);
}

/** 探测隐藏损坏；quick_check 失败或返回非 ok 视为损坏 */
function probeCorruption(db: DatabaseSync): boolean {
  try {
    const rows = db.prepare('PRAGMA quick_check(1)').all() as unknown as { quick_check?: string }[];
    return rows[0]?.quick_check !== 'ok';
  } catch (error) {
    return isTranscriptIndexCorruption(error);
  }
}

/** 关闭指定路径的缓存连接 */
function closeCachedHandle(resolved: string): void {
  const cached = openHandles.get(resolved);
  if (!cached) {
    return;
  }
  try {
    cached.handle.close();
  } catch {
    // 关闭失败不影响后续隔离重建
  }
  openHandles.delete(resolved);
}

/** 创建连接并初始化表结构；初始化失败时关闭连接后抛出 */
function createHandle(resolved: string): TranscriptIndexHandle {
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  try {
    db.exec(TRANSCRIPT_INDEX_DDL);
    return new TranscriptIndexHandle(resolved, db);
  } catch (error) {
    const corrupted = isTranscriptIndexCorruption(error) || probeCorruption(db);
    try {
      db.close();
    } catch {
      // 关闭失败保留原始错误
    }
    if (corrupted && !isTranscriptIndexCorruption(error)) {
      throw Object.assign(new Error(`session index is corrupt: ${String(error)}`), { code: 'SQLITE_CORRUPT' });
    }
    throw error;
  }
}

/** 清理过旧的损坏库备份，只保留最近若干组 */
function cleanupCorruptBackups(resolved: string): void {
  const dir = path.dirname(resolved);
  const prefix = `${path.basename(resolved)}.corrupt-`;
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.startsWith(prefix));
  } catch {
    return;
  }
  const groups = new Map<string, string[]>();
  for (const name of names) {
    const group = name.replace(/(?:-wal|-shm)$/, '');
    const list = groups.get(group);
    if (list) {
      list.push(name);
    } else {
      groups.set(group, [name]);
    }
  }
  const expired = [...groups.keys()].sort().reverse().slice(MAX_CORRUPT_BACKUPS);
  for (const group of expired) {
    for (const name of groups.get(group) ?? []) {
      try {
        fs.rmSync(path.join(dir, name), { force: true });
      } catch {
        // 备份清理失败留待下次
      }
    }
  }
}

/**
 * 清理过旧的损坏库备份
 *
 * @param dbPath 索引库路径
 */
export function cleanupTranscriptIndexBackups(dbPath: string): void {
  cleanupCorruptBackups(path.resolve(dbPath));
}

/** 备份并删除损坏库文件；返回备份基准路径 */
function quarantineStore(resolved: string): string | undefined {
  const backupPath = `${resolved}.corrupt-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const preserved: string[] = [];
  try {
    // 先完整备份，再删除原文件；主文件最后删除，避免半途留下空路径
    for (const suffix of STORE_SUFFIXES) {
      const source = `${resolved}${suffix}`;
      if (!fs.existsSync(source)) {
        continue;
      }
      fs.copyFileSync(source, `${backupPath}${suffix}`);
      preserved.push(suffix);
    }
    for (const suffix of [...preserved].sort((left, right) => right.length - left.length)) {
      fs.rmSync(`${resolved}${suffix}`, { force: true });
    }
  } catch (error) {
    aiLogger.warn(`[session-index] 损坏库隔离失败: ${resolved} ${String(error)}`);
    return undefined;
  }
  return preserved.length > 0 ? backupPath : undefined;
}

/**
 * 隔离损坏库并关闭本进程连接
 *
 * @param dbPath 索引库路径
 * @returns 备份基准路径；恢复锁被占用或隔离失败时返回 undefined
 */
export function recoverTranscriptIndexStore(dbPath: string): string | undefined {
  const resolved = path.resolve(dbPath);
  const lock = tryAcquireTranscriptIndexLock(resolved, 'recovery');
  if (!lock) {
    return undefined;
  }
  try {
    closeCachedHandle(resolved);
    failedPaths.delete(resolved);
    const backupPath = quarantineStore(resolved);
    if (backupPath) {
      cleanupCorruptBackups(resolved);
      aiLogger.warn(`[session-index] 损坏库已隔离，等待重建: ${resolved} -> ${backupPath}`);
    }
    return backupPath;
  } finally {
    lock.release();
  }
}

/**
 * 打开索引库（按绝对路径缓存）
 *
 * @param dbPath 索引库路径
 * @returns 句柄；无法打开时返回 undefined
 */
export function openTranscriptIndex(dbPath: string): TranscriptIndexHandle | undefined {
  const resolved = path.resolve(dbPath);
  const identity = storeIdentity(resolved);
  const cached = openHandles.get(resolved);
  if (cached && cached.identity === identity) {
    return cached.handle;
  }
  // 库文件被替换或删除：关闭旧连接后按新文件重开
  if (cached) {
    closeCachedHandle(resolved);
  }
  if (failedPaths.has(resolved)) {
    return undefined;
  }
  try {
    const handle = createHandle(resolved);
    openHandles.set(resolved, { handle, identity: storeIdentity(resolved) });
    failedPaths.delete(resolved);
    return handle;
  } catch (error) {
    if (isTranscriptIndexCorruption(error)) {
      const backupPath = recoverTranscriptIndexStore(resolved);
      if (!backupPath) {
        // 恢复锁被其他进程占用或文件仍被占用：下次同步再试，不缓存永久失败
        return undefined;
      }
      try {
        const handle = createHandle(resolved);
        openHandles.set(resolved, { handle, identity: storeIdentity(resolved) });
        return handle;
      } catch (retryError) {
        failedPaths.add(resolved);
        aiLogger.warn(`[session-index] 重建索引库失败: ${resolved} ${String(retryError)}`);
        return undefined;
      }
    }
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
    for (const cached of openHandles.values()) {
      cached.handle.close();
    }
    openHandles.clear();
    failedPaths.clear();
    return;
  }
  closeCachedHandle(path.resolve(dbPath));
}
