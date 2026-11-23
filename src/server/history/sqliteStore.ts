import { randomUUID } from 'node:crypto';
import {
  ACTIVITY_RETENTION_DAYS,
  buildActivityDayBoundaries,
  buildActivitySnapshot,
  type ActivityEventLike,
} from '../../main/utils/aria2/activity/activityStats';
import {
  TRANSFER_RETENTION_MS,
  floorTransferBucket,
} from '../../main/utils/aria2/activity/transferStats';
import type {
  Aria2ActivityKind,
  Aria2ActivitySnapshot,
} from '../../main/utils/aria2/types/monitor';
import type { HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import { logWarn } from '../logger';
import { NoticeSink, type NoticeEmitInput } from '../notice/noticeSink';
import type { NoticePolicy } from '../notice/policy';
import { SqliteNotificationRepository } from '../notice/sqliteNotificationRepository';
import type { SqliteDatabase } from './sqliteDriver';
import { runInTransaction } from './sqliteDriver';
import type {
  HistoryListResult,
  HistoryQuery,
  HistoryTransferResult,
  NotificationListResult,
  NotificationQuery,
  NotificationRecord,
} from './types';

/** JSON 历史迁移标记 */
export const JSON_HISTORY_MIGRATION_KEY = 'json-history-v1';

/** 当前 SQLite 结构版本 */
export const CURRENT_SQLITE_SCHEMA_VERSION = 1;

/** 数据库结构版本过新错误 */
export class HistorySchemaTooNewError extends Error {
  constructor(
    readonly currentVersion: number,
    readonly supportedVersion: number,
  ) {
    super(
      `数据库结构版本 ${currentVersion} 高于当前服务支持的 ${supportedVersion}`,
    );
    this.name = 'HistorySchemaTooNewError';
  }
}

/** 事务内的批量应用选项 */
interface ApplyRecordsOptions {
  /** 是否生成通知 */
  notify: boolean;
  /** 当前时间 */
  now: number;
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
 * 判断任务是否终态
 * @param status 任务状态
 * @returns 是否终态
 */
const isTerminalStatus = (status: string): boolean =>
  status === 'complete' || status === 'error';

/**
 * 解析任务负载
 * @param raw 原始 JSON
 * @returns 任务快照或 null
 */
const parseTask = (raw: unknown): TaskDto | null => {
  if (typeof raw !== 'string' || !raw) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof (parsed as { gid?: unknown }).gid !== 'string'
    ) {
      return null;
    }
    return parsed as TaskDto;
  } catch {
    return null;
  }
};

/** SQLite 历史存储选项 */
export interface SqliteHistoryStoreOptions {
  /** 最大保留条数 */
  maxRecords: number;
  /** 通知策略 */
  policy: NoticePolicy;
}

/**
 * SQLite 历史存储
 * 负责任务终态、活动与传输统计、通知去重、分页与降级前的数据访问
 */
export class SqliteHistoryStore {
  /** 数据库 */
  private readonly db: SqliteDatabase;
  /** 最大保留条数 */
  private readonly maxRecords: number;
  /** 通知策略，支持运行时更新 */
  private policy: NoticePolicy;
  /** 通知仓储 */
  private readonly notifications: SqliteNotificationRepository;
  /** 通知 sink */
  private readonly sink: NoticeSink;

  constructor(db: SqliteDatabase, options: SqliteHistoryStoreOptions) {
    this.db = db;
    this.maxRecords = Math.max(1, options.maxRecords);
    this.policy = options.policy;
    this.notifications = new SqliteNotificationRepository(
      db,
      options.policy.limit,
    );
    this.sink = new NoticeSink(this.notifications, options.policy, logWarn);
  }

  /**
   * 更新通知策略，仅影响后续新通知
   * @param policy 新通知策略
   */
  setNoticePolicy(policy: NoticePolicy): void {
    this.policy = policy;
    this.sink.setPolicy(policy);
  }

  /**
   * 按运行时策略写入任意分类通知
   * @param input 通知输入
   * @returns 新通知或 null
   */
  emitNotification(input: NoticeEmitInput): NotificationRecord | null {
    return this.sink.emit(input);
  }

