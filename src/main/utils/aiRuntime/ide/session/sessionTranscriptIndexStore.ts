/**
 * 会话转录索引存储句柄
 *
 * 口径：封装 SQL 读写（会话行、消息、meta、FTS 查询），由打开层注入连接。
 */

import { DatabaseSync, type StatementSync } from 'node:sqlite';

import type { IndexedTranscriptFile, TranscriptMessageHit, TranscriptRole } from './sessionTranscriptIndexTypes';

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

/** 已打开的索引连接句柄 */
export class TranscriptIndexHandle {
  /** 索引库绝对路径 */
  readonly dbPath: string;

  /** 底层连接 */
  readonly #db: DatabaseSync;

  /** 查询全部会话行 */
  readonly #listFiles: StatementSync;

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

  /**
   * @param dbPath 索引库绝对路径
   * @param db 已打开的连接
   */
  constructor(dbPath: string, db: DatabaseSync) {
    this.dbPath = dbPath;
    this.#db = db;
    this.#listFiles = db.prepare(
      `SELECT id, path, thread_id AS threadId, workspace_key AS workspaceKey, title,
              created_at AS createdAt, updated_at AS updatedAt, indexed, messages,
              header_version AS headerVersion FROM files ORDER BY path`,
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
      'INSERT INTO messages (file, role, at, text, search_text) VALUES (?, ?, ?, ?, ?)',
    );
    this.#advanceFile = db.prepare('UPDATE files SET indexed = ?, messages = messages + ? WHERE id = ?');
    this.#updateTitle = db.prepare('UPDATE files SET title = ?, updated_at = ? WHERE id = ?');
    this.#deleteFile = db.prepare('DELETE FROM files WHERE id = ?');
    this.#getMeta = db.prepare('SELECT value FROM meta WHERE key = ?');
    this.#setMeta = db.prepare(
      "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    );
  }

  /** 关闭连接 */
  close(): void {
    this.#db.close();
  }

  /** 列出全部已索引会话行 */
  listFiles(): IndexedTranscriptFile[] {
    return this.#listFiles.all() as unknown as IndexedTranscriptFile[];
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

  /** 批量插入消息（触发器同步 FTS） */
  insertMessages(fileId: number, rows: readonly TranscriptMessageRow[]): void {
    for (const row of rows) {
      this.#insertMessage.run(fileId, row.role, row.at, row.text, row.searchText);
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

  /** 按内容表重建 FTS 索引 */
  rebuildFts(): void {
    this.#db.exec("INSERT INTO messages_fts(messages_fts) VALUES('rebuild')");
  }

  /** 截断 WAL 并回收空闲页（数据库压缩） */
  compact(): void {
    this.#db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    this.#db.exec('VACUUM');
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

  /** 匹配检索词的会话 id（可选工作区过滤） */
  matchSessionIds(match: string, workspaceKey?: string): string[] {
    const rows = this.#db
      .prepare(`
SELECT DISTINCT f.thread_id AS sessionId FROM messages_fts
JOIN messages m ON m.id = messages_fts.rowid
JOIN files f ON f.id = m.file
WHERE messages_fts MATCH ?1 AND (?2 IS NULL OR f.workspace_key = ?2)`)
      .all(match, workspaceKey ?? null) as unknown as { sessionId: string }[];
    return rows.map((row) => row.sessionId);
  }

  /** 每个会话取最新 perSession 条命中消息，按时间倒序 */
  sessionMatches(match: string, sessionIds: readonly string[], perSession: number): TranscriptMessageHit[] {
    if (sessionIds.length === 0 || perSession <= 0) {
      return [];
    }
    const ids = this.#db
      .prepare(`
SELECT id FROM (
  SELECT m.id, row_number() OVER (PARTITION BY f.thread_id ORDER BY m.at DESC, m.id DESC) AS rank
  FROM messages_fts
  JOIN messages m ON m.id = messages_fts.rowid
  JOIN files f ON f.id = m.file
  WHERE messages_fts MATCH ?1 AND f.thread_id IN (SELECT value FROM json_each(?2))
) WHERE rank <= ?3`)
      .all(match, JSON.stringify([...sessionIds]), perSession) as unknown as { id: number }[];
    if (ids.length === 0) {
      return [];
    }
    const rows = this.#db
      .prepare(`
SELECT f.thread_id AS sessionId, m.role, m.at, m.text
FROM messages m JOIN files f ON f.id = m.file
WHERE m.id IN (SELECT value FROM json_each(?1))
ORDER BY m.at DESC, m.id DESC`)
      .all(JSON.stringify(ids.map((row) => row.id))) as unknown as TranscriptMessageHit[];
    return rows;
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
