import { randomUUID } from 'node:crypto';
import { mkdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import Database from 'better-sqlite3';
import { aria2Logger } from '../../logger';
import { getUserDataPath } from '../utils/index';
import { TASK_SAMPLE_RETENTION_LIMIT } from '../utils/taskSamples';
import { buildNotificationHiddenFilter } from '../notice/aria2NotificationPolicy';
import { containsDownloadUri } from '../task/uriDuplicate';
import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource';
import type {
  DownloadTaskGroupKind,
  DownloadTaskGroupMeta,
} from '../../../../shared/download/taskGroup';
import {
  ACTIVITY_RETENTION_DAYS,
  buildActivityDayBoundaries,
  buildActivitySnapshot,
  mapLegacyActivityAction,
  type ActivityEventLike,
} from '../activity/activityStats';
import {
  TRANSFER_RETENTION_MS,
  type TransferBucketDelta,
} from '../activity/transferStats';
import type {
  Aria2ActivityEvent,
  Aria2ActivityKind,
  Aria2ActivitySnapshot,
  Aria2NotificationCategory,
  Aria2NotificationRecord,
  Aria2NotificationSeverity,
  Aria2PersistedTaskState,
  Aria2SpeedSample,
  Aria2TaskDay,
  Aria2TaskOccurrence,
  Aria2TaskOccurrenceAction,
  Aria2TaskOccurrenceNotification,
  Aria2TaskSpeedSample,
  Aria2TaskStatus,
  Aria2TransferDay,
} from '../types/monitor';

/** 单任务采样保留天数 */
const TASK_SAMPLE_RETENTION_DAYS = 90;
/** 任务状态基线保留天数 */
const TASK_STATE_RETENTION_DAYS = 90;
/** 数据库文件大小上限（50MB） */
const DATABASE_SIZE_LIMIT = 50 * 1024 * 1024;
/** 通知保留条数上限 */
const NOTIFICATION_LIMIT = 500;
/** 活动旧数据迁移标记 */
const ACTIVITY_MIGRATION_KEY = 'activity-legacy-import';
/** 传输旧数据迁移标记 */
const TRANSFER_MIGRATION_KEY = 'transfer-legacy-import';
/** 任务事件重复写入标记 */
class DuplicateTaskEventError extends Error {}

/** 任务终态事件提交输入 */
export interface CommitTaskOccurrenceInput {
  /** 任务标识 */
  gid: string;
  /** 事件动作 */
  action: Aria2TaskOccurrenceAction;
  /** 事件状态 */
  status: Aria2TaskStatus;
  /** 任务名称 */
  name: string;
  /** 附加详情 */
  detail: string;
  /** 事件发生时间 */
  occurredAt: number;
  /** 事件精度 */
  accuracy: 'exact' | 'recovered';
  /** 活动类型，错误事件为空 */
  activityKind: 'submitted' | 'download_completed' | null;
  /** 站内通知 */
  notification: Aria2TaskOccurrenceNotification | null;
  /** 每日统计字段 */
  dailyField: 'added' | 'completed' | 'failed' | null;
}

/** SQLite 数值转 BigInt */
const toBigIntValue = (value: unknown): bigint => {
  if (typeof value === 'bigint') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return BigInt(Math.trunc(value));
  }
  return 0n;
};

/** SQLite 数值转安全整数 */
const toSafeNumber = (value: unknown): number => {
  if (typeof value === 'bigint') {
    const numeric = Number(value);
    return Number.isSafeInteger(numeric) ? numeric : 0;
  }
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    return value;
  }
  return 0;
};

/**
 * 启用 safeIntegers 读取大整数
 * @param statement SQL 语句
 * @returns 可读取 BigInt 的语句
 */
const withSafeIntegers = <T extends object>(statement: T): T => {
  const candidate = statement as T & { safeIntegers?: () => T };
  return typeof candidate.safeIntegers === 'function'
    ? candidate.safeIntegers()
    : statement;
};

/** 任务终态事件数据库行 */
interface TaskOccurrenceRow {
  /** 事件幂等键 */
  occurrenceId: string;
  /** 任务标识 */
  gid: string;
  /** 事件动作 */
  action: Aria2TaskOccurrenceAction;
  /** 事件状态 */
  status: Aria2TaskStatus;
  /** 任务名称 */
  name: string;
  /** 附加详情 */
  detail: string;
  /** 事件发生时间 */
  occurredAt: number;
  /** 事件精度 */
  accuracy: string;
  /** 活动类型 */
  activityKind: string | null;
  /** 活动数据代次 */
  generation: string;
  /** 活动修订号 */
  revision: number;
  /** 通知幂等键 */
  notificationSourceKey: string | null;
  /** 通知分类 */
  notificationCategory: Aria2TaskOccurrenceNotification['category'] | null;
  /** 通知级别 */
  notificationSeverity: Aria2TaskOccurrenceNotification['severity'] | null;
  /** 通知标题 */
  notificationTitle: string | null;
  /** 通知正文 */
  notificationBody: string | null;
  /** 每日统计字段 */
  dailyField: 'added' | 'completed' | 'failed' | null;
  /** 投递完成时间 */
  dispatchedAt: number | null;
}

/**
 * 映射任务终态事件行
 * @param row 数据库行
 * @returns 任务终态事件
 */
