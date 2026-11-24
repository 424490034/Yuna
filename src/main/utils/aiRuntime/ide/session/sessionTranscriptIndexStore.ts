/**
 * 会话转录索引存储句柄
 *
 * 口径：
 * - 封装 SQL 读写（会话行、消息、meta、FTS/LIKE 检索），由打开层注入连接与检索模式；
 * - FTS5 可用时走全文检索，查询异常时降级 LIKE 并持久化降级原因；
 * - FTS 索引不完整或损坏时就地重建，重建失败再降级，保证检索不崩。
 */

import { DatabaseSync, type StatementSync } from 'node:sqlite';

import { aiLogger } from '../../../logger';
import {
  buildLikeClause,
  dropFtsObjects,
  ensureFtsObjects,
  isFtsStructureFailure,
  likePatternForPhrase,
  parseMatchPhrases,
  trimFtsReason,
  type TranscriptSearchMode,
} from './sessionTranscriptIndexFts';
import type { IndexedTranscriptFile, TranscriptMessageHit, TranscriptRole } from './sessionTranscriptIndexTypes';
import {
  TRANSCRIPT_ARCHIVE_INDEX_META_KEY,
  TRANSCRIPT_ARCHIVE_INDEX_NAME,
} from './sessionTranscriptIndexTypes';

/** 待写入的一条消息 */
export interface TranscriptMessageRow {
  /** 消息角色 */
  role: TranscriptRole;
  /** 消息时间戳（毫秒） */
  at: number;
  /** 消息原文 */
  text: string;
  /** 按 FTS5 口径规范化的检索文本 */
  searchText: string;
}

/** 写入/更新会话文件行的入参 */
export interface UpsertTranscriptFileInput {
  /** 会话文件路径 */
  path: string;
  /** 线程 id */
  threadId: string;
  /** 工作区键 */
  workspaceKey: string;
  /** 标题 */
  title: string;
  /** 创建时间 */
  createdAt: number;
  /** 修改时间 */
  updatedAt: number;
  /** 当前索引偏移 */
  indexed: number;
  /** 当前累计消息数 */
  messages: number;
  /** header 版本 */
  headerVersion: number;
}

/** 索引诊断结论 */
export interface TranscriptIndexDiagnostics {
  /** 当前检索模式 */
  mode: TranscriptSearchMode;
  /** FTS5 是否可用于检索 */
  ftsAvailable: boolean;
  /** 降级原因（LIKE 模式且曾降级时存在） */
  degradedReason?: string;
}

/** 已打开的索引连接句柄 */
export class TranscriptIndexHandle {
  /** 索引库绝对路径 */
  readonly dbPath: string;

  /** 底层连接 */
  readonly #db: DatabaseSync;

  /** 查询全部会话行 */
  readonly #listFiles: StatementSync;

  /** 查询作用域内会话行（工作区过滤 + 最近活动倒序） */
  readonly #listFilesScoped: StatementSync;

  /** 写入/更新会话行并返回主键 */
  readonly #upsertFile: StatementSync;

  /** 清空某会话的消息 */
  readonly #clearMessages: StatementSync;

  /** 插入一条消息 */
  readonly #insertMessage: StatementSync;

  /** 推进索引偏移与消息累计 */
  readonly #advanceFile: StatementSync;

  /** 更新标题与修改时间 */
  readonly #updateTitle: StatementSync;

  /** 删除会话行 */
  readonly #deleteFile: StatementSync;

  /** 读取 meta */
  readonly #getMeta: StatementSync;

  /** 写入 meta */
  readonly #setMeta: StatementSync;

  /** 读取 meta 文本 */
  readonly #getMetaText: StatementSync;

  /** 写入 meta 文本 */
  readonly #setMetaText: StatementSync;

  /** 当前检索模式 */
  #mode: TranscriptSearchMode;

  /** 当前降级原因 */
  #reason: string | undefined;

