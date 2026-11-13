import { mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { aria2Logger } from '../../logger';
import { getUserDataPath } from '../utils/index';
import { TASK_SAMPLE_RETENTION_LIMIT } from '../utils/taskSamples';
import { buildNotificationHiddenFilter } from '../notice/aria2NotificationPolicy';
import type {
  Aria2ActivityEvent,
  Aria2NotificationCategory,
  Aria2NotificationRecord,
  Aria2NotificationSeverity,
  Aria2SpeedSample,
  Aria2TaskDay,
  Aria2TaskSpeedSample,
  Aria2TransferDay,
} from '../types/monitor';

/** 活动与采样保留天数 */
const ACTIVITY_RETENTION_DAYS = 7;
/** 数据库文件大小上限（50MB） */
const DATABASE_SIZE_LIMIT = 50 * 1024 * 1024;
/** 通知保留条数上限 */
const NOTIFICATION_LIMIT = 500;

/**
 * 格式化本地日期键
 * @param time 时间戳（毫秒）
 * @returns YYYY-MM-DD
 */
export const formatDateKey = (time = Date.now()) => {
  const date = new Date(time);
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * 下载历史数据库
 * 负责活动采样、任务事件、传输统计与通知的持久化与清理
 */
export default class Aria2HistoryStore {
  /** 数据库实例 */
  private db: Database.Database | null = null;

  /**
   * 打开数据库并初始化表结构
   */
  open() {
    if (this.db) {
      return;
    }

    const dir = resolve(getUserDataPath(), './aria2');
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const dbPath = resolve(dir, './history.db');
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
    this.createTables();
    this.cleanup();
    aria2Logger.info('[Yuna-Aria2] history database opened:', dbPath);
  }

  /**
   * 创建所需数据表与索引
   */
  private createTables() {
    if (!this.db) {
      return;
    }

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS aria2_stats_sample (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        downSpeed INTEGER NOT NULL DEFAULT 0,
        upSpeed INTEGER NOT NULL DEFAULT 0,
        activeCount INTEGER NOT NULL DEFAULT 0,
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_stats_create_time
        ON aria2_stats_sample (createTime);

      CREATE TABLE IF NOT EXISTS aria2_activity_event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gid TEXT NOT NULL DEFAULT '',
        action TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT '',
        name TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_activity_create_time
        ON aria2_activity_event (createTime);
      CREATE INDEX IF NOT EXISTS idx_activity_gid
        ON aria2_activity_event (gid);

      CREATE TABLE IF NOT EXISTS aria2_notification (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        sourceKey TEXT,
        category TEXT NOT NULL,
        severity TEXT NOT NULL,
        title TEXT NOT NULL,
        body TEXT NOT NULL DEFAULT '',
        gid TEXT NOT NULL DEFAULT '',
        isRead INTEGER NOT NULL DEFAULT 0,
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notification_create_time
        ON aria2_notification (createTime);
      CREATE INDEX IF NOT EXISTS idx_notification_read
        ON aria2_notification (isRead);

      CREATE TABLE IF NOT EXISTS aria2_notification_occurrence (
        sourceKey TEXT PRIMARY KEY,
        gid TEXT NOT NULL DEFAULT '',
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_notification_occurrence_create_time
        ON aria2_notification_occurrence (createTime);

      CREATE TABLE IF NOT EXISTS aria2_task_sample (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gid TEXT NOT NULL,
        downSpeed INTEGER NOT NULL DEFAULT 0,
        upSpeed INTEGER NOT NULL DEFAULT 0,
        completedLength INTEGER NOT NULL DEFAULT 0,
        totalLength INTEGER NOT NULL DEFAULT 0,
        createTime INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_task_sample_gid_create_time
        ON aria2_task_sample (gid, createTime);
      CREATE INDEX IF NOT EXISTS idx_task_sample_create_time
        ON aria2_task_sample (createTime);

      CREATE TABLE IF NOT EXISTS aria2_task_uri (
        gid TEXT PRIMARY KEY,
        uris TEXT NOT NULL,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS aria2_transfer_daily (
        dateKey TEXT PRIMARY KEY,
        downBytes INTEGER NOT NULL DEFAULT 0,
        upBytes INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS aria2_task_daily (
        dateKey TEXT PRIMARY KEY,
        added INTEGER NOT NULL DEFAULT 0,
        completed INTEGER NOT NULL DEFAULT 0,
        failed INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL
      );
    `);

    this.ensureNotificationSourceKey();
  }

  /**
   * 兼容旧库：补齐通知幂等键列与唯一索引
   */
  private ensureNotificationSourceKey() {
    const db = this.db;
    if (!db) {
      return;
    }
    const columns = db
      .prepare('PRAGMA table_info(aria2_notification)')
      .all() as Array<{ name: string }> | undefined;
    if (
      !Array.isArray(columns) ||
      !columns.some((column) => column.name === 'sourceKey')
    ) {
      db.exec('ALTER TABLE aria2_notification ADD COLUMN sourceKey TEXT');
    }
    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_notification_source_key
        ON aria2_notification (sourceKey)
        WHERE sourceKey IS NOT NULL
    `);
  }

  /**
   * 数据库是否已打开
   * @returns 是否可用
   */
  isOpen() {
    return this.db !== null;
  }

  /**
   * 关闭数据库
   */
  close() {
    if (!this.db) {
      return;
    }
    this.db.close();
    this.db = null;
  }

  /**
   * 写入速度采样
   * @param sample 采样点
   */
  insertSample(sample: Aria2SpeedSample) {
    this.db
      ?.prepare(
        `INSERT INTO aria2_stats_sample
          (downSpeed, upSpeed, activeCount, createTime)
         VALUES (?, ?, ?, ?)`,
      )
      .run(
        sample.downloadSpeed,
        sample.uploadSpeed,
        sample.activeCount,
        sample.createTime,
      );
  }

  /**
   * 查询指定时间后的采样点
   * @param since 起始时间戳
   * @param limit 最大条数
   * @returns 按时间升序的采样点
   */
  querySamples(since: number, limit = 3600): Aria2SpeedSample[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT downSpeed, upSpeed, activeCount, createTime
         FROM aria2_stats_sample
         WHERE createTime >= ?
         ORDER BY createTime DESC
         LIMIT ?`,
      )
      .all(since, limit) as Array<{
      downSpeed: number;
      upSpeed: number;
      activeCount: number;
      createTime: number;
    }>;

    // 查询按时间倒序取最新数据，返回前恢复为时间正序
    return rows.reverse().map((row) => ({
      downloadSpeed: row.downSpeed,
      uploadSpeed: row.upSpeed,
      activeCount: row.activeCount,
      createTime: row.createTime,
    }));
  }

  /**
   * 批量写入单任务速度采样
   * 单事务完成写入与超限裁剪，避免逐任务开启事务
   * @param samples 采样列表
   */
  insertTaskSamples(
    samples: Array<{ gid: string } & Aria2TaskSpeedSample>,
  ) {
    if (!this.db || samples.length === 0) {
      return;
    }

    const insert = this.db.prepare(
      `INSERT INTO aria2_task_sample
        (gid, downSpeed, upSpeed, completedLength, totalLength, createTime)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const trim = this.db.prepare(
      `DELETE FROM aria2_task_sample
       WHERE id IN (
         SELECT id FROM aria2_task_sample
         WHERE gid = ?
         ORDER BY createTime DESC, id DESC
         LIMIT -1 OFFSET ?
       )`,
    );

    const write = this.db.transaction(
      (items: Array<{ gid: string } & Aria2TaskSpeedSample>) => {
        const gids = new Set<string>();
        items.forEach((sample) => {
          if (!sample.gid) {
            return;
          }
          insert.run(
            sample.gid,
            sample.downloadSpeed,
            sample.uploadSpeed,
            sample.completedLength,
            sample.totalLength,
            sample.createTime,
          );
          gids.add(sample.gid);
        });
        gids.forEach((gid) => {
          trim.run(gid, TASK_SAMPLE_RETENTION_LIMIT);
        });
      },
    );

    write(samples);
  }

  /**
   * 查询单任务速度采样
   * @param gid 任务标识
   * @param limit 最大条数
   * @returns 按时间升序的采样
   */
  queryTaskSamples(gid: string, limit = 180): Aria2TaskSpeedSample[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT downSpeed, upSpeed, completedLength, totalLength, createTime
         FROM aria2_task_sample
         WHERE gid = ?
         ORDER BY createTime DESC, id DESC
         LIMIT ?`,
      )
      .all(gid, Math.max(1, Math.floor(limit))) as Array<{
      downSpeed: number;
      upSpeed: number;
      completedLength: number;
      totalLength: number;
      createTime: number;
    }>;

    // 查询按时间倒序取最新数据，返回前恢复为时间正序
    return rows.reverse().map((row) => ({
      downloadSpeed: row.downSpeed,
      uploadSpeed: row.upSpeed,
      completedLength: row.completedLength,
      totalLength: row.totalLength,
      createTime: row.createTime,
    }));
  }

  /**
   * 批量缓存任务原始 URI
   * 引擎完成任务后可能不再返回 URI，重加任务时依赖该缓存
   * @param items 任务 URI 列表
   */
  upsertTaskUris(
    items: Array<{ gid: string; uris: string[]; updatedAt?: number }>,
  ) {
    if (!this.db || items.length === 0) {
      return;
    }
    const statement = this.db.prepare(
      `INSERT INTO aria2_task_uri (gid, uris, updatedAt)
       VALUES (?, ?, ?)
       ON CONFLICT(gid) DO UPDATE SET
         uris = excluded.uris,
         updatedAt = excluded.updatedAt`,
    );
    const write = this.db.transaction(
      (list: Array<{ gid: string; uris: string[]; updatedAt?: number }>) => {
        list.forEach((item) => {
          if (!item.gid || item.uris.length === 0) {
            return;
          }
          statement.run(
            item.gid,
            JSON.stringify(item.uris),
            item.updatedAt ?? Date.now(),
          );
        });
      },
    );
    write(items);
  }

  /**
   * 查询任务缓存的原始 URI
   * @param gid 任务标识
   * @returns URI 列表
   */
  queryTaskUris(gid: string): string[] {
    if (!this.db || !gid) {
      return [];
    }
    const row = this.db
      .prepare('SELECT uris FROM aria2_task_uri WHERE gid = ?')
      .get(gid) as { uris: string } | undefined;
    if (!row) {
      return [];
    }
    try {
      const parsed: unknown = JSON.parse(row.uris);
      return Array.isArray(parsed)
        ? parsed.filter((item): item is string => typeof item === 'string')
        : [];
    } catch {
      return [];
    }
  }

  /**
   * 写入活动事件
   * @param event 事件数据
   */
  insertActivity(event: {
    gid: string;
    action: string;
    status: string;
    name: string;
    detail: string;
    createTime: number;
  }) {
    this.db
      ?.prepare(
        `INSERT INTO aria2_activity_event
          (gid, action, status, name, detail, createTime)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(
        event.gid,
        event.action,
        event.status,
        event.name,
        event.detail,
        event.createTime,
      );
  }

  /**
   * 查询最近活动事件
   * @param limit 最大条数
   * @returns 按时间倒序的事件
   */
  queryActivityEvents(limit = 200): Aria2ActivityEvent[] {
    if (!this.db) {
      return [];
    }
    return this.db
      .prepare(
        `SELECT id, gid, action, status, name, detail, createTime
         FROM aria2_activity_event
         ORDER BY createTime DESC
         LIMIT ?`,
      )
      .all(limit) as Aria2ActivityEvent[];
  }

  /**
   * 清理活动事件与采样
   */
  clearActivity() {
    this.db?.exec(
      'DELETE FROM aria2_activity_event; DELETE FROM aria2_stats_sample;',
    );
  }

  /**
   * 累加当日传输字节
   * @param downDelta 下载增量
   * @param upDelta 上传增量
   * @param time 采样时间
   */
  addTransferDelta(downDelta: number, upDelta: number, time = Date.now()) {
    const dateKey = formatDateKey(time);
    this.db
      ?.prepare(
        `INSERT INTO aria2_transfer_daily (dateKey, downBytes, upBytes, updatedAt)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(dateKey) DO UPDATE SET
           downBytes = downBytes + excluded.downBytes,
           upBytes = upBytes + excluded.upBytes,
           updatedAt = excluded.updatedAt`,
      )
      .run(dateKey, Math.max(0, downDelta), Math.max(0, upDelta), time);
  }

  /**
   * 查询指定日期传输统计
   * @param dateKey 日期键
   * @returns 当日统计
   */
  queryTransferDay(dateKey: string): Aria2TransferDay | undefined {
    if (!this.db) {
      return;
    }
    return this.db
      .prepare(
        `SELECT dateKey, downBytes AS downloadBytes, upBytes AS uploadBytes, updatedAt
         FROM aria2_transfer_daily
         WHERE dateKey = ?`,
      )
      .get(dateKey) as Aria2TransferDay | undefined;
  }

  /**
   * 查询全部传输统计合计
   * @returns 下载与上传总量
   */
  queryTransferTotal(): { downloadBytes: number; uploadBytes: number } {
    if (!this.db) {
      return { downloadBytes: 0, uploadBytes: 0 };
    }
    const row = this.db
      .prepare(
        `SELECT COALESCE(SUM(downBytes), 0) AS downloadBytes,
                COALESCE(SUM(upBytes), 0) AS uploadBytes
         FROM aria2_transfer_daily`,
      )
      .get() as { downloadBytes: number; uploadBytes: number };
    return row;
  }

  /**
   * 累加当日任务统计
   * @param field 统计字段
   * @param time 时间戳
   */
  addTaskDay(
    field: 'added' | 'completed' | 'failed',
    time = Date.now(),
  ) {
    const dateKey = formatDateKey(time);
    const column = field;
    this.db
      ?.prepare(
        `INSERT INTO aria2_task_daily (dateKey, ${column}, updatedAt)
         VALUES (?, 1, ?)
         ON CONFLICT(dateKey) DO UPDATE SET
           ${column} = ${column} + 1,
           updatedAt = excluded.updatedAt`,
      )
      .run(dateKey, time);
  }

  /**
   * 查询指定日期之后的任务统计
   * @param sinceDateKey 起始日期键
   * @returns 按日期升序的统计
   */
  queryTaskDays(sinceDateKey: string): Aria2TaskDay[] {
    if (!this.db) {
      return [];
    }
    return this.db
      .prepare(
        `SELECT dateKey, added, completed, failed, updatedAt
         FROM aria2_task_daily
         WHERE dateKey >= ?
         ORDER BY dateKey ASC`,
      )
      .all(sinceDateKey) as Aria2TaskDay[];
  }

  /**
   * 写入通知
   * 带幂等键时先写投递台账，重复事件直接返回空
   * @param notification 通知数据
   * @returns 新通知记录（重复事件返回空）
   */
  insertNotification(notification: {
    sourceKey?: string;
    category: Aria2NotificationCategory;
    severity: Aria2NotificationSeverity;
    title: string;
    body: string;
    gid: string;
    createTime: number;
  }): Aria2NotificationRecord | undefined {
    const db = this.db;
    if (!db) {
      return;
    }

    const write = db.transaction(
      (): Aria2NotificationRecord | undefined => {
        if (notification.sourceKey) {
          const ledger = db
            .prepare(
              `INSERT OR IGNORE INTO aria2_notification_occurrence
                (sourceKey, gid, createTime)
               VALUES (?, ?, ?)`,
            )
            .run(
              notification.sourceKey,
              notification.gid,
              notification.createTime,
            );
          if (!ledger.changes) {
            return;
          }
        }

        const result = db
          .prepare(
            `INSERT INTO aria2_notification
              (sourceKey, category, severity, title, body, gid, isRead, createTime)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
          )
          .run(
            notification.sourceKey ?? null,
            notification.category,
            notification.severity,
            notification.title,
            notification.body,
            notification.gid,
            notification.createTime,
          );

        return this.getNotification(Number(result.lastInsertRowid));
      },
    );

    return write();
  }

  /**
   * 按主键查询通知
   * @param id 通知主键
   * @returns 通知记录
   */
  getNotification(id: number): Aria2NotificationRecord | undefined {
    if (!this.db) {
      return;
    }
    const row = this.db
      .prepare(
        `SELECT id, sourceKey, category, severity, title, body, gid,
                isRead, createTime
         FROM aria2_notification
         WHERE id = ?`,
      )
      .get(id) as
      | (Omit<Aria2NotificationRecord, 'isRead'> & { isRead: number })
      | undefined;
    return row ? { ...row, isRead: Boolean(row.isRead) } : undefined;
  }

  /**
   * 查询通知列表
   * @param limit 最大条数
   * @param onlyUnread 是否仅未读
   * @param hiddenKinds 需要隐藏的分类
   * @returns 按时间倒序的通知
   */
  queryNotifications(
    limit = 100,
    onlyUnread = false,
    hiddenKinds: readonly string[] = [],
  ): Aria2NotificationRecord[] {
    if (!this.db) {
      return [];
    }
    const hidden = buildNotificationHiddenFilter(hiddenKinds);
    const sql = `SELECT id, sourceKey, category, severity, title, body, gid,
                        isRead, createTime
                 FROM aria2_notification
                 WHERE 1 = 1${onlyUnread ? ' AND isRead = 0' : ''}${
                   hidden.clause
                 }
                 ORDER BY createTime DESC
                 LIMIT ?`;
    const rows = this.db.prepare(sql).all(...hidden.params, limit) as Array<
      Omit<Aria2NotificationRecord, 'isRead'> & { isRead: number }
    >;
    return rows.map((row) => ({ ...row, isRead: Boolean(row.isRead) }));
  }

  /**
   * 获取未读通知数量
   * @param hiddenKinds 需要隐藏的分类
   * @returns 未读数量
   */
  countUnread(hiddenKinds: readonly string[] = []): number {
    if (!this.db) {
      return 0;
    }
    const hidden = buildNotificationHiddenFilter(hiddenKinds);
    const row = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM aria2_notification
         WHERE isRead = 0${hidden.clause}`,
      )
      .get(...hidden.params) as { count: number };
    return row.count;
  }

  /**
   * 标记单条通知为已读
   * @param id 通知主键
   * @returns 是否有变化
   */
  markRead(id: number): boolean {
    const result = this.db
      ?.prepare('UPDATE aria2_notification SET isRead = 1 WHERE id = ?')
      .run(id);
    return Boolean(result?.changes);
  }

  /**
   * 标记全部通知为已读
   * @param hiddenKinds 需要隐藏的分类
   * @returns 是否有变化
   */
  markAllRead(hiddenKinds: readonly string[] = []): boolean {
    const hidden = buildNotificationHiddenFilter(hiddenKinds);
    const result = this.db
      ?.prepare(
        `UPDATE aria2_notification SET isRead = 1
         WHERE isRead = 0${hidden.clause}`,
      )
      .run(...hidden.params);
    return Boolean(result?.changes);
  }

  /**
   * 删除单条通知
   * @param id 通知主键
   * @returns 是否有变化
   */
  removeNotification(id: number): boolean {
    const result = this.db
      ?.prepare('DELETE FROM aria2_notification WHERE id = ?')
      .run(id);
    return Boolean(result?.changes);
  }

  /**
   * 清空通知
   * @param hiddenKinds 需要隐藏的分类（隐藏项不参与清空）
   */
  clearNotifications(hiddenKinds: readonly string[] = []) {
    const hidden = buildNotificationHiddenFilter(hiddenKinds);
    this.db
      ?.prepare(`DELETE FROM aria2_notification WHERE 1 = 1${hidden.clause}`)
      .run(...hidden.params);
  }

  /**
   * 清理过期数据并限制数据库体积
   */
  cleanup() {
    if (!this.db) {
      return;
    }

    const expireTime =
      Date.now() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    this.db
      .prepare('DELETE FROM aria2_stats_sample WHERE createTime < ?')
      .run(expireTime);
    this.db
      .prepare('DELETE FROM aria2_activity_event WHERE createTime < ?')
      .run(expireTime);
    this.db
      .prepare('DELETE FROM aria2_task_sample WHERE createTime < ?')
      .run(expireTime);
    this.db
      .prepare(
        'DELETE FROM aria2_task_uri WHERE updatedAt < ?',
      )
      .run(Date.now() - 365 * 24 * 60 * 60 * 1000);
    this.db
      .prepare(
        `DELETE FROM aria2_notification
         WHERE id NOT IN (
           SELECT id FROM aria2_notification ORDER BY createTime DESC LIMIT ?
         )`,
      )
      .run(NOTIFICATION_LIMIT);
    // 幂等台账保留更久，避免清空列表后旧事件再次写入
    this.db
      .prepare(
        `DELETE FROM aria2_notification_occurrence
         WHERE sourceKey NOT IN (
           SELECT sourceKey FROM aria2_notification_occurrence
           ORDER BY createTime DESC LIMIT ?
         )`,
      )
      .run(NOTIFICATION_LIMIT * 4);

    this.enforceSizeLimit();
  }

  /**
   * 数据库超过体积上限时按时间淘汰采样
   */
  private enforceSizeLimit() {
    const db = this.db;
    if (!db) {
      return;
    }

    const pageCount = Number(db.pragma('page_count', { simple: true }));
    const pageSize = Number(db.pragma('page_size', { simple: true }));
    if (pageCount * pageSize <= DATABASE_SIZE_LIMIT) {
      return;
    }

    const deleteStmt = db.prepare(
      `DELETE FROM aria2_stats_sample
       WHERE id IN (
         SELECT id FROM aria2_stats_sample ORDER BY createTime ASC LIMIT 500
       )`,
    );
    const deleteTaskStmt = db.prepare(
      `DELETE FROM aria2_task_sample
       WHERE id IN (
         SELECT id FROM aria2_task_sample ORDER BY createTime ASC LIMIT 500
       )`,
    );
    for (let index = 0; index < 20; index += 1) {
      const result = deleteStmt.run();
      const taskResult = deleteTaskStmt.run();
      if (!result.changes && !taskResult.changes) {
        break;
      }
      db.exec('VACUUM');
      const nextPageCount = Number(db.pragma('page_count', { simple: true }));
      if (nextPageCount * pageSize <= DATABASE_SIZE_LIMIT) {
        break;
      }
    }
  }
}

/** 单例存储实例 */
let store: Aria2HistoryStore | null = null;

/**
 * 获取历史数据库单例
 * @returns 已打开的历史数据库
 */
export const getAria2HistoryStore = () => {
  if (!store) {
    store = new Aria2HistoryStore();
  }
  if (!store.isOpen()) {
    try {
      store.open();
    } catch (err) {
      // 打开失败时保持空实现，下次访问继续尝试，避免拖垮监控
      aria2Logger.warn(
        '[Yuna-Aria2] open history database failed:',
        (err as Error).message,
      );
    }
  }
  return store;
};

/**
 * 关闭历史数据库单例
 */
export const closeAria2HistoryStore = () => {
  store?.close();
  store = null;
};
