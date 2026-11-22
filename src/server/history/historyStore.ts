import path from 'node:path';
import fs from 'node:fs/promises';
import {
  buildActivityDayBoundaries,
  buildActivitySnapshot,
} from '../../main/utils/aria2/activity/activityStats';
import type { HistoryPersistence, HistoryRecord } from '../core/history';
import type { TaskDto } from '../core/types';
import { logWarn } from '../logger';
import {
  loadNoticePolicy,
  type NoticePolicy,
} from '../notice/policy';
import type { NoticeEmitInput } from '../notice/noticeSink';
import { writeFileAtomically } from '../utils/atomicFile';
import { openSqliteDatabase, type SqliteOpenResult } from './sqliteDriver';
import {
  isDatabaseCorruption,
  quarantineDatabase,
  type QuarantineResult,
} from './quarantine';
import {
  CURRENT_SQLITE_SCHEMA_VERSION,
  HistorySchemaTooNewError,
  JSON_HISTORY_MIGRATION_KEY,
  SqliteHistoryStore,
} from './sqliteStore';
import type {
  HistoryActivitySnapshot,
  HistoryListResult,
  HistoryQuery,
  HistoryQueryService,
  HistoryStoreStatus,
  HistoryTransferResult,
  NotificationListResult,
  NotificationQuery,
  NotificationRecord,
} from './types';

/** 历史文件版本 */
const HISTORY_VERSION = 1;

/**
 * 判断值是否为普通对象
 * @param value 待判断值
 * @returns 是否对象
 */
const isObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

/**
 * 判断值是否为任务快照
 * @param value 待判断值
 * @returns 是否任务快照
 */
const isTaskDto = (value: unknown): value is TaskDto => {
  if (!isObject(value)) {
    return false;
  }
  return (
    typeof value.gid === 'string' &&
    value.gid.length > 0 &&
    typeof value.status === 'string' &&
    typeof value.name === 'string' &&
    typeof value.dir === 'string' &&
    typeof value.totalLength === 'number' &&
    typeof value.completedLength === 'number' &&
    typeof value.downloadSpeed === 'number' &&
    typeof value.uploadSpeed === 'number' &&
    typeof value.connections === 'number' &&
    typeof value.isBt === 'boolean' &&
    typeof value.errorCode === 'string' &&
    typeof value.errorMessage === 'string' &&
    Array.isArray(value.files)
  );
};

/**
 * 判断值是否为历史记录
 * @param value 待判断值
 * @returns 是否历史记录
 */
const isHistoryRecord = (value: unknown): value is HistoryRecord => {
  if (!isObject(value)) {
    return false;
  }
  return (
    isTaskDto(value.task) &&
    typeof value.recordedAt === 'number' &&
    Number.isFinite(value.recordedAt) &&
    value.recordedAt > 0
  );
};

/**
 * 解析历史文件内容，非法内容返回空列表
 * @param raw 原始 JSON 文本
 * @param maxRecords 最大保留条数
 * @returns 历史记录
 */
const parseHistory = (raw: string, maxRecords: number): HistoryRecord[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isObject(parsed) || parsed.version !== HISTORY_VERSION || !Array.isArray(parsed.tasks)) {
      return [];
    }
    return parsed.tasks.filter(isHistoryRecord).slice(0, Math.max(1, maxRecords));
  } catch {
    return [];
  }
};

/**
 * 解析历史数据库路径
 * 未显式配置时从 JSON 历史文件派生同名 .db 文件
 * @param historyFile 历史文件路径
 * @param env 环境变量集合
 * @returns 数据库绝对路径
 */
export const resolveHistoryDbPath = (
  historyFile: string,
  env: NodeJS.ProcessEnv = process.env,
): string => {
  const configured = (env.YUNA_HISTORY_DB_FILE || '').trim();
  if (configured) {
    return path.resolve(process.cwd(), configured);
  }
  const resolved = path.resolve(historyFile);
  const parsed = path.parse(resolved);
  return path.join(parsed.dir, `${parsed.name || 'server-history'}.db`);
};