const mapTaskOccurrenceRow = (row: TaskOccurrenceRow): Aria2TaskOccurrence => {
  const notification =
    row.notificationSourceKey &&
    row.notificationCategory &&
    row.notificationSeverity &&
    row.notificationTitle !== null
      ? {
          sourceKey: row.notificationSourceKey,
          category: row.notificationCategory,
          severity: row.notificationSeverity,
          title: row.notificationTitle,
          body: row.notificationBody ?? '',
        }
      : null;
  return {
    occurrenceId: row.occurrenceId,
    gid: row.gid,
    action: row.action,
    status: row.status,
    name: row.name,
    detail: row.detail,
    occurredAt: toSafeNumber(row.occurredAt),
    accuracy: row.accuracy === 'recovered' ? 'recovered' : 'exact',
    activityKind:
      row.activityKind === 'submitted' ||
      row.activityKind === 'download_completed'
        ? row.activityKind
        : null,
    generation: row.generation,
    revision: toSafeNumber(row.revision),
    notification,
    dailyField: row.dailyField,
    dispatchedAt:
      row.dispatchedAt === null ? null : toSafeNumber(row.dispatchedAt),
  };
};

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

      CREATE TABLE IF NOT EXISTS aria2_submit_receipt (
        clientId TEXT NOT NULL,
        submitId TEXT NOT NULL,
        taskId TEXT NOT NULL,
        createdAt INTEGER NOT NULL,
        PRIMARY KEY (clientId, submitId)
      );
      CREATE INDEX IF NOT EXISTS idx_submit_receipt_created
        ON aria2_submit_receipt (createdAt);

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

      CREATE TABLE IF NOT EXISTS aria2_task_activity_event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gid TEXT NOT NULL,
        kind TEXT NOT NULL,
        occurredAt INTEGER NOT NULL,
        accuracy TEXT NOT NULL,
        createTime INTEGER NOT NULL,
        UNIQUE (gid, kind)
      );
      CREATE INDEX IF NOT EXISTS idx_task_activity_occurred_at
        ON aria2_task_activity_event (occurredAt);

      CREATE TABLE IF NOT EXISTS aria2_activity_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        generation TEXT NOT NULL,
        trackingStartedAt INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        coverageGapAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS aria2_stats_migration (
        key TEXT PRIMARY KEY,
        appliedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS aria2_transfer_totals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        downloadBytes INTEGER NOT NULL DEFAULT 0,
        uploadBytes INTEGER NOT NULL DEFAULT 0,
        trackingStartedAt INTEGER NOT NULL,
        coverageGapAt INTEGER,
        revision INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS aria2_transfer_bucket (
        bucketStartMs INTEGER PRIMARY KEY,
        downloadBytes INTEGER NOT NULL DEFAULT 0,
        uploadBytes INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS aria2_task_state (
        gid TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS aria2_task_occurrence (
        occurrenceId TEXT PRIMARY KEY,
        gid TEXT NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        detail TEXT NOT NULL DEFAULT '',
        occurredAt INTEGER NOT NULL,
        accuracy TEXT NOT NULL,
        activityKind TEXT,
        generation TEXT NOT NULL DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 0,
        notificationSourceKey TEXT,
        notificationCategory TEXT,
        notificationSeverity TEXT,
        notificationTitle TEXT,
        notificationBody TEXT,
        dailyField TEXT,
        dispatchedAt INTEGER
      );
      CREATE INDEX IF NOT EXISTS idx_task_occurrence_undispatched
        ON aria2_task_occurrence (dispatchedAt, occurredAt);
    `);

    this.ensureNotificationSourceKey();
    this.ensureNotificationGroupColumns();
    this.ensureActivitySchema();
    this.ensureTransferSchema();
  }

  /**
   * 补齐通知批次列
   * 旧库升级时幂等添加，保留已有通知数据
   */
  private ensureNotificationGroupColumns(): void {
    const db = this.db;
    if (!db) {
      return;
    }
    const rows = db
      .prepare('PRAGMA table_info(aria2_notification)')
      .all() as Array<{ name: string }> | undefined;
    const columns = new Set(
      (Array.isArray(rows) ? rows : []).map((column) => column.name),
    );
    const additions = [
      ['group_id', "TEXT NOT NULL DEFAULT ''"],
      ['group_kind', "TEXT NOT NULL DEFAULT ''"],
      ['group_source', "TEXT NOT NULL DEFAULT ''"],
      ['group_title', "TEXT NOT NULL DEFAULT ''"],
      ['group_created_at', 'INTEGER NOT NULL DEFAULT 0'],
    ] as const;
    for (const [name, definition] of additions) {
      if (!columns.has(name)) {
        db.exec(`ALTER TABLE aria2_notification ADD COLUMN ${name} ${definition}`);
      }
    }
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
   * 初始化活动元数据并迁移旧活动事件
   */
  private ensureActivitySchema() {
    const db = this.db;
    if (!db) {
      return;
    }

    const meta = this.readActivityMeta();
    if (!meta) {
      const legacy = db
        .prepare(
          `SELECT MIN(createTime) AS value
           FROM aria2_activity_event
           WHERE action IN ('add', 'complete')`,
        )
        .get() as { value: number | null } | undefined;
      const oldest = toSafeNumber(legacy?.value);
      const trackingStartedAt =
        oldest > 0 ? Math.min(oldest, Date.now()) : Date.now();
      db.prepare(
        `INSERT OR IGNORE INTO aria2_activity_meta
          (id, generation, trackingStartedAt, revision, coverageGapAt)
         VALUES (1, ?, ?, 0, NULL)`,
      ).run(randomUUID(), trackingStartedAt);
    }

    const migrated = db
      .prepare('SELECT key FROM aria2_stats_migration WHERE key = ?')
      .get(ACTIVITY_MIGRATION_KEY) as { key?: string } | undefined;
    if (migrated?.key) {
      return;
    }

    const rows = db
      .prepare(
        `SELECT gid, action, createTime
         FROM aria2_activity_event
         WHERE createTime >= ?
         ORDER BY createTime ASC`,
      )
      .all(
        Date.now() - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000,
      ) as
      | Array<{ gid: string; action: string; createTime: number }>
      | undefined;

    let inserted = 0;
    const insert = db.prepare(
      `INSERT OR IGNORE INTO aria2_task_activity_event
        (gid, kind, occurredAt, accuracy, createTime)
       VALUES (?, ?, ?, 'exact', ?)`,
    );
    (Array.isArray(rows) ? rows : []).forEach((row) => {
      const kind = mapLegacyActivityAction(row.action);
      if (!kind || !row.gid) {
        return;
      }
      const result = insert.run(
        row.gid,
        kind,
        row.createTime,
        row.createTime,
      );
      inserted += result.changes ?? 0;
    });

    if (inserted > 0) {
      db.prepare(
        'UPDATE aria2_activity_meta SET revision = revision + ? WHERE id = 1',
      ).run(inserted);
    }
    db.prepare(
      `INSERT OR REPLACE INTO aria2_stats_migration (key, appliedAt)
       VALUES (?, ?)`,
    ).run(ACTIVITY_MIGRATION_KEY, Date.now());
  }

  /**
   * 初始化传输元数据并迁移旧每日统计
   */
  private ensureTransferSchema() {
    const db = this.db;
    if (!db) {
      return;
    }

    const totals = db
      .prepare(
        `SELECT trackingStartedAt
         FROM aria2_transfer_totals
         WHERE id = 1`,
      )
      .get() as { trackingStartedAt: number } | undefined;
    if (!totals) {
      db.prepare(
        `INSERT OR IGNORE INTO aria2_transfer_totals
          (id, downloadBytes, uploadBytes, trackingStartedAt, coverageGapAt,
           revision, updatedAt)
         VALUES (1, 0, 0, ?, NULL, 0, NULL)`,
      ).run(Date.now());
    }

    const migrated = db
      .prepare('SELECT key FROM aria2_stats_migration WHERE key = ?')
      .get(TRANSFER_MIGRATION_KEY) as { key?: string } | undefined;
    if (migrated?.key) {
      return;
    }

    const rows = db
      .prepare(
        `SELECT dateKey, downBytes, upBytes, updatedAt
         FROM aria2_transfer_daily
         ORDER BY dateKey ASC`,
      )
      .all() as
      | Array<{
          dateKey: string;
          downBytes: number;
          upBytes: number;
          updatedAt: number;
        }>
      | undefined;

    let totalDown = 0n;
    let totalUp = 0n;
    let oldestStart = Number.MAX_SAFE_INTEGER;
    let latestUpdate = 0;
    const upsert = db.prepare(
      `INSERT INTO aria2_transfer_bucket
        (bucketStartMs, downloadBytes, uploadBytes, updatedAt)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(bucketStartMs) DO UPDATE SET
         downloadBytes = aria2_transfer_bucket.downloadBytes +
           excluded.downloadBytes,
         uploadBytes = aria2_transfer_bucket.uploadBytes +
           excluded.uploadBytes,
         updatedAt = excluded.updatedAt`,
    );

    (Array.isArray(rows) ? rows : []).forEach((row) => {
      const startMs = this.parseLegacyDateKey(row.dateKey);
      if (startMs === null) {
        return;
      }
      const down = BigInt(Math.max(0, Math.trunc(row.downBytes ?? 0)));
      const up = BigInt(Math.max(0, Math.trunc(row.upBytes ?? 0)));
      if (down === 0n && up === 0n) {
        return;
      }
      totalDown += down;
      totalUp += up;
      oldestStart = Math.min(oldestStart, startMs);
      latestUpdate = Math.max(latestUpdate, row.updatedAt ?? 0);
      upsert.run(
        BigInt(startMs),
        down,
        up,
        BigInt(row.updatedAt ?? Date.now()),
      );
    });

    if (totalDown > 0n || totalUp > 0n) {
      db.prepare(
        `UPDATE aria2_transfer_totals
         SET
           downloadBytes = downloadBytes + ?,
           uploadBytes = uploadBytes + ?,
           trackingStartedAt = CASE
             WHEN trackingStartedAt > ? THEN ? ELSE trackingStartedAt END,
           revision = revision + 1,
           updatedAt = CASE
             WHEN updatedAt IS NULL OR updatedAt < ? THEN ? ELSE updatedAt END
         WHERE id = 1`,
      ).run(
        totalDown,
        totalUp,
        BigInt(oldestStart),
        BigInt(oldestStart),
        BigInt(latestUpdate),
        BigInt(latestUpdate),
      );
    }

    db.prepare(
      `INSERT OR REPLACE INTO aria2_stats_migration (key, appliedAt)
       VALUES (?, ?)`,
    ).run(TRANSFER_MIGRATION_KEY, Date.now());
  }

  /**
   * 解析旧版日期键为本地零点时间戳
   * @param dateKey 日期键
   * @returns 时间戳或 null
   */
  private parseLegacyDateKey(dateKey: string): number | null {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    if (!match) {
      return null;
    }
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    if (
      !Number.isInteger(year) ||
      !Number.isInteger(month) ||
      !Number.isInteger(day)
    ) {
      return null;
    }
    const date = new Date(year, month - 1, day);
    return Number.isSafeInteger(date.getTime()) ? date.getTime() : null;
  }

  /**
   * 读取活动元数据
   * @returns 元数据或 undefined
   */
  private readActivityMeta():
    | {
        generation: string;
        trackingStartedAt: number;
        revision: number;
        coverageGapAt: number | null;
      }
    | undefined {
    const row = this.db
      ?.prepare(
        `SELECT generation, trackingStartedAt, revision, coverageGapAt
         FROM aria2_activity_meta
         WHERE id = 1`,
      )
      .get() as
      | {
          generation: string;
          trackingStartedAt: number;
          revision: number;
          coverageGapAt: number | null;
        }
      | undefined;
    if (!row || typeof row.generation !== 'string') {
      return undefined;
    }
    return {
      generation: row.generation,
      trackingStartedAt: toSafeNumber(row.trackingStartedAt),
      revision: toSafeNumber(row.revision),
      coverageGapAt:
        row.coverageGapAt === null ? null : toSafeNumber(row.coverageGapAt),
    };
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
   * 读取提交幂等回执
   * 同一客户端同一提交标识只应产生一个任务，重启后依然生效
   * @param clientId 客户端标识
   * @param submitId 提交标识
   * @returns 命中的任务标识；未命中返回 null
   */
  getSubmitReceipt(clientId: string, submitId: string): string | null {
    if (!this.db || !clientId || !submitId) {
      return null;
    }
    const row = this.db
      .prepare(
        `SELECT taskId FROM aria2_submit_receipt
         WHERE clientId = ? AND submitId = ?`,
      )
      .get(clientId, submitId) as { taskId: string } | undefined;
    return row ? row.taskId : null;
  }

  /**
   * 判断回执指向的任务是否仍然有效
   * 任务被用户移除后回执失效，允许重新下载
   * @param taskId 任务标识
   * @returns 是否仍有效
   */
  isSubmitReceiptActive(taskId: string): boolean {
    if (!this.db || !taskId) {
      return false;
    }
    const uri = this.db
      .prepare('SELECT gid FROM aria2_task_uri WHERE gid = ?')
      .get(taskId) as { gid: string } | undefined;
    if (!uri) {
      return false;
    }
    const state = this.db
      .prepare('SELECT status FROM aria2_task_state WHERE gid = ?')
      .get(taskId) as { status: string } | undefined;
    return !state || state.status !== 'removed';
  }

  /**
   * 写入提交幂等回执
   * @param input 回执内容
   */
  upsertSubmitReceipt(input: {
    clientId: string;
    submitId: string;
    taskId: string;
    createdAt?: number;
  }) {
    if (!this.db || !input.clientId || !input.submitId || !input.taskId) {
      return;
    }
    this.db
      .prepare(
        `INSERT INTO aria2_submit_receipt
           (clientId, submitId, taskId, createdAt)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(clientId, submitId) DO UPDATE SET
           taskId = excluded.taskId,
           createdAt = excluded.createdAt`,
      )
      .run(
        input.clientId,
        input.submitId,
        input.taskId,
        input.createdAt ?? Date.now(),
      );
  }

  /**
   * 按下载地址查找已记录的任务标识
   * @param uri 目标下载地址
   * @returns 命中的任务标识列表
   */
  findTaskGidsByUri(uri: string): string[] {
    const target = typeof uri === 'string' ? uri.trim() : '';
    if (!this.db || !target) {
      return [];
    }
    const escaped = target.replace(/[\\%_]/g, (char) => `\\${char}`);
    let rows: Array<{ gid: string; uris: string; status: string | null }>;
    try {
      rows = this.db
        .prepare(
          `SELECT u.gid AS gid, u.uris AS uris, s.status AS status
           FROM aria2_task_uri u
           LEFT JOIN aria2_task_state s ON s.gid = u.gid
           WHERE u.uris LIKE ? ESCAPE '\\'`,
        )
        .all(`%${escaped}%`) as Array<{
        gid: string;
        uris: string;
        status: string | null;
      }>;
    } catch {
      return [];
    }
    const matched: string[] = [];
    for (const row of rows) {
      // 已移除的任务不再参与查重，允许用户重新下载
      if (row.status === 'removed') {
        continue;
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(row.uris);
      } catch {
        continue;
      }
      if (!Array.isArray(parsed)) {
        continue;
      }
      const uris = parsed.filter(
        (item): item is string => typeof item === 'string',
      );
      if (containsDownloadUri(uris, target)) {
        matched.push(row.gid);
      }
    }
    return matched;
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
   * 记录任务活动事件
   * @param input 活动事件
   * @returns 新修订信息，重复事件返回 null
   */
  recordTaskActivity(input: {
    gid: string;
    kind: Aria2ActivityKind;
    occurredAt: number;
    accuracy: 'exact' | 'recovered';
  }): {
    generation: string;
    revision: number;
    kind: Aria2ActivityKind;
    occurredAt: number;
    accuracy: 'exact' | 'recovered';
  } | null {
    const db = this.db;
    if (!db || !input.gid) {
      return null;
    }

    const write = db.transaction(() => {
      const inserted = db
        .prepare(
          `INSERT OR IGNORE INTO aria2_task_activity_event
            (gid, kind, occurredAt, accuracy, createTime)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          input.gid,
          input.kind,
          input.occurredAt,
          input.accuracy,
          Date.now(),
        );
      if (!inserted.changes) {
        return null;
      }
      db.prepare(
        'UPDATE aria2_activity_meta SET revision = revision + 1 WHERE id = 1',
      ).run();
      const meta = this.readActivityMeta();
      if (!meta) {
        return null;
      }
      return {
        generation: meta.generation,
        revision: meta.revision,
        kind: input.kind,
        occurredAt: input.occurredAt,
        accuracy: input.accuracy,
      };
    });

    return write();
  }

  /**
   * 提交任务终态事件
   * 活动统计、旧活动表、每日统计与事件 outbox 同一事务落库
   * @param input 事件输入
   * @returns 新事件，重复事件返回 null
   */
  commitTaskOccurrence(
    input: CommitTaskOccurrenceInput,
  ): Aria2TaskOccurrence | null {
    const db = this.db;
    if (!db || !input.gid) {
      return null;
    }

    const occurrenceId =
      input.notification?.sourceKey ?? `${input.action}:${input.gid}`;
    const write = db.transaction((): Aria2TaskOccurrence | null => {
      // 活动事件先占位，重复事件直接跳过后续写入
      if (input.activityKind) {
        const inserted = db
          .prepare(
            `INSERT OR IGNORE INTO aria2_task_activity_event
              (gid, kind, occurredAt, accuracy, createTime)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .run(
            input.gid,
            input.activityKind,
            input.occurredAt,
            input.accuracy,
            Date.now(),
          );
        if (!inserted.changes) {
          return null;
        }
        db.prepare(
          'UPDATE aria2_activity_meta SET revision = revision + 1 WHERE id = 1',
        ).run();
      }

      const meta = this.readActivityMeta();
      if (!meta) {
        throw new Error('活动统计元数据不可用');
      }

      // 事件 outbox 是投递幂等边界，重复事件不能再次写历史或统计
      const occurrence = db
        .prepare(
          `INSERT OR IGNORE INTO aria2_task_occurrence
            (occurrenceId, gid, action, status, name, detail, occurredAt,
             accuracy, activityKind, generation, revision,
             notificationSourceKey, notificationCategory, notificationSeverity,
             notificationTitle, notificationBody, dailyField, dispatchedAt)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        )
        .run(
          occurrenceId,
          input.gid,
          input.action,
          input.status,
          input.name,
          input.detail,
          input.occurredAt,
          input.accuracy,
          input.activityKind,
          meta.generation,
          meta.revision,
          input.notification?.sourceKey ?? null,
          input.notification?.category ?? null,
          input.notification?.severity ?? null,
          input.notification?.title ?? null,
          input.notification?.body ?? null,
          input.dailyField,
        );
      if (!occurrence.changes) {
        if (input.activityKind) {
          throw new DuplicateTaskEventError();
        }
        return null;
      }

      this.insertActivity({
        gid: input.gid,
        action: input.action,
        status: input.status,
        name: input.name,
        detail: input.detail,
        createTime: input.occurredAt,
      });
      if (input.dailyField) {
        this.addTaskDay(input.dailyField, input.occurredAt);
      }

      return {
        occurrenceId,
        gid: input.gid,
        action: input.action,
        status: input.status,
        name: input.name,
        detail: input.detail,
        occurredAt: input.occurredAt,
        accuracy: input.accuracy,
        activityKind: input.activityKind,
        generation: meta.generation,
        revision: meta.revision,
        notification: input.notification,
        dailyField: input.dailyField,
        dispatchedAt: null,
      };
    });

    try {
      return write();
    } catch (error) {
      if (error instanceof DuplicateTaskEventError) {
        return null;
      }
      throw error;
    }
  }

  /**
   * 查询未投递的任务终态事件
   * @param limit 最大条数
   * @returns 按发生时间升序的事件
   */
  listUndispatchedTaskOccurrences(limit = 100): Aria2TaskOccurrence[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT occurrenceId, gid, action, status, name, detail, occurredAt,
                accuracy, activityKind, generation, revision,
                notificationSourceKey, notificationCategory,
                notificationSeverity, notificationTitle, notificationBody,
                dailyField, dispatchedAt
         FROM aria2_task_occurrence
         WHERE dispatchedAt IS NULL
         ORDER BY occurredAt ASC
         LIMIT ?`,
      )
      .all(Math.max(1, Math.floor(limit))) as TaskOccurrenceRow[];
    return rows.map(mapTaskOccurrenceRow);
  }

  /**
   * 标记任务终态事件已投递
   * @param occurrenceId 事件幂等键
   * @param at 投递时间
   * @returns 是否有变化
   */
  markTaskOccurrenceDispatched(
    occurrenceId: string,
    at = Date.now(),
  ): boolean {
    if (!this.db || !occurrenceId) {
      return false;
    }
    return Boolean(
      this.db
        .prepare(
          `UPDATE aria2_task_occurrence
           SET dispatchedAt = ?
           WHERE occurrenceId = ? AND dispatchedAt IS NULL`,
        )
        .run(at, occurrenceId).changes,
    );
  }

  /**
   * 标记活动覆盖率缺口
   * @param at 缺口时间
   * @returns 新修订信息，无变化返回 null
   */
  markActivityCoverageGap(at: number): {
    generation: string;
    revision: number;
    coverageGapAt: number;
  } | null {
    const db = this.db;
    if (!db || !Number.isSafeInteger(at) || at <= 0) {
      return null;
    }

    const write = db.transaction(() => {
      const changed = db
        .prepare(
          `UPDATE aria2_activity_meta
           SET coverageGapAt = ?, revision = revision + 1
           WHERE id = 1
             AND (coverageGapAt IS NULL OR coverageGapAt > ?)`,
        )
        .run(at, at);
      if (!changed.changes) {
        return null;
      }
      const meta = this.readActivityMeta();
      if (!meta || meta.coverageGapAt === null) {
        return null;
      }
      return {
        generation: meta.generation,
        revision: meta.revision,
        coverageGapAt: meta.coverageGapAt,
      };
    });

    return write();
  }

  /**
   * 查询活动快照
   * @param now 当前时间
   * @param dayCount 天数
   * @returns 活动快照
   */
  queryActivitySnapshot(
    now = Date.now(),
    dayCount = ACTIVITY_RETENTION_DAYS,
  ): Aria2ActivitySnapshot {
    const boundaries = buildActivityDayBoundaries(now, dayCount);
    const meta = this.readActivityMeta();
    if (!this.db || !meta || boundaries.length === 0) {
      return {
        generation: meta?.generation ?? '',
        revision: meta?.revision ?? 0,
        coverage: {
          trackingStartedAt: meta?.trackingStartedAt ?? now,
          coverageGapAt: meta?.coverageGapAt ?? null,
        },
        days: buildActivitySnapshot({
          generation: meta?.generation ?? '',
          revision: meta?.revision ?? 0,
          trackingStartedAt: meta?.trackingStartedAt ?? now,
          coverageGapAt: meta?.coverageGapAt ?? null,
          boundaries,
          events: [],
        }).days,
        accuracy: 'exact',
      };
    }

    const fromMs = boundaries[0].fromMs;
    const toMs = boundaries[boundaries.length - 1].toMs;
    const rows = this.db
      .prepare(
        `SELECT gid, kind, occurredAt, accuracy
         FROM aria2_task_activity_event
         WHERE occurredAt >= ? AND occurredAt < ?
         ORDER BY occurredAt ASC`,
      )
      .all(fromMs, toMs) as
      | Array<{
          gid: string;
          kind: Aria2ActivityKind;
          occurredAt: number;
          accuracy: 'exact' | 'recovered';
        }>
      | undefined;
    const events: ActivityEventLike[] = (Array.isArray(rows) ? rows : []).map(
      (row) => ({
        gid: row.gid,
        kind: row.kind,
        occurredAt: toSafeNumber(row.occurredAt),
        accuracy: row.accuracy === 'recovered' ? 'recovered' : 'exact',
      }),
    );

    return buildActivitySnapshot({
      generation: meta.generation,
      revision: meta.revision,
      trackingStartedAt: meta.trackingStartedAt,
      coverageGapAt: meta.coverageGapAt,
      boundaries,
      events,
    });
  }

  /**
   * 写入传输分桶增量
   * @param deltas 分桶增量
   * @param updatedAt 采样时间
   * @returns 新修订号
   */
  checkpointTransfer(
    deltas: ReadonlyMap<number, TransferBucketDelta>,
    updatedAt: number,
  ): number {
    const db = this.db;
    if (!db || deltas.size === 0) {
      return this.readTransferMeta()?.revision ?? 0;
    }

    let totalDown = 0n;
    let totalUp = 0n;
    const entries: Array<[number, bigint, bigint]> = [];
    deltas.forEach((delta, bucketStartMs) => {
      if (delta.downloadBytes === 0n && delta.uploadBytes === 0n) {
        return;
      }
      totalDown += delta.downloadBytes;
      totalUp += delta.uploadBytes;
      entries.push([
        bucketStartMs,
        delta.downloadBytes,
        delta.uploadBytes,
      ]);
    });
    if (entries.length === 0) {
      return this.readTransferMeta()?.revision ?? 0;
    }

    const write = db.transaction(() => {
      db.prepare(
        `UPDATE aria2_transfer_totals
         SET
           downloadBytes = downloadBytes + ?,
           uploadBytes = uploadBytes + ?,
           revision = revision + 1,
           updatedAt = CASE
             WHEN updatedAt IS NULL OR updatedAt < ? THEN ? ELSE updatedAt END
         WHERE id = 1`,
      ).run(totalDown, totalUp, updatedAt, updatedAt);

      const upsert = db.prepare(
        `INSERT INTO aria2_transfer_bucket
          (bucketStartMs, downloadBytes, uploadBytes, updatedAt)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(bucketStartMs) DO UPDATE SET
           downloadBytes = aria2_transfer_bucket.downloadBytes +
             excluded.downloadBytes,
           uploadBytes = aria2_transfer_bucket.uploadBytes +
             excluded.uploadBytes,
           updatedAt = excluded.updatedAt`,
      );
      entries.forEach(([bucketStartMs, downloadBytes, uploadBytes]) => {
        upsert.run(
          BigInt(bucketStartMs),
          downloadBytes,
          uploadBytes,
          BigInt(updatedAt),
        );
      });
    });

    write();
    return this.readTransferMeta()?.revision ?? 0;
  }

  /**
   * 标记传输覆盖率缺口
   * @param at 缺口时间
   * @returns 新修订号
   */
  markTransferCoverageGap(at: number): number {
    if (!this.db || !Number.isSafeInteger(at) || at <= 0) {
      return 0;
    }
    this.db
      .prepare(
        `UPDATE aria2_transfer_totals
         SET coverageGapAt = ?, revision = revision + 1
         WHERE id = 1
           AND (coverageGapAt IS NULL OR coverageGapAt > ?)`,
      )
      .run(at, at);
    return this.readTransferMeta()?.revision ?? 0;
  }

  /**
   * 读取传输元数据
   * @returns 元数据
   */
  private readTransferMeta():
    | {
        trackingStartedAt: number;
        coverageGapAt: number | null;
        revision: number;
        updatedAt: number | null;
      }
    | undefined {
    const row = this.db
      ?.prepare(
        `SELECT trackingStartedAt, coverageGapAt, revision, updatedAt
         FROM aria2_transfer_totals
         WHERE id = 1`,
      )
      .get() as
      | {
          trackingStartedAt: number;
          coverageGapAt: number | null;
          revision: number;
          updatedAt: number | null;
        }
      | undefined;
    if (!row) {
      return undefined;
    }
    return {
      trackingStartedAt: toSafeNumber(row.trackingStartedAt),
      coverageGapAt:
        row.coverageGapAt === null ? null : toSafeNumber(row.coverageGapAt),
      revision: toSafeNumber(row.revision),
      updatedAt:
        row.updatedAt === null ? null : toSafeNumber(row.updatedAt),
    };
  }

  /**
   * 查询持久化的传输统计
   * @param dayStartMs 当天起点
   * @param dayEndMs 当天终点
   * @returns 原始统计
   */
  queryPersistedTransfer(dayStartMs: number, dayEndMs: number): {
    downloadBytes: bigint;
    uploadBytes: bigint;
    todayDownloadBytes: bigint;
    todayUploadBytes: bigint;
    trackingStartedAt: number;
    coverageGapAt: number | null;
    revision: number;
    updatedAt: number | null;
  } {
    const meta = this.readTransferMeta();
    if (!this.db || !meta) {
      return {
        downloadBytes: 0n,
        uploadBytes: 0n,
        todayDownloadBytes: 0n,
        todayUploadBytes: 0n,
        trackingStartedAt: Date.now(),
        coverageGapAt: null,
        revision: 0,
        updatedAt: null,
      };
    }

    const totals = withSafeIntegers(
      this.db.prepare(
        `SELECT downloadBytes, uploadBytes
         FROM aria2_transfer_totals
         WHERE id = 1`,
      ),
    ).get() as
      | { downloadBytes: bigint | number; uploadBytes: bigint | number }
      | undefined;
    const buckets = withSafeIntegers(
      this.db.prepare(
        `SELECT downloadBytes, uploadBytes
         FROM aria2_transfer_bucket
         WHERE bucketStartMs >= ? AND bucketStartMs < ?`,
      ),
    ).all(BigInt(dayStartMs), BigInt(dayEndMs)) as
      | Array<{ downloadBytes: bigint | number; uploadBytes: bigint | number }>
      | undefined;

    let todayDownloadBytes = 0n;
    let todayUploadBytes = 0n;
    (Array.isArray(buckets) ? buckets : []).forEach((bucket) => {
      todayDownloadBytes += toBigIntValue(bucket.downloadBytes);
      todayUploadBytes += toBigIntValue(bucket.uploadBytes);
    });

    return {
      downloadBytes: toBigIntValue(totals?.downloadBytes),
      uploadBytes: toBigIntValue(totals?.uploadBytes),
      todayDownloadBytes,
      todayUploadBytes,
      trackingStartedAt: meta.trackingStartedAt,
      coverageGapAt: meta.coverageGapAt,
      revision: meta.revision,
      updatedAt: meta.updatedAt,
    };
  }

  /**
   * 删除过期传输分桶
   * @param cutoffMs 截止时间
   * @returns 删除条数
   */
  pruneTransferBuckets(cutoffMs: number): number {
    if (!this.db) {
      return 0;
    }
    return this.db
      .prepare('DELETE FROM aria2_transfer_bucket WHERE bucketStartMs < ?')
      .run(BigInt(cutoffMs)).changes;
  }

  /**
   * 批量写入任务状态基线
   * @param states 状态列表
   */
  upsertTaskStates(
    states: Array<{ gid: string; status: Aria2TaskStatus; updatedAt: number }>,
  ) {
    if (!this.db || states.length === 0) {
      return;
    }
    const statement = this.db.prepare(
      `INSERT INTO aria2_task_state (gid, status, updatedAt)
       VALUES (?, ?, ?)
       ON CONFLICT(gid) DO UPDATE SET
         status = excluded.status,
         updatedAt = excluded.updatedAt`,
    );
    const write = this.db.transaction(
      (
        items: Array<{
          gid: string;
          status: Aria2TaskStatus;
          updatedAt: number;
        }>,
      ) => {
        items.forEach((item) => {
          if (!item.gid) {
            return;
          }
          statement.run(item.gid, item.status, item.updatedAt);
        });
      },
    );
    write(states);
  }

  /**
   * 查询任务状态基线
   * @returns 状态列表
   */
  queryTaskStates(): Aria2PersistedTaskState[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db
      .prepare('SELECT gid, status, updatedAt FROM aria2_task_state')
      .all() as
      | Array<{ gid: string; status: string; updatedAt: number }>
      | undefined;
    return (Array.isArray(rows) ? rows : []).map((row) => ({
      gid: row.gid,
      status: row.status as Aria2TaskStatus,
      updatedAt: toSafeNumber(row.updatedAt),
    }));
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
    group?: DownloadTaskGroupMeta;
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

        const group = notification.group;
        const result = db
          .prepare(
            `INSERT INTO aria2_notification
              (sourceKey, category, severity, title, body, gid, isRead, createTime,
               group_id, group_kind, group_source, group_title, group_created_at)
             VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            notification.sourceKey ?? null,
            notification.category,
            notification.severity,
            notification.title,
            notification.body,
            notification.gid,
            notification.createTime,
            group?.id ?? '',
            group?.kind ?? '',
            group?.source ?? '',
            group?.title ?? '',
            group?.createdAt ?? 0,
          );

        return this.getNotification(Number(result.lastInsertRowid));
      },
    );

    return write();
  }

  /**
   * 映射通知行
   * @param row 数据库行
   * @returns 通知记录
   */
  private mapNotificationRow(
    row: Omit<Aria2NotificationRecord, 'isRead' | 'group'> & {
      /** 是否已读 */
      isRead: number;
      /** 批次 id */
      group_id: string;
      /** 批次类型 */
      group_kind: string;
      /** 批次来源 */
      group_source: string;
      /** 批次标题 */
      group_title: string;
      /** 批次创建时间 */
      group_created_at: number;
    },
  ): Aria2NotificationRecord {
    const group: DownloadTaskGroupMeta | undefined = row.group_id
      ? {
          id: row.group_id,
          kind: row.group_kind as DownloadTaskGroupKind,
          source: row.group_source as DownloadTaskSourceId,
          ...(row.group_title ? { title: row.group_title } : {}),
          createdAt: row.group_created_at,
        }
      : undefined;
    return {
      id: row.id,
      sourceKey: row.sourceKey,
      category: row.category,
      severity: row.severity,
      title: row.title,
      body: row.body,
      gid: row.gid,
      isRead: Boolean(row.isRead),
      createTime: row.createTime,
      ...(group ? { group } : {}),
    };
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
                isRead, createTime,
                group_id, group_kind, group_source, group_title, group_created_at
         FROM aria2_notification
         WHERE id = ?`,
      )
      .get(id) as
      | (Omit<Aria2NotificationRecord, 'isRead' | 'group'> & {
          isRead: number;
          group_id: string;
          group_kind: string;
          group_source: string;
          group_title: string;
          group_created_at: number;
        })
      | undefined;
    return row ? this.mapNotificationRow(row) : undefined;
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
                        isRead, createTime,
                        group_id, group_kind, group_source, group_title, group_created_at
                 FROM aria2_notification
                 WHERE 1 = 1${onlyUnread ? ' AND isRead = 0' : ''}${
                   hidden.clause
                 }
                 ORDER BY createTime DESC
                 LIMIT ?`;
    const rows = this.db.prepare(sql).all(...hidden.params, limit) as Array<
      Omit<Aria2NotificationRecord, 'isRead' | 'group'> & {
        isRead: number;
        group_id: string;
        group_kind: string;
        group_source: string;
        group_title: string;
        group_created_at: number;
      }
    >;
    return rows.map((row) => this.mapNotificationRow(row));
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

    const now = Date.now();
    const activityExpireTime =
      now - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000;
    const transferExpireTime = now - TRANSFER_RETENTION_MS;
    this.db
      .prepare('DELETE FROM aria2_stats_sample WHERE createTime < ?')
      .run(now - 7 * 24 * 60 * 60 * 1000);
    this.db
      .prepare('DELETE FROM aria2_activity_event WHERE createTime < ?')
      .run(activityExpireTime);
    this.db
      .prepare(
        'DELETE FROM aria2_task_activity_event WHERE occurredAt < ?',
      )
      .run(activityExpireTime);
    this.db
      .prepare('DELETE FROM aria2_task_sample WHERE createTime < ?')
      .run(now - TASK_SAMPLE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare('DELETE FROM aria2_task_state WHERE updatedAt < ?')
      .run(now - TASK_STATE_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare(
        'DELETE FROM aria2_task_uri WHERE updatedAt < ?',
      )
      .run(now - 365 * 24 * 60 * 60 * 1000);
    // 幂等回执保留 30 天，与浏览器台账有效期同量级
    this.db
      .prepare('DELETE FROM aria2_submit_receipt WHERE createdAt < ?')
      .run(now - 30 * 24 * 60 * 60 * 1000);
    this.db
      .prepare(
        `DELETE FROM aria2_task_occurrence
         WHERE dispatchedAt IS NOT NULL AND dispatchedAt < ?`,
      )
      .run(activityExpireTime);
    this.pruneTransferBuckets(transferExpireTime);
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
