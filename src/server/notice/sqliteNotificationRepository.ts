import type { Aria2NotificationCategory } from '../../main/utils/aria2/types/monitor';
import type {
  NotificationInsertInput,
  NotificationQuery,
  NotificationRecord,
} from '../history/types';
import type { SqliteDatabase } from '../history/sqliteDriver';
import { runInTransaction } from '../history/sqliteDriver';
import type { NotificationRepository } from './noticeSink';

/** 通知数据库行 */
interface NotificationRow {
  /** 主键 */
  id: number;
  /** 幂等键 */
  sourceKey: string | null;
  /** 分类 */
  category: string;
  /** 级别 */
  severity: string;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 任务 GID */
  gid: string;
  /** 是否已读 */
  isRead: number;
  /** 是否静默 */
  silent: number;
  /** 创建时间 */
  createTime: number;
}

/**
 * 安全转换数字
 * @param value 原始值
 * @returns 数字
 */
const toNumber = (value: unknown): number => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return Number.isSafeInteger(value) ? value : Math.trunc(value);
  }
  if (typeof value === 'bigint') {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) ? numeric : 0;
  }
  return 0;
};

/**
 * 安全转换字符串
 * @param value 原始值
 * @returns 字符串
 */
const toString = (value: unknown): string => {
  return typeof value === 'string' ? value : '';
};

/**
 * 映射通知行
 * @param row 数据库行
 * @returns 通知记录
 */
const mapRow = (row: Record<string, unknown>): NotificationRecord => {
  const raw = row as unknown as NotificationRow;
  return {
    id: toNumber(raw.id),
    sourceKey: raw.sourceKey === null ? null : toString(raw.sourceKey),
    category: toString(raw.category) as Aria2NotificationCategory,
    severity: toString(raw.severity) as NotificationRecord['severity'],
    title: toString(raw.title),
    body: toString(raw.body),
    gid: toString(raw.gid),
    isRead: Boolean(toNumber(raw.isRead)),
    silent: Boolean(toNumber(raw.silent)),
    createTime: toNumber(raw.createTime),
  };
};

/**
 * SQLite 通知仓储
 * 负责任务完成/失败通知的去重、静默过滤、已读与分页
 */
export class SqliteNotificationRepository implements NotificationRepository {
  /** 数据库 */
  private readonly db: SqliteDatabase;
  /** 保留条数 */
  private readonly limit: number;

  constructor(db: SqliteDatabase, limit: number) {
    this.db = db;
    this.limit = Math.max(1, Math.floor(limit));
  }