/** 基于 JSON 文件的历史存储 */
export class FileHistoryStore implements HistoryPersistence {
  /** 历史文件绝对路径 */
  private readonly filePath: string;
  /** 最大保留条数 */
  private readonly maxRecords: number;

  constructor(filePath: string, maxRecords: number) {
    this.filePath = path.resolve(filePath);
    this.maxRecords = Math.max(1, maxRecords);
  }

  /**
   * 读取历史记录
   * @returns 历史记录
   */
  async read(): Promise<HistoryRecord[]> {
    let raw: string;
    try {
      raw = await fs.readFile(this.filePath, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
    return parseHistory(raw, this.maxRecords);
  }

  /**
   * 写入历史记录
   * @param records 历史记录
   */
  async write(records: HistoryRecord[]): Promise<void> {
    const payload = `${JSON.stringify(
      {
        version: HISTORY_VERSION,
        tasks: records.slice(0, this.maxRecords),
      },
      null,
      2,
    )}\n`;
    await writeFileAtomically(this.filePath, payload);
  }

  /**
   * 删除单条历史记录
   * @param gid 任务 GID
   */
  async remove(gid: string): Promise<void> {
    const records = await this.read();
    const next = records.filter((record) => record.task.gid !== gid);
    if (next.length === records.length) {
      return;
    }
    await this.write(next);
  }

  /**
   * 清空历史记录
   */
  async clear(): Promise<void> {
    await fs.rm(this.filePath, { force: true });
  }
}

/** 创建历史存储选项 */
export interface CreateHistoryStoreOptions {
  /** 数据库文件路径 */
  dbFile?: string;
  /** 通知策略 */
  policy?: NoticePolicy;
  /** 数据库打开函数，用于测试注入 */
  openDatabase?: (filePath: string) => SqliteOpenResult;
}

/**
 * JSON + SQLite 混合历史存储
 * SQLite 不可用时自动降级到 JSON，不阻塞下载主流程
 */
export class HybridHistoryStore
  implements HistoryPersistence, HistoryQueryService
{
  /** JSON 存储 */
  private readonly json: FileHistoryStore;
  /** 最大保留条数 */
  private readonly maxRecords: number;
  /** 通知策略，支持运行时更新 */
  private policy: NoticePolicy;
  /** 数据库路径 */
  private readonly dbFile: string;
  /** 数据库打开函数 */
  private readonly openDatabase: (filePath: string) => SqliteOpenResult;
  /** SQLite 存储 */
  private sqlite: SqliteHistoryStore | null = null;
  /** 初始化任务 */
  private ready: Promise<void> | null = null;
  /** 健康状态 */
  private status: HistoryStoreStatus;
  /** 最近一次损坏库隔离结果 */
  private lastQuarantine: QuarantineResult | null = null;
  /** 是否正在执行一键重建 */
  private rebuilding = false;

  constructor(
    filePath: string,
    maxRecords: number,
    options: CreateHistoryStoreOptions = {},
  ) {
    this.json = new FileHistoryStore(filePath, maxRecords);
    this.maxRecords = Math.max(1, maxRecords);
    this.policy = options.policy ?? loadNoticePolicy();
    this.dbFile = path.resolve(
      options.dbFile ?? resolveHistoryDbPath(filePath),
    );
    this.openDatabase = options.openDatabase ?? openSqliteDatabase;
    this.status = {
      sqliteAvailable: false,
      degraded: false,
      driver: 'none',
      dbFile: this.dbFile,
      error: '',
      migrationApplied: false,
      supportedSchemaVersion: CURRENT_SQLITE_SCHEMA_VERSION,
      schemaState: 'unknown',
    };
  }

  /**
   * 更新通知策略，仅影响后续新通知
   * 未初始化时保留策略供后续初始化使用，不抛出异常
   * @param policy 新通知策略
   */
  setNoticePolicy(policy: NoticePolicy): void {
    this.policy = policy;
    if (!this.sqlite) {
      return;
    }
    try {
      this.sqlite.setNoticePolicy(policy);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 按运行时策略写入任意分类通知
   * @param input 通知输入
   * @returns 新通知或 null
   */
  async emitNotification(
    input: NoticeEmitInput,
  ): Promise<NotificationRecord | null> {
    await this.ensureReady();
    if (!this.sqlite) {
      return null;
    }
    try {
      return this.sqlite.emitNotification(input);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return null;
    }
  }

  /**
   * 初始化 SQLite 并迁移 JSON 历史
   */
  private async initialize(): Promise<void> {
    if (!this.rebuilding) {
      this.lastQuarantine = null;
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const opened = this.openDatabase(this.dbFile);
      if (!opened.db) {
        const message = opened.error || 'SQLite 不可用';
        if (attempt === 0 && this.tryQuarantine(message)) {
          continue;
        }
        this.markDegraded(message);
        return;
      }
      try {
        await this.applyOpenedDatabase(opened);
        return;
      } catch (error) {
        try {
          opened.db.close();
        } catch {
          // 关闭失败时保留原始异常
        }
        if (error instanceof HistorySchemaTooNewError) {
          this.status = {
            ...this.status,
            schemaVersion: error.currentVersion,
            supportedSchemaVersion: error.supportedVersion,
            schemaState: 'newer',
          };
          this.markDegraded(error.message);
          return;
        }
        const message = error instanceof Error ? error.message : String(error);
        if (attempt === 0 && this.tryQuarantine(message)) {
          continue;
        }
        this.markDegraded(message);
        return;
      }
    }
  }

  /**
   * 尝试隔离损坏数据库
   * @param message 打开或初始化错误
   * @returns 是否已隔离并需要重试
   */
  private tryQuarantine(message: string): boolean {
    if (!isDatabaseCorruption(message)) {
      return false;
    }
    try {
      const quarantined = quarantineDatabase(this.dbFile);
      if (!quarantined) {
        return false;
      }
      this.lastQuarantine = quarantined;
      logWarn(
        `[yuna-server] 历史数据库已隔离到 ${quarantined.quarantinedPath}`,
      );
      return true;
    } catch (error) {
      logWarn(
        `[yuna-server] 历史数据库隔离失败：${error instanceof Error ? error.message : String(error)}`,
      );
      return false;
    }
  }

  /**
   * 应用已打开的数据库并迁移 JSON 历史
   * @param opened 打开结果
   */
  private async applyOpenedDatabase(opened: SqliteOpenResult): Promise<void> {
    if (!opened.db) {
      throw new Error(opened.error || 'SQLite 不可用');
    }
    const store = new SqliteHistoryStore(opened.db, {
      maxRecords: this.maxRecords,
      policy: this.policy,
    });
    store.init();
    const records = await this.json.read();
    const migrated = store.migrateFromJson(records);
    this.sqlite = store;
    this.status = {
      sqliteAvailable: true,
      degraded: false,
      driver: opened.driver,
      dbFile: this.dbFile,
      error: '',
      migrationApplied:
        migrated || store.hasMigration(JSON_HISTORY_MIGRATION_KEY),
      schemaVersion: store.getSchemaVersion(),
      supportedSchemaVersion: CURRENT_SQLITE_SCHEMA_VERSION,
      schemaState: 'ok',
      quarantineFile: this.lastQuarantine?.quarantinedPath,
      recovered: this.lastQuarantine !== null,
    };
  }

  /**
   * 标记降级并释放 SQLite
   * @param message 降级原因
   */
  private markDegraded(message: string): void {
    logWarn(`[yuna-server] 历史 SQLite 不可用，降级到 JSON：${message}`);
    if (this.sqlite) {
      try {
        this.sqlite.close();
      } catch {
        // 关闭失败时忽略
      }
      this.sqlite = null;
    }
    this.status = {
      ...this.status,
      sqliteAvailable: false,
      degraded: true,
      error: message,
    };
  }

  /**
   * 确保初始化完成
   * @returns 初始化 Promise
   */
  private ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = this.initialize();
    }
    return this.ready;
  }

  /**
   * 读取历史记录
   * @returns 历史记录
   */
  async read(): Promise<HistoryRecord[]> {
    await this.ensureReady();
    if (this.sqlite) {
      try {
        return this.sqlite.readRecords();
      } catch (error) {
        this.markDegraded(
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return this.json.read();
  }

  /**
   * 写入历史记录
   * @param records 历史记录
   */
  async write(records: HistoryRecord[]): Promise<void> {
    await this.ensureReady();
    await this.json.write(records);
    if (!this.sqlite) {
      return;
    }
    try {
      this.sqlite.reconcile(records.slice(0, this.maxRecords));
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 删除单条历史记录
   * @param gid 任务 GID
   */
  async remove(gid: string): Promise<void> {
    await this.ensureReady();
    await this.json.remove(gid);
    if (!this.sqlite) {
      return;
    }
    try {
      this.sqlite.deleteTask(gid);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 清空历史记录
   */
  async clear(): Promise<void> {
    await this.ensureReady();
    await this.json.clear();
    if (!this.sqlite) {
      return;
    }
    try {
      this.sqlite.clearTasks();
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * 分页查询历史
   * @param query 查询参数
   * @returns 历史列表
   */
  async listHistory(query: HistoryQuery): Promise<HistoryListResult> {
    await this.ensureReady();
    if (this.sqlite) {
      try {
        return this.sqlite.listHistory(query);
      } catch (error) {
        this.markDegraded(
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    const records = await this.json.read();
    const filtered = records.filter((record) => {
      if (query.status !== 'all' && record.task.status !== query.status) {
        return false;
      }
      if (query.from !== null && record.recordedAt < query.from) {
        return false;
      }
      if (query.to !== null && record.recordedAt >= query.to) {
        return false;
      }
      return true;
    });
    return {
      tasks: filtered
        .slice(query.offset, query.offset + query.limit)
        .map((record) => record.task),
      total: filtered.length,
      offset: query.offset,
      limit: query.limit,
      status: query.status,
      from: query.from,
      to: query.to,
      degraded: this.status.degraded,
    };
  }

  /**
   * 查询活动快照
   * @param days 天数
   * @param now 当前时间
   * @returns 活动快照
   */
  async listActivity(
    days: number,
    now = Date.now(),
  ): Promise<HistoryActivitySnapshot> {
    await this.ensureReady();
    if (this.sqlite) {
      try {
        return this.sqlite.listActivity(now, days);
      } catch (error) {
        this.markDegraded(
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return buildActivitySnapshot({
      generation: '',
      revision: 0,
      trackingStartedAt: now,
      coverageGapAt: null,
      boundaries: buildActivityDayBoundaries(now, days),
      events: [],
    });
  }

  /**
   * 查询传输统计
   * @param from 起始时间
   * @param to 结束时间
   * @returns 传输统计
   */
  async queryTransfer(
    from: number,
    to: number,
  ): Promise<HistoryTransferResult> {
    await this.ensureReady();
    if (this.sqlite) {
      try {
        return this.sqlite.queryTransfer(from, to);
      } catch (error) {
        this.markDegraded(
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return {
      downloadBytes: 0,
      uploadBytes: 0,
      rangeDownloadBytes: 0,
      rangeUploadBytes: 0,
      trackingStartedAt: Date.now(),
      coverageGapAt: null,
      revision: 0,
      updatedAt: null,
    };
  }

  /**
   * 分页查询通知
   * @param query 查询参数
   * @returns 通知列表
   */
  async listNotifications(
    query: NotificationQuery,
  ): Promise<NotificationListResult> {
    await this.ensureReady();
    if (this.sqlite) {
      try {
        return this.sqlite.listNotifications(query);
      } catch (error) {
        this.markDegraded(
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return {
      notifications: [],
      total: 0,
      unread: 0,
      offset: query.offset,
      limit: query.limit,
      degraded: this.status.degraded,
    };
  }

  /**
   * 查询未读数量
   * @param includeSilent 是否包含静默通知
   * @returns 未读数量
   */
  async countUnread(includeSilent = false): Promise<number> {
    await this.ensureReady();
    if (!this.sqlite) {
      return 0;
    }
    try {
      return this.sqlite.countUnread(includeSilent);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return 0;
    }
  }

  /**
   * 标记单条通知已读
   * @param id 主键
   * @returns 是否有变化
   */
  async markNotificationRead(id: number): Promise<boolean> {
    await this.ensureReady();
    if (!this.sqlite) {
      return false;
    }
    try {
      return this.sqlite.markNotificationRead(id);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  /**
   * 标记全部通知已读
   * @param includeSilent 是否包含静默通知
   * @returns 变更数量
   */
  async markAllNotificationsRead(includeSilent = false): Promise<number> {
    await this.ensureReady();
    if (!this.sqlite) {
      return 0;
    }
    try {
      return this.sqlite.markAllNotificationsRead(includeSilent);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return 0;
    }
  }

  /**
   * 删除单条通知
   * @param id 主键
   * @returns 是否有变化
   */
  async removeNotification(id: number): Promise<boolean> {
    await this.ensureReady();
    if (!this.sqlite) {
      return false;
    }
    try {
      return this.sqlite.removeNotification(id);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return false;
    }
  }

  /**
   * 清空通知
   * @param includeSilent 是否包含静默通知
   * @returns 删除数量
   */
  async clearNotifications(includeSilent = false): Promise<number> {
    await this.ensureReady();
    if (!this.sqlite) {
      return 0;
    }
    try {
      return this.sqlite.clearNotifications(includeSilent);
    } catch (error) {
      this.markDegraded(error instanceof Error ? error.message : String(error));
      return 0;
    }
  }

  /**
   * 查询存储状态
   * @returns 健康状态
   */
  async getStatus(): Promise<HistoryStoreStatus> {
    await this.ensureReady();
    return { ...this.status };
  }

  /**
   * 隔离当前数据库并依据 JSON 历史重建
   * @returns 重建后的健康状态
   */
  async rebuildDatabase(): Promise<HistoryStoreStatus> {
    if (this.sqlite) {
      try {
        this.sqlite.close();
      } catch {
        // 关闭失败时继续隔离
      }
      this.sqlite = null;
    }
    try {
      const quarantined = quarantineDatabase(this.dbFile);
      this.lastQuarantine = quarantined;
      if (quarantined) {
        logWarn(
          `[yuna-server] 历史数据库已隔离到 ${quarantined.quarantinedPath}`,
        );
      }
    } catch (error) {
      this.lastQuarantine = null;
      logWarn(
        `[yuna-server] 历史数据库隔离失败：${error instanceof Error ? error.message : String(error)}`,
      );
    }
    this.ready = null;
    this.rebuilding = true;
    try {
      await this.ensureReady();
    } finally {
      this.rebuilding = false;
    }
    return { ...this.status };
  }

  /**
   * 等待初始化完成，确保关闭前 SQLite 已就绪
   */
  async flush(): Promise<void> {
    await this.ensureReady();
  }

  /**
   * 关闭底层数据库
   */
  close(): void {
    if (!this.sqlite) {
      return;
    }
    try {
      this.sqlite.close();
    } catch {
      // 关闭失败时忽略
    }
    this.sqlite = null;
  }
}

/**
 * 创建历史存储
 * @param filePath 历史文件路径
 * @param maxRecords 最大保留条数
 * @param options 创建选项
 * @returns 历史存储
 */
export const createHistoryStore = (
  filePath: string,
  maxRecords: number,
  options: CreateHistoryStoreOptions = {},
): HybridHistoryStore => {
  return new HybridHistoryStore(filePath, maxRecords, options);
};
