import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { aria2Logger } from '../../logger';
import { getUserDataPath } from '../utils/index';
import type {
  BtStorageJournalFile,
  BtStorageJournalPatch,
  BtStorageJournalRecord,
  BtStorageMode,
  BtStorageOperationState,
  BtStoragePhase,
  BtStorageVerification,
} from '../types/btStorage';

/** journal 表名 */
const TABLE_NAME = 'aria2_bt_storage_journal';

/** 默认清理时长（7 天） */
const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/** 终态状态集合 */
const TERMINAL_STATES: BtStorageOperationState[] = [
  'success',
  'error',
  'cancelled',
];

/** 合法操作状态集合 */
const VALID_STATES: BtStorageOperationState[] = [
  'running',
  'success',
  'error',
  'cancelled',
];

/** 合法操作阶段集合 */
const VALID_PHASES: BtStoragePhase[] = [
  'prepared',
  'checking',
  'moving',
  'rebinding',
  'resuming',
  'completed',
  'failed',
  'cancelling',
  'cancelled',
];

/** 合法操作模式集合 */
const VALID_MODES: BtStorageMode[] = ['move', 'locate', 'recheck'];

/** journal 构造参数 */
export interface Aria2StorageJournalOptions {
  /** 可注入的数据库路径 */
  dbPath?: string;
}

/** journal 数据库行结构 */
interface JournalRow {
  /** 操作标识 */
  id: string | null;
  /** 任务 GID */
  taskId: string | null;
  /** 操作模式 */
  mode: string | null;
  /** 种子 info hash */
  infoHash: string | null;
  /** 原任务状态 */
  oldStatus: string | null;
  /** 源父目录 */
  sourceDir: string | null;
  /** 目标父目录 */
  targetDir: string | null;
  /** 原任务根名称 */
  sourceName: string | null;
  /** 目标任务根名称 */
  targetName: string | null;
  /** 源任务根路径 */
  sourceRoot: string | null;
  /** 目标任务根路径 */
  targetRoot: string | null;
  /** 文件搬移条目 JSON */
  files: string | null;
  /** 原任务选项 JSON */
  taskOptions: string | null;
  /** 当前阶段 */
  phase: string | null;
  /** 操作状态 */
  state: string | null;
  /** 新任务 GID */
  newGid: string | null;
  /** 是否恢复任务 */
  resume: number | null;
  /** 文件校验结果 JSON */
  verification: string | null;
  /** 错误信息 */
  error: string | null;
  /** 创建时间 */
  createdAt: number | null;
  /** 更新时间 */
  updatedAt: number | null;
}

/**
 * 规范化操作状态
 * @param value 数据库原始值
 * @returns 合法操作状态
 */
const normalizeState = (value: string | null): BtStorageOperationState => {
  return VALID_STATES.find((state) => state === value) ?? 'error';
};

/**
 * 规范化操作阶段
 * @param value 数据库原始值
 * @returns 合法操作阶段
 */
const normalizePhase = (value: string | null): BtStoragePhase => {
  return VALID_PHASES.find((phase) => phase === value) ?? 'failed';
};

/**
 * 规范化操作模式
 * @param value 数据库原始值
 * @returns 合法操作模式
 */
const normalizeMode = (value: string | null): BtStorageMode => {
  return VALID_MODES.find((mode) => mode === value) ?? 'move';
};

/**
 * 判断字符串是否有效
 * @param value 待判断值
 * @returns 是否字符串
 */
const isString = (value: unknown): value is string => typeof value === 'string';

/**
 * 判断是否为合法文件条目
 * @param value 待判断值
 * @returns 是否文件条目
 */
const isJournalFile = (value: unknown): value is BtStorageJournalFile => {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const item = value as Record<string, unknown>;
  return (
    isString(item.relativePath) &&
    isString(item.source) &&
    isString(item.target) &&
    typeof item.selected === 'boolean' &&
    typeof item.padding === 'boolean'
  );
};