  /**
   * 初始化表结构与元数据，启动后立即清理
   * @param now 当前时间
   */
  init(now = Date.now()): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS headless_task (
        gid TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        name TEXT NOT NULL DEFAULT '',
        dir TEXT NOT NULL DEFAULT '',
        recordedAt INTEGER NOT NULL,
        updatedAt INTEGER NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_headless_task_recorded_at
        ON headless_task (recordedAt);
      CREATE INDEX IF NOT EXISTS idx_headless_task_status
        ON headless_task (status);
      CREATE INDEX IF NOT EXISTS idx_headless_task_position
        ON headless_task (position);

      CREATE TABLE IF NOT EXISTS headless_task_activity_event (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        gid TEXT NOT NULL,
        kind TEXT NOT NULL,
        occurredAt INTEGER NOT NULL,
        accuracy TEXT NOT NULL,
        createTime INTEGER NOT NULL,
        UNIQUE (gid, kind)
      );
      CREATE INDEX IF NOT EXISTS idx_headless_task_activity_time
        ON headless_task_activity_event (occurredAt);

      CREATE TABLE IF NOT EXISTS headless_activity_meta (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        generation TEXT NOT NULL,
        trackingStartedAt INTEGER NOT NULL,
        revision INTEGER NOT NULL DEFAULT 0,
        coverageGapAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS headless_transfer_totals (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        downloadBytes INTEGER NOT NULL DEFAULT 0,
        uploadBytes INTEGER NOT NULL DEFAULT 0,
        trackingStartedAt INTEGER NOT NULL,
        coverageGapAt INTEGER,
        revision INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER
      );

      CREATE TABLE IF NOT EXISTS headless_transfer_bucket (
        bucketStartMs INTEGER PRIMARY KEY,
        downloadBytes INTEGER NOT NULL DEFAULT 0,
        uploadBytes INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS headless_task_occurrence (
        occurrenceId TEXT PRIMARY KEY,
        gid TEXT NOT NULL,
        action TEXT NOT NULL,
        status TEXT NOT NULL,
        occurredAt INTEGER NOT NULL,
        accuracy TEXT NOT NULL,
        activityKind TEXT
      );

      CREATE TABLE IF NOT EXISTS headless_migration (
        key TEXT PRIMARY KEY,
        appliedAt INTEGER NOT NULL
      );

      CREATE TABLE IF NOT EXISTS schema_version (
        version INTEGER PRIMARY KEY,
        appliedAt INTEGER NOT NULL
      );
    `);
    this.notifications.initSchema();
    this.ensureSchemaVersion(now);
    this.ensureMeta(now);
    this.prune(now);
  }

  /**
   * 校验并初始化数据库结构版本
   * @param now 当前时间
   */
  private ensureSchemaVersion(now: number): void {
    const row = this.db
      .prepare('SELECT MAX(version) AS version FROM schema_version')
      .get();
    const raw = row?.version;
    const version =
      typeof raw === 'number' && Number.isSafeInteger(raw) ? raw : 0;
    if (version > CURRENT_SQLITE_SCHEMA_VERSION) {
      throw new HistorySchemaTooNewError(
        version,
        CURRENT_SQLITE_SCHEMA_VERSION,
      );
    }
    if (version === 0) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO schema_version (version, appliedAt)
           VALUES (?, ?)`,
        )
        .run(CURRENT_SQLITE_SCHEMA_VERSION, now);
    }
  }

  /**
   * 读取数据库结构版本
   * @returns 结构版本
   */
  getSchemaVersion(): number {
    const row = this.db
      .prepare('SELECT MAX(version) AS version FROM schema_version')
      .get();
    return typeof row?.version === 'number' ? row.version : 0;
  }

