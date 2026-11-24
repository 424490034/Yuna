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
import {
  dropFtsObjects,
  ensureFtsObjects,
  probeFts5,
  trimFtsReason,
  type Fts5Probe,
  type TranscriptSearchMode,
} from './sessionTranscriptIndexFts';
import { TranscriptIndexHandle } from './sessionTranscriptIndexStore';
import {
  TRANSCRIPT_ARCHIVE_INDEX_META_KEY,
  TRANSCRIPT_ARCHIVE_INDEX_NAME,
  TRANSCRIPT_ARCHIVE_INDEX_VERSION,
} from './sessionTranscriptIndexTypes';

/** 索引库基础表结构（WAL + 会话/消息/meta，不含 FTS） */
const TRANSCRIPT_BASE_DDL = `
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
  thread_id TEXT NOT NULL DEFAULT '',
  role TEXT NOT NULL,
  at INTEGER NOT NULL,
  text TEXT NOT NULL,
  search_text TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_file ON messages(file);
CREATE INDEX IF NOT EXISTS idx_files_thread_path ON files(thread_id, path);
CREATE INDEX IF NOT EXISTS idx_files_workspace_updated ON files(workspace_key, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_files_updated ON files(updated_at DESC);
CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS meta_text (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/** meta 键：检索模式（1 FTS5 / 0 LIKE） */
const FTS_MODE_KEY = 'fts_mode';

/** meta 键：降级原因文本 */
const FTS_REASON_KEY = 'fts_reason';

/** meta 键：降级时间 */
const FTS_DEGRADED_AT_KEY = 'fts_degraded_at';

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

/** 读取 meta 数值；表不存在或读取失败时返回 undefined */
function readMetaNumber(db: DatabaseSync, key: string): number | undefined {
  try {
    const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as unknown as
      | { value?: number }
      | undefined;
    return row?.value;
  } catch {
    return undefined;
  }
}

/** 写入 meta 数值 */
function writeMetaNumber(db: DatabaseSync, key: string, value: number): void {
  db.prepare(
    'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

/** 读取 meta 文本；缺失时返回 undefined */
function readMetaText(db: DatabaseSync, key: string): string | undefined {
  try {
    const row = db.prepare('SELECT value FROM meta_text WHERE key = ?').get(key) as unknown as
      | { value?: string }
      | undefined;
    return row?.value;
  } catch {
    return undefined;
  }
}

/** 写入 meta 文本 */
function writeMetaText(db: DatabaseSync, key: string, value: string): void {
  db.prepare(
    'INSERT INTO meta_text (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}

/** 持久化降级状态（模式、原因与时间） */
function persistDegraded(db: DatabaseSync, reason: string): void {
  writeMetaNumber(db, FTS_MODE_KEY, 0);
  writeMetaText(db, FTS_REASON_KEY, trimFtsReason(reason));
  writeMetaNumber(db, FTS_DEGRADED_AT_KEY, Date.now());
}

/** 持久化 FTS 可用状态并清除降级原因 */
function persistFts(db: DatabaseSync): void {
  writeMetaNumber(db, FTS_MODE_KEY, 1);
  writeMetaText(db, FTS_REASON_KEY, '');
  writeMetaNumber(db, FTS_DEGRADED_AT_KEY, 0);
}

/**
 * 决定检索模式：优先沿用已持久化结论，否则探测后落库
 *
 * @param db 已打开连接
 * @param probe 可选能力探测器
 * @returns 模式与降级原因
 */
function resolveSearchMode(db: DatabaseSync, probe?: Fts5Probe): { mode: TranscriptSearchMode; reason?: string } {
  const persisted = readMetaNumber(db, FTS_MODE_KEY);
  if (persisted === 1) {
    return { mode: 'fts' };
  }
  if (persisted === 0) {
    const reason = readMetaText(db, FTS_REASON_KEY);
    return { mode: 'like', ...(reason ? { reason } : {}) };
  }
  const result = (probe ?? probeFts5)(db);
  if (result.available) {
    persistFts(db);
    return { mode: 'fts' };
  }
  const reason = result.reason ?? 'FTS5 不可用';
  persistDegraded(db, reason);
  return { mode: 'like', reason };
}

/** 判定表是否已存在指定列（迁移探测） */
function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  try {
    const rows = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name?: string }[];
    return rows.some((row) => row.name === column);
  } catch {
    return false;
  }
}

/**
 * 建立/迁移归档检索复合索引（(threadId, at)）。
 * 旧库补 thread_id 列并回填；全过程单事务，失败回滚，下次打开可重试。
 * @param db 已打开连接
 */
export function ensureTranscriptArchiveIndex(db: DatabaseSync): void {
  const version = readMetaNumber(db, TRANSCRIPT_ARCHIVE_INDEX_META_KEY) ?? 0;
  const hasThreadId = hasColumn(db, 'messages', 'thread_id');
  // info 已是当前版本且列存在：仅确保索引存在（幂等）
  if (version >= TRANSCRIPT_ARCHIVE_INDEX_VERSION && hasThreadId) {
    db.exec(
      `CREATE INDEX IF NOT EXISTS ${TRANSCRIPT_ARCHIVE_INDEX_NAME} ON messages(thread_id, at DESC)`,
    );
    return;
  }
  db.exec('BEGIN');
  try {
    if (!hasThreadId) {
      db.exec("ALTER TABLE messages ADD COLUMN thread_id TEXT NOT NULL DEFAULT ''");
    }
    // info 旧消息按所属文件行回填线程 id；空线程保持空串（查询侧按已归档数据兜底）
    db.exec(`
      UPDATE messages
      SET thread_id = COALESCE((SELECT f.thread_id FROM files f WHERE f.id = messages.file), '')
      WHERE thread_id = '' OR thread_id IS NULL
    `);
    db.exec(
      `CREATE INDEX IF NOT EXISTS ${TRANSCRIPT_ARCHIVE_INDEX_NAME} ON messages(thread_id, at DESC)`,
    );
    writeMetaNumber(db, TRANSCRIPT_ARCHIVE_INDEX_META_KEY, TRANSCRIPT_ARCHIVE_INDEX_VERSION);
    db.exec('COMMIT');
  } catch (error) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // info 回滚失败：保留原始异常，交由打开层隔离重建
    }
    throw error;
  }
}

/** 创建连接并初始化表结构；初始化失败时关闭连接后抛出 */
function createHandle(resolved: string, probe?: Fts5Probe): TranscriptIndexHandle {
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const db = new DatabaseSync(resolved);
  try {
    db.exec(TRANSCRIPT_BASE_DDL);
    ensureTranscriptArchiveIndex(db);
    const resolvedMode = resolveSearchMode(db, probe);
    let mode = resolvedMode.mode;
    let reason = resolvedMode.reason;
    if (mode === 'fts') {
      try {
        ensureFtsObjects(db);
      } catch (error) {
        // 运行期缺少 FTS5 模块：降级为 LIKE，避免建表失败阻断索引
        mode = 'like';
        reason = `FTS5 对象初始化失败: ${String(error)}`;
        dropFtsObjects(db);
        persistDegraded(db, reason);
      }
    } else {
      dropFtsObjects(db);
    }
    return new TranscriptIndexHandle(resolved, db, mode, reason);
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
 * @param probe 可选 FTS5 能力探测器
 * @returns 句柄；无法打开时返回 undefined
 */
export function openTranscriptIndex(dbPath: string, probe?: Fts5Probe): TranscriptIndexHandle | undefined {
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
    const handle = createHandle(resolved, probe);
    // 打开即校准 FTS 收录：迁移或历史丢索引时就地重建，失败则已降级
    handle.healFtsCoverage();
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
        const handle = createHandle(resolved, probe);
        handle.healFtsCoverage();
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