  /**
   * @param dbPath 索引库绝对路径
   * @param db 已打开的连接
   * @param mode 检索模式
   * @param reason 降级原因
   */
  constructor(dbPath: string, db: DatabaseSync, mode: TranscriptSearchMode, reason?: string) {
    this.dbPath = dbPath;
    this.#db = db;
    this.#mode = mode;
    this.#reason = reason;
    this.#listFiles = db.prepare(
      `SELECT id, path, thread_id AS threadId, workspace_key AS workspaceKey, title,
              created_at AS createdAt, updated_at AS updatedAt, indexed, messages,
              header_version AS headerVersion FROM files ORDER BY path`,
    );
    this.#listFilesScoped = db.prepare(
      `SELECT id, path, thread_id AS threadId, workspace_key AS workspaceKey, title,
              created_at AS createdAt, updated_at AS updatedAt, indexed, messages,
              header_version AS headerVersion FROM files
       WHERE (?1 IS NULL OR workspace_key = ?1)
       ORDER BY updated_at DESC, path ASC
       LIMIT ?2`,
    );
    this.#upsertFile = db.prepare(`
INSERT INTO files (path, thread_id, workspace_key, title, created_at, updated_at, indexed, messages, header_version)
VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
ON CONFLICT(path) DO UPDATE SET
  thread_id = excluded.thread_id,
  workspace_key = excluded.workspace_key,
  title = excluded.title,
  created_at = excluded.created_at,
  updated_at = excluded.updated_at,
  indexed = excluded.indexed,
  messages = excluded.messages,
  header_version = excluded.header_version