  /**
   * 初始化活动与传输元数据
   * @param now 当前时间
   */
  private ensureMeta(now: number): void {
    const activity = this.db
      .prepare(
        `SELECT generation, trackingStartedAt, revision, coverageGapAt
         FROM headless_activity_meta WHERE id = 1`,
      )
      .get();
    if (!activity) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO headless_activity_meta
            (id, generation, trackingStartedAt, revision, coverageGapAt)
           VALUES (1, ?, ?, 0, NULL)`,
        )
        .run(randomUUID(), now);
    }
    const transfer = this.db
      .prepare('SELECT id FROM headless_transfer_totals WHERE id = 1')
      .get();
    if (!transfer) {
      this.db
        .prepare(
          `INSERT OR IGNORE INTO headless_transfer_totals
            (id, downloadBytes, uploadBytes, trackingStartedAt, coverageGapAt,
             revision, updatedAt)
           VALUES (1, 0, 0, ?, NULL, 0, NULL)`,
        )
        .run(now);
    }
  }

  /**
   * 清理过期活动与传输分桶
   * @param now 当前时间
   */
  private prune(now: number): void {
    this.db
      .prepare('DELETE FROM headless_task_activity_event WHERE occurredAt < ?')
      .run(now - ACTIVITY_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    this.db
      .prepare('DELETE FROM headless_transfer_bucket WHERE bucketStartMs < ?')
      .run(now - TRANSFER_RETENTION_MS);
    this.notifications.pruneBefore(
      now - this.policy.retentionDays * 24 * 60 * 60 * 1000,
    );
  }

  /**
   * 从 JSON 历史幂等迁移
   * @param records 历史记录
   * @param now 当前时间
   * @returns 是否执行了迁移
   */
  migrateFromJson(records: HistoryRecord[], now = Date.now()): boolean {
    if (this.hasMigration(JSON_HISTORY_MIGRATION_KEY)) {
      return false;
    }
    runInTransaction(this.db, () => {
      this.applyRecords(records, { notify: false, now });
      this.db
        .prepare(
          `INSERT OR REPLACE INTO headless_migration (key, appliedAt)
           VALUES (?, ?)`,
        )
        .run(JSON_HISTORY_MIGRATION_KEY, now);
    });
    return true;
  }

  /**
   * 是否已应用指定迁移
   * @param key 迁移标记
   * @returns 是否已应用
   */
  hasMigration(key: string): boolean {
    const row = this.db
      .prepare('SELECT key FROM headless_migration WHERE key = ?')
      .get(key);
    return Boolean(row);
  }

  /**
   * 同步历史记录并按需生成通知
   * @param records 历史记录
   * @param now 当前时间
   */
  reconcile(records: HistoryRecord[], now = Date.now()): void {
    runInTransaction(this.db, () => {
      this.applyRecords(records, { notify: true, now });
    });
  }

  /**
   * 应用一批历史记录
   * @param records 历史记录
   * @param options 应用选项
   */
  private applyRecords(
    records: HistoryRecord[],
    options: ApplyRecordsOptions,
  ): void {
    const sliced = records.slice(0, this.maxRecords);
    const gids: string[] = [];
    const upsert = this.db.prepare(
      `INSERT INTO headless_task
        (gid, status, name, dir, recordedAt, updatedAt, position, payload)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(gid) DO UPDATE SET
         status = excluded.status,
         name = excluded.name,
         dir = excluded.dir,
         recordedAt = MIN(headless_task.recordedAt, excluded.recordedAt),
         updatedAt = excluded.updatedAt,
         position = excluded.position,
         payload = excluded.payload`,
    );

    sliced.forEach((record, position) => {
      const task = record.task;
      if (!task || !task.gid) {
        return;
      }
      const previous = this.db
        .prepare('SELECT status FROM headless_task WHERE gid = ?')
        .get(task.gid);
      const previousStatus = previous ? toString(previous.status) : '';
      upsert.run(
        task.gid,
        task.status,
        task.name,
        task.dir,
        record.recordedAt,
        options.now,
        position,
        JSON.stringify(task),
      );
      gids.push(task.gid);
      if (isTerminalStatus(task.status) && previousStatus !== task.status) {
        this.recordOccurrence(task, record.recordedAt, options);
      }
    });

    this.deleteStaleTasks(gids);
    let earliest: number | null = null;
    sliced.forEach((record) => {
      if (earliest === null || record.recordedAt < earliest) {
        earliest = record.recordedAt;
      }
    });
    this.alignTrackingStart(earliest);
  }

  /**
   * 删除不在当前记录中的任务
   * @param gids 保留的任务 GID
   */
  private deleteStaleTasks(gids: string[]): void {
    if (gids.length === 0) {
      this.db.exec('DELETE FROM headless_task;');
      return;
    }
    const placeholders = gids.map(() => '?').join(', ');
    this.db
      .prepare(`DELETE FROM headless_task WHERE gid NOT IN (${placeholders})`)
      .run(...gids);
  }

  /**
   * 同步活动与传输统计起点
   * @param startedAt 最早记录时间
   */
  private alignTrackingStart(startedAt: number | null): void {
    if (startedAt === null) {
      return;
    }
    this.db
      .prepare(
        `UPDATE headless_activity_meta
         SET trackingStartedAt = CASE
           WHEN trackingStartedAt > ? THEN ? ELSE trackingStartedAt END
         WHERE id = 1`,
      )
      .run(startedAt, startedAt);
    this.db
      .prepare(
        `UPDATE headless_transfer_totals
         SET trackingStartedAt = CASE
           WHEN trackingStartedAt > ? THEN ? ELSE trackingStartedAt END,
           updatedAt = CASE
             WHEN updatedAt IS NULL OR updatedAt < ? THEN ? ELSE updatedAt END
         WHERE id = 1`,
      )
      .run(startedAt, startedAt, startedAt, startedAt);
  }

  /**
   * 记录任务终态事件
   * @param task 任务快照
   * @param occurredAt 发生时间
   * @param options 应用选项
   */
  private recordOccurrence(
    task: TaskDto,
    occurredAt: number,
    options: ApplyRecordsOptions,
  ): void {
    const action = task.status === 'complete' ? 'complete' : 'error';
    const occurrenceId = `${action}:${task.gid}`;
    const inserted = this.db
      .prepare(
        `INSERT OR IGNORE INTO headless_task_occurrence
          (occurrenceId, gid, action, status, occurredAt, accuracy,
           activityKind)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        occurrenceId,
        task.gid,
        action,
        task.status,
        occurredAt,
        options.notify ? 'exact' : 'recovered',
        action === 'complete' ? 'download_completed' : null,
      );
    if (inserted.changes === 0) {
      return;
    }

