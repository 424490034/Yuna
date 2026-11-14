import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import Database from 'better-sqlite3';
import { getUserDataPath } from '../utils';
import type {
  LegacyImportReport,
  LegacyLedgerRecord,
  LegacyRunStage,
} from './types';

/** 运行表名 */
const RUN_TABLE = 'aria2_legacy_import_runs';

/** 账本表名 */
const LEDGER_TABLE = 'aria2_legacy_import_ledger';

/** 合法运行阶段 */
const VALID_STAGES: LegacyRunStage[] = [
  'backing-up',
  'committing',
  'completed',
  'cancelled',
  'failed',
];

/** 迁移存储接口 */
export interface LegacyImportStoreLike {
  /** 将中断运行标记为失败 */
  markInterruptedRuns(): void;
  /** 保存运行记录 */
  saveRun(input: {
    runId: string;
    sourceId: string;
    snapshotDigest: string;
    backupPath: string;
    report: LegacyImportReport;
    createdAt: number;
  }): void;
  /** 更新运行报告 */
  updateReport(
    runId: string,
    report: LegacyImportReport,
    backupPath?: string,
  ): void;
  /** 读取运行报告 */
  getRun(runId: string): LegacyImportReport | null;
  /** 读取来源账本 */
  getLedgerMap(sourceId: string): Map<string, LegacyLedgerRecord>;
  /** 按任务 GID 查询账本 */
  getLedgerByTaskId(taskId: string): LegacyLedgerRecord | null;
  /** 写入或更新账本 */
  upsertLedger(record: LegacyLedgerRecord): void;
  /** 更新账本激活状态 */
  markActivation(
    taskId: string,
    activation: LegacyLedgerRecord['activation'],
  ): void;
  /** 关闭存储 */
  close(): void;
}

/** 存储构造参数 */
export interface LegacyImportStoreOptions {
  /** 可注入数据库路径 */
  dbPath?: string;
}

/** 运行记录行 */
interface RunRow {
  /** 运行标识 */
  run_id: string;
  /** 报告 JSON */
  report: string;
}

/** 账本记录行 */
interface LedgerRow {
  /** 来源标识 */
  source_id: string;
  /** 条目键 */
  item_key: string;
  /** 条目摘要 */
  entry_digest: string;
  /** 任务 GID */
  task_id: string;
  /** 激活状态 */
  activation: string;
  /** 记录状态 */
  state: string;
}

/**
 * 规范化运行阶段
 * @param value 原始值
 * @returns 合法阶段
 */
const normalizeStage = (value: unknown): LegacyRunStage =>
  VALID_STAGES.find((stage) => stage === value) ?? 'failed';

/**
 * 规范化激活状态
 * @param value 原始值
 * @returns 合法激活状态
 */
const normalizeActivation = (
  value: unknown,
): LegacyLedgerRecord['activation'] =>
  value === 'active' || value === 'activating' ? value : 'inactive';

/**
 * 规范化记录状态
 * @param value 原始值
 * @returns 合法记录状态
 */
const normalizeState = (value: unknown): LegacyLedgerRecord['state'] =>
  value === 'deleted' ? 'deleted' : 'imported';

/**
 * 创建内存存储
 * 用于测试与无数据库环境，行为与持久化存储一致
 * @returns 内存存储
 */
export const createMemoryLegacyImportStore =
  (): LegacyImportStoreLike => {
    const runs = new Map<
      string,
      { report: LegacyImportReport; backupPath: string }
    >();
    const ledger = new Map<string, LegacyLedgerRecord>();
    const ledgerKey = (sourceId: string, itemKey: string): string =>
      `${sourceId}\0${itemKey}`;
    return {
      markInterruptedRuns: () => {
        for (const entry of runs.values()) {
          if (
            entry.report.stage !== 'backing-up' &&
            entry.report.stage !== 'committing'
          ) {
            continue;
          }
          entry.report.stage = 'failed';
          for (const item of entry.report.items) {
            if (item.outcome === 'unprocessed') {
              item.outcome = 'failed';
              item.reason = 'stopped';
            }
          }
        }
      },
      saveRun: (input) => {
        runs.set(input.runId, {
          report: input.report,
          backupPath: input.backupPath,
        });
      },
      updateReport: (runId, report, backupPath) => {
        const current = runs.get(runId);
        if (!current) {
          return;
        }
        runs.set(runId, {
          report,
          backupPath: backupPath ?? current.backupPath,
        });
      },
      getRun: (runId) => runs.get(runId)?.report ?? null,
      getLedgerMap: (sourceId) => {
        const result = new Map<string, LegacyLedgerRecord>();
        for (const record of ledger.values()) {
          if (record.sourceId === sourceId) {
            result.set(record.itemKey, record);
          }
        }
        return result;
      },
      getLedgerByTaskId: (taskId) => {
        for (const record of ledger.values()) {
          if (record.taskId === taskId) {
            return record;
          }
        }
        return null;
      },
      upsertLedger: (record) => {
        ledger.set(ledgerKey(record.sourceId, record.itemKey), record);
      },
      markActivation: (taskId, activation) => {
        for (const [key, record] of ledger) {
          if (record.taskId === taskId) {
            ledger.set(key, { ...record, activation });
          }
        }
      },
      close: () => {
        runs.clear();
        ledger.clear();
      },
    };
  };