  /**
   * 初始化通知表与索引
   */
  initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS headless_notification (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sourceKey TEXT,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        gid TEXT NOT NULL DEFAULT '',
        isRead INTEGER NOT NULL DEFAULT 0,
        silent INTEGER NOT NULL DEFAULT 0,
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_headless_notification_create_time
        ON headless_notification (createTime);
      CREATE INDEX IF NOT EXISTS idx_headless_notification_read
        ON headless_notification (isRead);
      CREATE INDEX IF NOT EXISTS idx_headless_notification_silent
        ON headless_notification (silent);
      CREATE UNIQUE INDEX IF NOT EXISTS idx_headless_notification_source_key
        ON headless_notification (sourceKey)
        WHERE sourceKey IS NOT NULL;

      CREATE TABLE IF NOT EXISTS headless_notification_occurrence (
        sourceKey TEXT PRIMARY KEY,
        gid TEXT NOT NULL DEFAULT '',
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_headless_notification_occurrence_time
        ON headless_notification_occurrence (createTime);
    `);
  }

  /**
   * 写入通知
   * 幂等键重复时直接返回 undefined
   * @param input 通知输入
   * @returns 新通知
   */
  insertNotification(
    input: NotificationInsertInput,
  ): NotificationRecord | undefined {
    const written = runInTransaction(this.db, () => {
      const ledger = this.db
        .prepare(
          `INSERT OR IGNORE INTO headless_notification_occurrence
            (sourceKey, gid, createTime)
           VALUES (?, ?, ?)`,
        )
        .run(input.sourceKey, input.gid, input.createTime);
      if (ledger.changes === 0) {
        return undefined;
      }
      const result = this.db
        .prepare(
          `INSERT INTO headless_notification
            (sourceKey, category, severity, title, body, gid, isRead, silent,
             createTime)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          input.sourceKey,
          input.category,
          input.severity,
          input.title,
          input.body,
          input.gid,
          input.isRead ? 1 : 0,
          input.silent ? 1 : 0,
          input.createTime,
        );
      this.trim();
      return this.getNotification(result.lastInsertRowid);
    });
    return written;
  }

  /**
   * 按主键查询通知
   * @param id 主键
   * @returns 通知记录
   */
  getNotification(id: number): NotificationRecord | undefined {
    if (!Number.isInteger(id) || id < 1) {
      return undefined;
    }
    const row = this.db
      .prepare(
        `SELECT id, sourceKey, category, severity, title, body, gid, isRead,
                silent, createTime
         FROM headless_notification
         WHERE id = ?`,
      )
      .get(id);
    return row ? mapRow(row) : undefined;
  }

  /**
   * 查询通知列表
   * @param query 查询参数
   * @returns 通知列表
   */
  listNotifications(query: NotificationQuery): NotificationRecord[] {
    const filters = this.buildFilters(query, false);
    const order =
      query.sinceId !== null
        ? 'id ASC'
        : 'createTime DESC, id DESC';
    const limitClause =
      query.sinceId !== null ? 'LIMIT ?' : 'LIMIT ? OFFSET ?';
    const params =
      query.sinceId !== null
        ? [...filters.params, query.limit]
        : [...filters.params, query.limit, query.offset];
    const rows = this.db
      .prepare(
        `SELECT id, sourceKey, category, severity, title, body, gid, isRead,
                silent, createTime
         FROM headless_notification
         WHERE ${filters.clause}
         ORDER BY ${order}
         ${limitClause}`,
      )
      .all(...params);
    return rows.map(mapRow);
  }

  /**
   * 统计通知数量
   * @param query 查询参数
   * @returns 数量
   */
  countNotifications(query: NotificationQuery): number {
    const filters = this.buildFilters(query, false);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count
         FROM headless_notification
         WHERE ${filters.clause}`,
      )
      .get(...filters.params);
    return row ? toNumber(row.count) : 0;
  }

  /**
   * 查询未读数量
   * @param includeSilent 是否包含静默通知
   * @returns 未读数量
   */
  countUnread(includeSilent = false): number {
    const clause = includeSilent ? 'isRead = 0' : 'isRead = 0 AND silent = 0';
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM headless_notification WHERE ${clause}`,
      )
      .get();
    return row ? toNumber(row.count) : 0;
  }

  /**
   * 标记单条通知已读
   * @param id 主键
   * @returns 是否有变化
   */
  markRead(id: number): boolean {
    const result = this.db
      .prepare(
        'UPDATE headless_notification SET isRead = 1 WHERE id = ? AND isRead = 0',
      )
      .run(id);
    return result.changes > 0;
  }

  /**
   * 标记全部通知已读
   * @param includeSilent 是否包含静默通知
   * @returns 变更数量
   */
  markAllRead(includeSilent = false): number {
    const clause = includeSilent ? '' : ' AND silent = 0';
    const result = this.db
      .prepare(
        `UPDATE headless_notification SET isRead = 1
         WHERE isRead = 0${clause}`,
      )
      .run();
    return result.changes;
  }

  /**
   * 删除单条通知
   * @param id 主键
   * @returns 是否有变化
   */
  removeNotification(id: number): boolean {
    const result = this.db
      .prepare('DELETE FROM headless_notification WHERE id = ?')
      .run(id);
    return result.changes > 0;
  }

  /**
   * 清空通知
   * @param includeSilent 是否包含静默通知
   * @returns 删除数量
   */
  clearNotifications(includeSilent = false): number {
    const clause = includeSilent ? '' : ' WHERE silent = 0';
    const result = this.db
      .prepare(`DELETE FROM headless_notification${clause}`)
      .run();
    return result.changes;
  }

  /**
   * 清理过期通知
   * @param cutoff 截止时间
   * @returns 删除数量
   */
  pruneBefore(cutoff: number): number {
    const result = this.db
      .prepare('DELETE FROM headless_notification WHERE createTime < ?')
      .run(cutoff);
    return result.changes;
  }

  /**
   * 构建查询过滤条件
   * @param query 查询参数
   * @param ignoreSince 是否忽略增量主键
   * @returns SQL 片段与参数
   */
  private buildFilters(
    query: NotificationQuery,
    ignoreSince: boolean,
  ): { clause: string; params: Array<string | number> } {
    const clauses: string[] = ['1 = 1'];
    const params: Array<string | number> = [];
    if (query.unreadOnly) {
      clauses.push('isRead = 0');
    }
    if (query.silence === 'exclude') {
      clauses.push('silent = 0');
    } else if (query.silence === 'only') {
      clauses.push('silent = 1');
    }
    if (query.category) {
      clauses.push('category = ?');
      params.push(query.category);
    }
    if (query.from !== null) {
      clauses.push('createTime >= ?');
      params.push(query.from);
    }
    if (query.to !== null) {
      clauses.push('createTime < ?');
      params.push(query.to);
    }
    if (!ignoreSince && query.sinceId !== null) {
      clauses.push('id > ?');
      params.push(query.sinceId);
    }
    return { clause: clauses.join(' AND '), params };
  }

  /**
   * 按总保留条数裁剪通知与幂等台账
   */
  private trim(): void {
    this.db
      .prepare(
        `DELETE FROM headless_notification
         WHERE id NOT IN (
           SELECT id FROM headless_notification
           ORDER BY createTime DESC, id DESC
           LIMIT ?
         )`,
      )
      .run(this.limit);
    this.db
      .prepare(
        `DELETE FROM headless_notification_occurrence
         WHERE sourceKey NOT IN (
           SELECT sourceKey FROM headless_notification_occurrence
           ORDER BY createTime DESC
           LIMIT ?
         )`,
      )
      .run(this.limit * 4);
  }
}