    if (action === 'complete') {
      this.insertActivity(task.gid, 'download_completed', occurredAt, options);
      this.addTransfer(task.completedLength, occurredAt, options.now);
    }
    if (options.notify) {
      this.sink.emitTaskTerminal(task, options.now);
    }
  }

  /**
   * 写入活动事件
   * @param gid 任务 GID
   * @param kind 活动类型
   * @param occurredAt 发生时间
   * @param options 应用选项
   */
  private insertActivity(
    gid: string,
    kind: Aria2ActivityKind,
    occurredAt: number,
    options: ApplyRecordsOptions,
  ): void {
    const inserted = this.db
      .prepare(
        `INSERT OR IGNORE INTO headless_task_activity_event
          (gid, kind, occurredAt, accuracy, createTime)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(
        gid,
        kind,
        occurredAt,
        options.notify ? 'exact' : 'recovered',
        options.now,
      );
    if (inserted.changes > 0) {
      this.db
        .prepare(
          'UPDATE headless_activity_meta SET revision = revision + 1 WHERE id = 1',
        )
        .run();
    }
  }

  /**
   * 累加传输字节
   * @param bytes 下载字节
   * @param occurredAt 发生时间
   * @param now 当前时间
   */
  private addTransfer(bytes: number, occurredAt: number, now: number): void {
    const value = Math.max(0, Math.trunc(bytes));
    if (value <= 0) {
      return;
    }
    const bucketStartMs = floorTransferBucket(occurredAt);
    this.db
      .prepare(
        `INSERT INTO headless_transfer_bucket
          (bucketStartMs, downloadBytes, uploadBytes, updatedAt)
         VALUES (?, ?, 0, ?)
         ON CONFLICT(bucketStartMs) DO UPDATE SET
           downloadBytes = headless_transfer_bucket.downloadBytes +
             excluded.downloadBytes,
           updatedAt = excluded.updatedAt`,
      )
      .run(bucketStartMs, value, now);
    this.db
      .prepare(
        `UPDATE headless_transfer_totals
         SET downloadBytes = downloadBytes + ?,
             revision = revision + 1,
             updatedAt = CASE
               WHEN updatedAt IS NULL OR updatedAt < ? THEN ? ELSE updatedAt END
         WHERE id = 1`,
      )
      .run(value, now, now);
  }

  /**
   * 读取全部历史记录
   * @returns 历史记录
   */
  readRecords(): HistoryRecord[] {
    const rows = this.db
      .prepare(
        `SELECT payload, recordedAt
         FROM headless_task
         ORDER BY position ASC`,
      )
      .all();
    const records: HistoryRecord[] = [];
    rows.forEach((row) => {
      const task = parseTask(row.payload);
      if (task) {
        records.push({ task, recordedAt: toNumber(row.recordedAt) });
      }
    });
    return records;
  }

  /**
   * 分页查询历史
   * @param query 查询参数
   * @returns 历史列表
   */
  listHistory(query: HistoryQuery): HistoryListResult {
    const filters = this.buildHistoryFilters(query);
    const totalRow = this.db
      .prepare(
        `SELECT COUNT(*) AS count FROM headless_task WHERE ${filters.clause}`,
      )
      .get(...filters.params);
    const rows = this.db
      .prepare(
        `SELECT payload
         FROM headless_task
         WHERE ${filters.clause}
         ORDER BY recordedAt DESC, gid ASC
         LIMIT ? OFFSET ?`,
      )
      .all(...filters.params, query.limit, query.offset);
    const tasks: TaskDto[] = [];
    rows.forEach((row) => {
      const task = parseTask(row.payload);
      if (task) {
        tasks.push(task);
      }
    });
    return {
      tasks,
      total: totalRow ? toNumber(totalRow.count) : 0,
      offset: query.offset,
      limit: query.limit,
      status: query.status,
      from: query.from,
      to: query.to,
      degraded: false,
    };
  }

  /**
   * 构建历史查询过滤条件
   * @param query 查询参数
   * @returns SQL 片段与参数
   */
  private buildHistoryFilters(query: HistoryQuery): {
    clause: string;
    params: Array<string | number>;
  } {
    const clauses: string[] = ['1 = 1'];
    const params: Array<string | number> = [];
    if (query.status !== 'all') {
      clauses.push('status = ?');
      params.push(query.status);
    }
    if (query.from !== null) {
      clauses.push('recordedAt >= ?');
      params.push(query.from);
    }
    if (query.to !== null) {
      clauses.push('recordedAt < ?');
      params.push(query.to);
    }
    return { clause: clauses.join(' AND '), params };
  }

  /**
   * 查询活动快照
   * @param now 当前时间
   * @param days 天数
   * @returns 活动快照
   */
  listActivity(now: number, days: number): Aria2ActivitySnapshot {
    const boundaries = buildActivityDayBoundaries(now, days);
    const meta = this.readActivityMeta(now);
    if (boundaries.length === 0) {
      return buildActivitySnapshot({
        generation: meta.generation,
        revision: meta.revision,
        trackingStartedAt: meta.trackingStartedAt,
        coverageGapAt: meta.coverageGapAt,
        boundaries,
        events: [],
      });
    }
    const fromMs = boundaries[0].fromMs;
    const toMs = boundaries[boundaries.length - 1].toMs;
    const rows = this.db
      .prepare(
        `SELECT gid, kind, occurredAt, accuracy
         FROM headless_task_activity_event
         WHERE occurredAt >= ? AND occurredAt < ?
         ORDER BY occurredAt ASC`,
      )
      .all(fromMs, toMs);
    const events: ActivityEventLike[] = rows.map((row) => ({
      gid: toString(row.gid),
      kind: toString(row.kind) as Aria2ActivityKind,
      occurredAt: toNumber(row.occurredAt),
      accuracy: toString(row.accuracy) === 'recovered' ? 'recovered' : 'exact',
    }));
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
   * 读取活动元数据
   * @param now 当前时间
   * @returns 活动元数据
   */
  private readActivityMeta(now: number): {
    generation: string;
    trackingStartedAt: number;
    revision: number;
    coverageGapAt: number | null;
  } {
    const row = this.db
      .prepare(
        `SELECT generation, trackingStartedAt, revision, coverageGapAt
         FROM headless_activity_meta WHERE id = 1`,
      )
      .get();
    return {
      generation: row ? toString(row.generation) : '',
      trackingStartedAt: row ? toNumber(row.trackingStartedAt) : now,
      revision: row ? toNumber(row.revision) : 0,
      coverageGapAt:
        row && row.coverageGapAt !== null ? toNumber(row.coverageGapAt) : null,
    };
  }

  /**
   * 查询传输统计
   * @param from 起始时间
   * @param to 结束时间
   * @param now 当前时间
   * @returns 传输统计
   */
  queryTransfer(from: number, to: number, now = Date.now()): HistoryTransferResult {
    const meta = this.db
      .prepare(
        `SELECT downloadBytes, uploadBytes, trackingStartedAt, coverageGapAt,
                revision, updatedAt
         FROM headless_transfer_totals WHERE id = 1`,
      )
      .get();
    const bucket = this.db
      .prepare(
        `SELECT COALESCE(SUM(downloadBytes), 0) AS downloadBytes,
                COALESCE(SUM(uploadBytes), 0) AS uploadBytes
         FROM headless_transfer_bucket
         WHERE bucketStartMs >= ? AND bucketStartMs < ?`,
      )
      .get(floorTransferBucket(from), to);
    return {
      downloadBytes: meta ? toNumber(meta.downloadBytes) : 0,
      uploadBytes: meta ? toNumber(meta.uploadBytes) : 0,
      rangeDownloadBytes: bucket ? toNumber(bucket.downloadBytes) : 0,
      rangeUploadBytes: bucket ? toNumber(bucket.uploadBytes) : 0,
      trackingStartedAt: meta ? toNumber(meta.trackingStartedAt) : now,
      coverageGapAt:
        meta && meta.coverageGapAt !== null
          ? toNumber(meta.coverageGapAt)
          : null,
      revision: meta ? toNumber(meta.revision) : 0,
      updatedAt:
        meta && meta.updatedAt !== null ? toNumber(meta.updatedAt) : null,
    };
  }

  /**
   * 删除单条历史任务
   * @param gid 任务 GID
   */
  deleteTask(gid: string): void {
    this.db.prepare('DELETE FROM headless_task WHERE gid = ?').run(gid);
  }

  /**
   * 清空历史任务
   */
  clearTasks(): void {
    this.db.exec('DELETE FROM headless_task;');
  }

  /**
   * 分页查询通知
   * @param query 查询参数
   * @returns 通知列表
   */
  listNotifications(query: NotificationQuery): NotificationListResult {
    return {
      notifications: this.notifications.listNotifications(query),
      total: this.notifications.countNotifications(query),
      unread: this.notifications.countUnread(query.silence !== 'exclude'),
      offset: query.offset,
      limit: query.limit,
      degraded: false,
    };
  }

  /**
   * 查询未读数量
   * @param includeSilent 是否包含静默通知
   * @returns 未读数量
   */
  countUnread(includeSilent = false): number {
    return this.notifications.countUnread(includeSilent);
  }

  /**
   * 标记单条通知已读
   * @param id 主键
   * @returns 是否有变化
   */
  markNotificationRead(id: number): boolean {
    return this.notifications.markRead(id);
  }

  /**
   * 标记全部通知已读
   * @param includeSilent 是否包含静默通知
   * @returns 变更数量
   */
  markAllNotificationsRead(includeSilent = false): number {
    return this.notifications.markAllRead(includeSilent);
  }

  /**
   * 删除单条通知
   * @param id 主键
   * @returns 是否有变化
   */
  removeNotification(id: number): boolean {
    return this.notifications.removeNotification(id);
  }

  /**
   * 清空通知
   * @param includeSilent 是否包含静默通知
   * @returns 删除数量
   */
  clearNotifications(includeSilent = false): number {
    return this.notifications.clearNotifications(includeSilent);
  }

  /**
   * 查询指定通知
   * @param id 主键
   * @returns 通知记录
   */
  getNotification(id: number): NotificationRecord | undefined {
    return this.notifications.getNotification(id);
  }

  /**
   * 关闭数据库
   */
  close(): void {
    this.db.close();
  }
}