/**
 * 存储操作 journal
 * 负责 BT 存储变更过程的持久化，便于中断后恢复与排查
 */
export default class Aria2StorageJournal {
  /** 数据库路径 */
  private readonly dbPath: string;

  /** 数据库实例 */
  private db: Database.Database | null = null;

  constructor(options: Aria2StorageJournalOptions = {}) {
    this.dbPath =
      options.dbPath ?? resolve(getUserDataPath(), './aria2/storage-journal.db');
  }

  /**
   * 打开数据库并初始化表结构
   */
  open(): void {
    if (this.db) {
      return;
    }

    // 确保数据库目录存在
    const dir = dirname(this.dbPath);
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    const db = new Database(this.dbPath);
    try {
      db.pragma('journal_mode = WAL');
      db.pragma('synchronous = NORMAL');
      this.createTables(db);
    } catch (err) {
      db.close();
      throw err;
    }

    this.db = db;
    aria2Logger.info('[Yuna-Aria2] storage journal opened:', this.dbPath);
  }

  /**
   * 关闭数据库
   */
  close(): void {
    if (!this.db) {
      return;
    }
    try {
      this.db.close();
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] 关闭存储操作 journal 失败:',
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      this.db = null;
    }
  }

  /**
   * 获取数据库是否打开
   * @returns 是否打开
   */
  isOpen(): boolean {
    return this.db !== null;
  }

  /**
   * 新增或覆盖一条 journal 记录
   * @param record journal 记录
   */
  create(record: BtStorageJournalRecord): void {
    if (!this.db) {
      return;
    }

    // 序列化结构化字段后写入
    this.db
      .prepare(
        `INSERT OR REPLACE INTO ${TABLE_NAME} (
          id, taskId, mode, infoHash, oldStatus,
          sourceDir, targetDir, sourceName, targetName, sourceRoot, targetRoot,
          files, taskOptions, phase, state, newGid, resume,
          verification, error, createdAt, updatedAt
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        record.id,
        record.taskId,
        record.mode,
        record.infoHash,
        record.oldStatus,
        record.sourceDir,
        record.targetDir,
        record.sourceName,
        record.targetName,
        record.sourceRoot,
        record.targetRoot,
        JSON.stringify(record.files ?? []),
        JSON.stringify(record.taskOptions ?? {}),
        record.phase,
        record.state,
        record.newGid,
        record.resume ? 1 : 0,
        record.verification ? JSON.stringify(record.verification) : null,
        record.error,
        record.createdAt,
        record.updatedAt,
      );
  }

  /**
   * 更新 journal 记录
   * @param id 操作标识
   * @param patch 允许更新的字段
   */
  update(id: string, patch: BtStorageJournalPatch): void {
    if (!this.db) {
      return;
    }

    // 按需拼装更新字段
    const assignments: string[] = [];
    const values: (string | number | null)[] = [];
    const assign = (column: string, value: string | number | null) => {
      assignments.push(`${column} = ?`);
      values.push(value);
    };

    if (patch.phase !== undefined) {
      assign('phase', patch.phase);
    }
    if (patch.state !== undefined) {
      assign('state', patch.state);
    }
    if (patch.newGid !== undefined) {
      assign('newGid', patch.newGid);
    }
    if (patch.verification !== undefined) {
      assign(
        'verification',
        patch.verification ? JSON.stringify(patch.verification) : null,
      );
    }
    if (patch.error !== undefined) {
      assign('error', patch.error);
    }
    assign('updatedAt', patch.updatedAt ?? Date.now());

    values.push(id);
    this.db
      .prepare(
        `UPDATE ${TABLE_NAME} SET ${assignments.join(', ')} WHERE id = ?`,
      )
      .run(...values);
  }

  /**
   * 查询单条 journal 记录
   * @param id 操作标识
   * @returns journal 记录
   */
  get(id: string): BtStorageJournalRecord | undefined {
    if (!this.db) {
      return undefined;
    }
    const row = this.db
      .prepare(`SELECT * FROM ${TABLE_NAME} WHERE id = ?`)
      .get(id) as JournalRow | undefined;
    return row ? this.mapRow(row) : undefined;
  }

  /**
   * 查询所有运行中的 journal 记录
   * @returns 运行中记录列表
   */
  listRunning(): BtStorageJournalRecord[] {
    if (!this.db) {
      return [];
    }
    const rows = this.db
      .prepare(
        `SELECT * FROM ${TABLE_NAME} WHERE state = 'running' ORDER BY createdAt ASC`,
      )
      .all() as JournalRow[];
    return rows.map((row) => this.mapRow(row));
  }

  /**
   * 删除单条 journal 记录
   * @param id 操作标识
   */
  remove(id: string): void {
    if (!this.db) {
      return;
    }
    this.db.prepare(`DELETE FROM ${TABLE_NAME} WHERE id = ?`).run(id);
  }

  /**
   * 清理终态且超期的记录
   * @param maxAgeMs 最大保留时长
   */
  cleanup(maxAgeMs = DEFAULT_MAX_AGE_MS): void {
    if (!this.db) {
      return;
    }
    const cutoff = Date.now() - maxAgeMs;
    const placeholders = TERMINAL_STATES.map(() => '?').join(', ');
    this.db
      .prepare(
        `DELETE FROM ${TABLE_NAME} WHERE state IN (${placeholders}) AND updatedAt < ?`,
      )
      .run(...TERMINAL_STATES, cutoff);
  }

  /**
   * 创建表与索引
   * @param db 数据库实例
   */
  private createTables(db: Database.Database): void {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${TABLE_NAME} (
        id TEXT PRIMARY KEY,
        taskId TEXT NOT NULL DEFAULT '',
        mode TEXT NOT NULL DEFAULT '',
        infoHash TEXT NOT NULL DEFAULT '',
        oldStatus TEXT NOT NULL DEFAULT '',
        sourceDir TEXT NOT NULL DEFAULT '',
        targetDir TEXT NOT NULL DEFAULT '',
        sourceName TEXT NOT NULL DEFAULT '',
        targetName TEXT NOT NULL DEFAULT '',
        sourceRoot TEXT NOT NULL DEFAULT '',
        targetRoot TEXT NOT NULL DEFAULT '',
        files TEXT NOT NULL DEFAULT '[]',
        taskOptions TEXT NOT NULL DEFAULT '{}',
        phase TEXT NOT NULL DEFAULT 'prepared',
        state TEXT NOT NULL DEFAULT 'running',
        newGid TEXT NOT NULL DEFAULT '',
        resume INTEGER NOT NULL DEFAULT 0,
        verification TEXT,
        error TEXT NOT NULL DEFAULT '',
        createdAt INTEGER NOT NULL DEFAULT 0,
        updatedAt INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_bt_storage_journal_state
        ON ${TABLE_NAME} (state);
      CREATE INDEX IF NOT EXISTS idx_bt_storage_journal_updated_at
        ON ${TABLE_NAME} (updatedAt);
    `);
  }

  /**
   * 将数据库行转换为 journal 记录
   * @param row 数据库行
   * @returns journal 记录
   */
  private mapRow(row: JournalRow): BtStorageJournalRecord {
    const verification = this.parseVerification(row.verification);
    const record: BtStorageJournalRecord = {
      id: String(row.id ?? ''),
      taskId: String(row.taskId ?? ''),
      mode: normalizeMode(row.mode),
      infoHash: String(row.infoHash ?? ''),
      oldStatus: String(row.oldStatus ?? ''),
      sourceDir: String(row.sourceDir ?? ''),
      targetDir: String(row.targetDir ?? ''),
      sourceName: String(row.sourceName ?? ''),
      targetName: String(row.targetName ?? ''),
      sourceRoot: String(row.sourceRoot ?? ''),
      targetRoot: String(row.targetRoot ?? ''),
      files: this.parseFiles(row.files),
      taskOptions: this.parseTaskOptions(row.taskOptions),
      phase: normalizePhase(row.phase),
      state: normalizeState(row.state),
      newGid: String(row.newGid ?? ''),
      resume: Number(row.resume ?? 0) === 1,
      error: String(row.error ?? ''),
      createdAt: Number(row.createdAt ?? 0),
      updatedAt: Number(row.updatedAt ?? 0),
    };
    if (verification) {
      record.verification = verification;
    }
    return record;
  }

  /**
   * 容错解析 JSON
   * @param raw 原始文本
   * @param field 字段名
   * @returns 解析结果或空
   */
  private safeParseJson(raw: string | null, field: string): unknown {
    if (!raw) {
      return null;
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch (err) {
      aria2Logger.warn(
        `[Yuna-Aria2] storage journal 解析 ${field} 失败:`,
        err instanceof Error ? err.message : String(err),
      );
      return null;
    }
  }

  /**
   * 解析文件搬移条目
   * @param raw 原始文本
   * @returns 文件条目列表
   */
  private parseFiles(raw: string | null): BtStorageJournalFile[] {
    const parsed = this.safeParseJson(raw, 'files');
    if (!Array.isArray(parsed)) {
      return [];
    }
    return (parsed as unknown[]).filter(isJournalFile);
  }

  /**
   * 解析任务选项
   * @param raw 原始文本
   * @returns 任务选项
   */
  private parseTaskOptions(raw: string | null): Record<string, string> {
    const parsed = this.safeParseJson(raw, 'taskOptions');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    const options: Record<string, string> = {};
    for (const [key, value] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (typeof value === 'string') {
        options[key] = value;
      }
    }
    return options;
  }

  /**
   * 解析文件校验结果
   * @param raw 原始文本
   * @returns 文件校验结果或空
   */
  private parseVerification(raw: string | null): BtStorageVerification | undefined {
    if (!raw) {
      return undefined;
    }
    const parsed = this.safeParseJson(raw, 'verification');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      aria2Logger.warn(
        '[Yuna-Aria2] storage journal verification 字段格式无效',
      );
      return undefined;
    }
    const value = parsed as Record<string, unknown>;
    if (
      typeof value.complete !== 'boolean' ||
      typeof value.checkedPieces !== 'number' ||
      typeof value.totalPieces !== 'number' ||
      typeof value.validPieces !== 'number' ||
      !Array.isArray(value.missingFiles) ||
      !Array.isArray(value.invalidFiles)
    ) {
      aria2Logger.warn(
        '[Yuna-Aria2] storage journal verification 字段格式无效',
      );
      return undefined;
    }
    return {
      complete: value.complete,
      checkedPieces: value.checkedPieces,
      totalPieces: value.totalPieces,
      validPieces: value.validPieces,
      missingFiles: (value.missingFiles as unknown[]).filter(isString),
      invalidFiles: (value.invalidFiles as unknown[]).filter(isString),
    };
  }
}

/** 默认 journal 实例 */
let defaultJournal: Aria2StorageJournal | null = null;

/**
 * 获取默认 journal 实例
 * 打开失败时保持实例可用，方法会退化为空操作
 * @returns journal 实例
 */
export const getAria2StorageJournal = (): Aria2StorageJournal => {
  if (!defaultJournal) {
    defaultJournal = new Aria2StorageJournal();
  }
  if (!defaultJournal.isOpen()) {
    try {
      defaultJournal.open();
    } catch (err) {
      aria2Logger.warn(
        '[Yuna-Aria2] 打开存储操作 journal 失败:',
        err instanceof Error ? err.message : String(err),
      );
    }
  }
  return defaultJournal;
};

/**
 * 关闭并释放默认 journal 实例
 */
export const closeAria2StorageJournal = (): void => {
  if (!defaultJournal) {
    return;
  }
  defaultJournal.close();
  defaultJournal = null;
};