RETURNING id`);
    this.#clearMessages = db.prepare('DELETE FROM messages WHERE file = ?');
    this.#insertMessage = db.prepare(
      'INSERT INTO messages (file, thread_id, role, at, text, search_text) VALUES (?, ?, ?, ?, ?, ?)',
    );
    this.#advanceFile = db.prepare('UPDATE files SET indexed = ?, messages = messages + ? WHERE id = ?');
    this.#updateTitle = db.prepare('UPDATE files SET title = ?, updated_at = ? WHERE id = ?');
    this.#deleteFile = db.prepare('DELETE FROM files WHERE id = ?');
    this.#getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
    this.#setMeta = db.prepare(
      'INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
    this.#getMetaText = db.prepare('SELECT value FROM meta_text WHERE key = ?');
    this.#setMetaText = db.prepare(
      'INSERT INTO meta_text (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    );
  }

  /** 当前检索模式 */
  get searchMode(): TranscriptSearchMode {
    return this.#mode;
  }

  /** 当前诊断结论 */
  diagnostics(): TranscriptIndexDiagnostics {
    return {
      mode: this.#mode,
      ftsAvailable: this.#mode === 'fts',
      ...(this.#reason ? { degradedReason: this.#reason } : {}),
    };
  }

  /** 关闭连接 */
  close(): void {
    this.#db.close();
  }

  /** 列出全部已索引会话行 */
  listFiles(): IndexedTranscriptFile[] {
    return this.#listFiles.all() as unknown as IndexedTranscriptFile[];
  }

  /**
   * 列出作用域内会话行（工作区索引 + 最近活动倒序）。
   * @param options 工作区过滤与条数上限（缺省全部）
   * @returns 会话行
   */
  listFilesScoped(options: { workspaceKey?: string; limit?: number } = {}): IndexedTranscriptFile[] {
    const limit = typeof options.limit === 'number' && options.limit >= 0 ? Math.floor(options.limit) : -1;
    return this.#listFilesScoped.all(options.workspaceKey ?? null, limit) as unknown as IndexedTranscriptFile[];
  }

  /** 写入或更新会话行，返回主键 */
  upsertFile(input: UpsertTranscriptFileInput): number {
    const row = this.#upsertFile.get(
      input.path,
      input.threadId,
      input.workspaceKey,
      input.title,
      input.createdAt,
      input.updatedAt,
      input.indexed,
      input.messages,
      input.headerVersion,
    ) as unknown as { id: number } | undefined;
    if (!row) {
      throw new Error(`session index upsert failed: ${input.path}`);
    }
    return row.id;
  }

  /** 清空某会话已索引的消息 */
  clearMessages(fileId: number): void {
    this.#clearMessages.run(fileId);
  }

  /** 批量插入消息（FTS5 可用时由触发器同步） */
  insertMessages(fileId: number, threadId: string, rows: readonly TranscriptMessageRow[]): void {
    for (const row of rows) {
      this.#insertMessage.run(fileId, threadId, row.role, row.at, row.text, row.searchText);
    }
  }

  /** 推进索引偏移并累加消息数 */
  advanceFile(fileId: number, indexed: number, messages: number): void {
    this.#advanceFile.run(indexed, messages, fileId);
  }

  /** 更新标题与修改时间 */
  updateTitle(fileId: number, title: string, updatedAt: number): void {
    this.#updateTitle.run(title, updatedAt, fileId);
  }

  /** 删除会话行（消息由调用方先行清理） */
  deleteFile(fileId: number): void {
    this.#deleteFile.run(fileId);
  }

  /** 读取 meta 数值 */
  getMeta(key: string): number | undefined {
    const row = this.#getMeta.get(key) as unknown as { value: number } | undefined;
    return row?.value;
  }

  /** 写入 meta 数值 */
  setMeta(key: string, value: number): void {
    this.#setMeta.run(key, value);
  }

  /** 执行快速完整性检查，返回 quick_check 首列结果 */
  quickCheck(): string {
    const rows = this.#db.prepare('PRAGMA quick_check(1)').all() as unknown as { quick_check?: string }[];
    return rows[0]?.quick_check ?? 'unknown';
  }

  /** 删除孤立消息（所属会话行已不存在），返回清理条数 */
  deleteOrphanMessages(): number {
    const result = this.#db
      .prepare('DELETE FROM messages WHERE file NOT IN (SELECT id FROM files)')
      .run() as unknown as { changes?: number };
    return result.changes ?? 0;
  }

  /** 校验 FTS 索引与内容表一致；不一致时抛出异常 */
  verifyFts(): void {
    this.#db.exec("INSERT INTO messages_fts(messages_fts) VALUES('integrity-check')");
  }

  /** 判断 FTS 收录条数是否与内容表一致（覆盖影子表丢行） */
  ftsCoverageMatches(): boolean {
    try {
      const row = this.#db
        .prepare(
          `SELECT (SELECT count(*) FROM messages) AS content,
                  (SELECT count(*) FROM messages_fts_docsize) AS indexed`,
        )
        .get() as unknown as { content?: number; indexed?: number } | undefined;
      return row?.content === row?.indexed;
    } catch {
      return false;
    }
  }

  /** 打开时校准 FTS 收录；模式为 FTS 且条数不一致时就地重建 */
  healFtsCoverage(): void {
    if (this.#mode !== 'fts' || this.ftsCoverageMatches()) {
      return;
    }
    // 打开期不做破坏性降级：重建失败仅告警，交由查询或修复阶段兜底
    this.rebuildFtsSafe(false);
  }

  /**
   * 安全重建 FTS：常规重建失败时丢弃残表后重建，仍失败则按需降级 LIKE
   *
   * @param degradeOnFailure 重建失败时是否降级，默认 true
   * @returns 重建成功返回 true
   */
  rebuildFtsSafe(degradeOnFailure = true): boolean {
    try {
      ensureFtsObjects(this.#db);
      this.#db.exec("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')");
      this.#promoteFts();
      return true;
    } catch (first) {
      aiLogger.warn(`[session-index] FTS 常规重建失败，尝试重建虚拟表: ${String(first)}`);
    }
    try {
      dropFtsObjects(this.#db);
      ensureFtsObjects(this.#db);
      this.#db.exec("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')");
      this.#promoteFts();
      return true;
    } catch (second) {
      // 仅结构性失败才降级；锁冲突等临时错误保持现状，下次再试
      if (degradeOnFailure && isFtsStructureFailure(second)) {
        this.degradeToLike(`FTS 重建失败: ${String(second)}`);
      } else {
        aiLogger.warn(`[session-index] FTS 重建失败，保持现状: ${String(second)}`);
      }
      return false;
    }
  }

  /**
   * 降级为 LIKE 检索并持久化原因
   *
   * @param reason 降级原因
   */
  degradeToLike(reason: string): void {
    const trimmed = trimFtsReason(reason);
    if (this.#mode !== 'like') {
      this.#mode = 'like';
      dropFtsObjects(this.#db);
      aiLogger.warn(`[session-index] FTS 检索降级为 LIKE: ${trimmed}`);
    }
    this.#reason = trimmed;
    this.#setMeta.run('fts_mode', 0);
    this.#setMetaText.run('fts_reason', trimmed);
    this.#setMeta.run('fts_degraded_at', Date.now());
  }

  /** 标记恢复为 FTS 并清除降级原因 */
  #promoteFts(): void {
    const recovered = this.#mode !== 'fts';
    this.#mode = 'fts';
    this.#reason = undefined;
    this.#setMeta.run('fts_mode', 1);
    this.#setMetaText.run('fts_reason', '');
    this.#setMeta.run('fts_degraded_at', 0);
    if (recovered) {
      this.#setMeta.run('fts_recovered_at', Date.now());
    }
  }

  /** 截断 WAL 并回收空闲页（数据库压缩） */
  compact(): void {
    this.#db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    this.#db.exec('VACUUM');
  }

  /**
   * 回滚归档检索索引：删除复合索引并复位 schema 版本。
   * 列数据保留（重建索引时幂等补齐），下次打开自动重建。
   */
  rollbackArchiveIndex(): void {
    this.#db.exec(`DROP INDEX IF EXISTS ${TRANSCRIPT_ARCHIVE_INDEX_NAME}`);
    this.#setMeta.run(TRANSCRIPT_ARCHIVE_INDEX_META_KEY, 0);
  }

  /** 在事务中执行；异常回滚 */
  transaction<T>(task: () => T): T {
    this.#db.exec('BEGIN');
    try {
      const result = task();
      this.#db.exec('COMMIT');
      return result;
    } catch (error) {
      try {
        this.#db.exec('ROLLBACK');
      } catch {
        // info 回滚失败：保留原始异常
      }
      throw error;
    }
  }

  /** 匹配检索词的会话 id（FTS 优先，异常时降级 LIKE） */
  matchSessionIds(match: string, workspaceKey?: string): string[] {
    if (this.#mode === 'fts') {
      try {
        return this.#matchSessionIdsFts(match, workspaceKey);
      } catch (error) {
        this.#handleQueryFailure(error);
      }
    }
    return this.#matchSessionIdsLike(match, workspaceKey);
  }

  /** 每个会话取最新 perSession 条命中消息，按时间倒序（FTS 优先，异常时降级 LIKE） */
  sessionMatches(match: string, sessionIds: readonly string[], perSession: number): TranscriptMessageHit[] {
    if (sessionIds.length === 0 || perSession <= 0) {
      return [];
    }
    if (this.#mode === 'fts') {
      try {
        return this.#sessionMatchesFts(match, sessionIds, perSession);
      } catch (error) {
        this.#handleQueryFailure(error);
      }
    }
    return this.#sessionMatchesLike(match, sessionIds, perSession);
  }

  /** 查询异常处理：结构性问题持久化降级，临时错误仅本次回退 */
  #handleQueryFailure(error: unknown): void {
    if (isFtsStructureFailure(error)) {
      this.degradeToLike(`FTS 检索失败: ${String(error)}`);
      return;
    }
    aiLogger.warn(`[session-index] FTS 检索临时失败，本次回退 LIKE: ${String(error)}`);
  }

  /** FTS 检索匹配会话 id */
  #matchSessionIdsFts(match: string, workspaceKey?: string): string[] {
    const rows = this.#db
      .prepare(`