/**
 * 旧版迁移存储
 * 负责运行报告与导入账本的持久化
 */
export class LegacyImportStore implements LegacyImportStoreLike {
  /** 数据库路径 */
  private readonly dbPath: string;

  /** 数据库实例 */
  private db: Database.Database | null = null;

  constructor(options: LegacyImportStoreOptions = {}) {
    this.dbPath =
      options.dbPath ??
      resolve(getUserDataPath(), './aria2/legacy-import.db');
    this.open();
  }

  /**
   * 打开数据库并初始化表结构
   */
  open(): void {
    if (this.db) {
      return;
    }
    if (this.dbPath !== ':memory:') {
      const directory = dirname(this.dbPath);
      if (!existsSync(directory)) {
        mkdirSync(directory, { recursive: true });
      }
    }
    const db = new Database(this.dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('synchronous = NORMAL');
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${RUN_TABLE} (
        run_id TEXT PRIMARY KEY,
        source_id TEXT NOT NULL DEFAULT '',
        snapshot_digest TEXT NOT NULL DEFAULT '',
        backup_path TEXT NOT NULL DEFAULT '',
        report TEXT NOT NULL DEFAULT '{}',
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_legacy_import_runs_created
        ON ${RUN_TABLE} (created_at);
      CREATE TABLE IF NOT EXISTS ${LEDGER_TABLE} (
        source_id TEXT NOT NULL,
        item_key TEXT NOT NULL,
        entry_digest TEXT NOT NULL DEFAULT '',
        task_id TEXT NOT NULL DEFAULT '',
        activation TEXT NOT NULL DEFAULT 'inactive',
        state TEXT NOT NULL DEFAULT 'imported',
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (source_id, item_key)
      );
      CREATE INDEX IF NOT EXISTS idx_legacy_import_ledger_task
        ON ${LEDGER_TABLE} (task_id);
    `);
    this.db = db;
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
    } finally {
      this.db = null;
    }
  }

  /**
   * 保存运行记录
   * @param input 运行输入
   */
  saveRun(input: {
    runId: string;
    sourceId: string;
    snapshotDigest: string;
    backupPath: string;
    report: LegacyImportReport;
    createdAt: number;
  }): void {
    if (!this.db) {
      return;
    }
    this.db
      .prepare(
        `INSERT INTO ${RUN_TABLE}
          (run_id, source_id, snapshot_digest, backup_path, report, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(run_id) DO UPDATE SET
          source_id=excluded.source_id,
          snapshot_digest=excluded.snapshot_digest,
          backup_path=excluded.backup_path,
          report=excluded.report,
          updated_at=excluded.updated_at`,
      )
      .run(
        input.runId,
        input.sourceId,
        input.snapshotDigest,
        input.backupPath,
        JSON.stringify(input.report),
        input.createdAt,
        input.createdAt,
      );
  }

  /**
   * 更新运行报告
   * @param runId 运行标识
   * @param report 报告
   * @param backupPath 备份目录
   */
  updateReport(
    runId: string,
    report: LegacyImportReport,
    backupPath?: string,
  ): void {
    if (!this.db) {
      return;
    }
    if (backupPath !== undefined) {
      this.db
        .prepare(
          `UPDATE ${RUN_TABLE} SET report=?, backup_path=?, updated_at=? WHERE run_id=?`,
        )
        .run(JSON.stringify(report), backupPath, Date.now(), runId);
      return;
    }
    this.db
      .prepare(`UPDATE ${RUN_TABLE} SET report=?, updated_at=? WHERE run_id=?`)
      .run(JSON.stringify(report), Date.now(), runId);
  }

  /**
   * 读取运行报告
   * @param runId 运行标识
   * @returns 报告或 null
   */
  getRun(runId: string): LegacyImportReport | null {
    if (!this.db) {
      return null;
    }
    const row = this.db
      .prepare(`SELECT report FROM ${RUN_TABLE} WHERE run_id=?`)
      .get(runId) as { report: string } | undefined;
    if (!row) {
      return null;
    }
    try {
      const parsed = JSON.parse(row.report) as LegacyImportReport;
      return { ...parsed, stage: normalizeStage(parsed.stage) };
    } catch {
      return null;
    }
  }

  /**
   * 将中断的运行标记为失败
   */
  markInterruptedRuns(): void {
    if (!this.db) {
      return;
    }
    const rows = this.db
      .prepare(`SELECT run_id, report FROM ${RUN_TABLE}`)
      .all() as RunRow[];
    for (const row of rows) {
      let report: LegacyImportReport;
      try {
        report = JSON.parse(row.report) as LegacyImportReport;
      } catch {
        continue;
      }
      if (report.stage !== 'backing-up' && report.stage !== 'committing') {
        continue;
      }
      report.stage = 'failed';
      for (const item of report.items) {
        if (item.outcome === 'unprocessed') {
          item.outcome = 'failed';
          item.reason = 'stopped';
        }
      }
      this.updateReport(row.run_id, report);
    }
  }

  /**
   * 读取来源账本
   * @param sourceId 来源标识
   * @returns 账本映射
   */
  getLedgerMap(sourceId: string): Map<string, LegacyLedgerRecord> {
    const result = new Map<string, LegacyLedgerRecord>();
    if (!this.db) {
      return result;
    }
    const rows = this.db
      .prepare(`SELECT * FROM ${LEDGER_TABLE} WHERE source_id=?`)
      .all(sourceId) as LedgerRow[];
    for (const row of rows) {
      result.set(row.item_key, this.mapLedgerRow(row));
    }
    return result;
  }

  /**
   * 按任务 GID 查询账本
   * @param taskId 任务 GID
   * @returns 账本记录或 null
   */
  getLedgerByTaskId(taskId: string): LegacyLedgerRecord | null {
    if (!this.db) {
      return null;
    }
    const row = this.db
      .prepare(`SELECT * FROM ${LEDGER_TABLE} WHERE task_id=?`)
      .get(taskId) as LedgerRow | undefined;
    return row ? this.mapLedgerRow(row) : null;
  }

  /**
   * 写入或更新账本
   * @param record 账本记录
   */
  upsertLedger(record: LegacyLedgerRecord): void {
    if (!this.db) {
      return;
    }
    const now = Date.now();
    this.db
      .prepare(
        `INSERT INTO ${LEDGER_TABLE}
          (source_id, item_key, entry_digest, task_id, activation, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(source_id, item_key) DO UPDATE SET
          entry_digest=excluded.entry_digest,
          task_id=excluded.task_id,
          activation=excluded.activation,
          state=excluded.state,
          updated_at=excluded.updated_at`,
      )
      .run(
        record.sourceId,
        record.itemKey,
        record.entryDigest,
        record.taskId,
        record.activation,
        record.state,
        now,
        now,
      );
  }

  /**
   * 更新账本激活状态
   * @param taskId 任务 GID
   * @param activation 激活状态
   */
  markActivation(
    taskId: string,
    activation: LegacyLedgerRecord['activation'],
  ): void {
    if (!this.db) {
      return;
    }
    this.db
      .prepare(
        `UPDATE ${LEDGER_TABLE} SET activation=?, updated_at=? WHERE task_id=?`,
      )
      .run(activation, Date.now(), taskId);
  }

  /**
   * 将数据库行映射为账本记录
   * @param row 数据库行
   * @returns 账本记录
   */
  private mapLedgerRow(row: LedgerRow): LegacyLedgerRecord {
    return {
      sourceId: row.source_id,
      itemKey: row.item_key,
      entryDigest: row.entry_digest,
      taskId: row.task_id,
      activation: normalizeActivation(row.activation),
      state: normalizeState(row.state),
    };
  }
}