SELECT DISTINCT f.thread_id AS sessionId FROM messages_fts
JOIN messages m ON m.id = messages_fts.rowid
JOIN files f ON f.id = m.file
WHERE messages_fts MATCH ?1 AND (?2 IS NULL OR f.workspace_key = ?2)`)
      .all(match, workspaceKey ?? null) as unknown as { sessionId: string }[];
    return rows.map((row) => row.sessionId);
  }

  /** LIKE 检索匹配会话 id */
  #matchSessionIdsLike(match: string, workspaceKey?: string): string[] {
    const phrases = parseMatchPhrases(match);
    if (phrases.length === 0) {
      return [];
    }
    const patterns = phrases.map(likePatternForPhrase);
    const workspaceIndex = phrases.length + 1;
    const clause = buildLikeClause(phrases.length);
    const rows = this.#db
      .prepare(`
SELECT DISTINCT f.thread_id AS sessionId
FROM messages m JOIN files f ON f.id = m.file
WHERE ${clause} AND (?${workspaceIndex} IS NULL OR f.workspace_key = ?${workspaceIndex})`)
      .all(...patterns, workspaceKey ?? null) as unknown as { sessionId: string }[];
    return rows.map((row) => row.sessionId);
  }

  /** FTS 检索每会话最新命中消息 */
  #sessionMatchesFts(match: string, sessionIds: readonly string[], perSession: number): TranscriptMessageHit[] {
    const ids = this.#db
      .prepare(`
SELECT id FROM (
  SELECT m.id, row_number() OVER (PARTITION BY m.thread_id ORDER BY m.at DESC, m.id DESC) AS rank
  FROM messages_fts
  JOIN messages m ON m.id = messages_fts.rowid
  WHERE messages_fts MATCH ?1 AND m.thread_id IN (SELECT value FROM json_each(?2))
) WHERE rank <= ?3`)
      .all(match, JSON.stringify([...sessionIds]), perSession) as unknown as { id: number }[];
    return this.#messagesByIds(ids);
  }

  /** LIKE 检索每会话最新命中消息 */
  #sessionMatchesLike(
    match: string,
    sessionIds: readonly string[],
    perSession: number,
  ): TranscriptMessageHit[] {
    const phrases = parseMatchPhrases(match);
    if (phrases.length === 0) {
      return [];
    }
    const patterns = phrases.map(likePatternForPhrase);
    const sessionsIndex = phrases.length + 1;
    const perSessionIndex = phrases.length + 2;
    const clause = buildLikeClause(phrases.length);
    const ids = this.#db
      .prepare(`
SELECT id FROM (
  SELECT m.id, row_number() OVER (PARTITION BY m.thread_id ORDER BY m.at DESC, m.id DESC) AS rank
  FROM messages m
  WHERE ${clause} AND m.thread_id IN (SELECT value FROM json_each(?${sessionsIndex}))
) WHERE rank <= ?${perSessionIndex}`)
      .all(...patterns, JSON.stringify([...sessionIds]), perSession) as unknown as { id: number }[];
    return this.#messagesByIds(ids);
  }

  /** 按主键批量取命中消息（时间倒序） */
  #messagesByIds(ids: readonly { id: number }[]): TranscriptMessageHit[] {
    if (ids.length === 0) {
      return [];
    }
    return this.#db
      .prepare(`
SELECT m.thread_id AS sessionId, m.role, m.at, m.text
FROM messages m
WHERE m.id IN (SELECT value FROM json_each(?1))
ORDER BY m.at DESC, m.id DESC`)
      .all(JSON.stringify(ids.map((row) => row.id))) as unknown as TranscriptMessageHit[];
  }

  /** 每个会话取一个已索引文件路径（可选工作区过滤） */
  listSessionFiles(ids: readonly string[], workspaceKey?: string): string[] {
    if (ids.length === 0) {
      return [];
    }
    const rows = this.#db
      .prepare(`
SELECT min(path) AS path FROM files
WHERE thread_id IN (SELECT value FROM json_each(?1)) AND (?2 IS NULL OR workspace_key = ?2)
GROUP BY thread_id`)
      .all(JSON.stringify([...ids]), workspaceKey ?? null) as unknown as { path: string }[];
    return rows.map((row) => row.path);
  }
}
