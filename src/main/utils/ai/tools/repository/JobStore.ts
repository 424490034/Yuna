// info 任务持久化存储
// info 使用 better-sqlite3 直接操作，独立于主应用 knex 数据库
// info 数据文件路径：{userData}/knowledge/knowledge.db
import Database from 'better-sqlite3';
import path from 'path';
import fs from 'fs';
import { app } from 'electron';
import { randomUUID } from 'crypto';
import type { Job, JobLane, JobQueueStats, JobStatus, JobType } from './JobTypes';
import { JOB_TYPE_PRIORITY } from './JobTypes';
import { aiLogger } from '../../../logger';

export class JobStore {
  private db: Database.Database;

  constructor() {
    const dbDir = path.join(app.getPath('userData'), 'knowledge');
    fs.mkdirSync(dbDir, { recursive: true });
    const dbPath = path.join(dbDir, 'knowledge.db');
    this.db = new Database(dbPath);
    this.db.pragma('journal_mode = WAL');
    this.initSchema();
    aiLogger.info('[JobStore] 任务存储初始化完成');
  }

  // info 初始化表结构
  private initSchema(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS knowledge_jobs (
        id TEXT PRIMARY KEY,
        type TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        base_id INTEGER NOT NULL,
        item_id TEXT,
        idempotency_key TEXT,
        progress INTEGER NOT NULL DEFAULT 0,
        error TEXT,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        started_at INTEGER,
        completed_at INTEGER,
        retry_count INTEGER NOT NULL DEFAULT 0,
        max_retries INTEGER NOT NULL DEFAULT 3,
        metadata TEXT,
        priority INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_status ON knowledge_jobs(status);
      CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_base_id ON knowledge_jobs(base_id);
      CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_type ON knowledge_jobs(type);
      CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_idempotency_key ON knowledge_jobs(idempotency_key);
      CREATE INDEX IF NOT EXISTS idx_knowledge_jobs_status_base ON knowledge_jobs(status, base_id);
    `);

    // info 兼容旧数据库：新增幂等键列（建表语句在旧库已存在时默认失败）
    try {
      this.db.exec(
        'ALTER TABLE knowledge_jobs ADD COLUMN idempotency_key TEXT',
      );
    } catch {
      // info 列已存在，忽略
    }

    // info 兼容旧数据库：新增优先队列列，旧任务默认最低优先级
    try {
      this.db.exec(
        'ALTER TABLE knowledge_jobs ADD COLUMN priority INTEGER NOT NULL DEFAULT 0',
      );
    } catch {
      // info 列已存在，忽略
    }
  }

  // info 数据库行（snake_case 列）转 Job 对象（camelCase 字段）
  // info SELECT * 返回的列名与 Job 类型不一致，不做映射会导致 maxRetries/baseId 为 undefined（调度循环静默卡死）
  private mapRow(row: Record<string, unknown> | undefined): Job | undefined {
    if (!row) return undefined;

    // info metadata 以 JSON 字符串落库，读出时还原为对象（非法 JSON 容错为 undefined）
    let metadata: Record<string, unknown> | undefined;
    if (typeof row.metadata === 'string' && row.metadata.length > 0) {
      try {
        metadata = JSON.parse(row.metadata) as Record<string, unknown>;
      } catch {
        metadata = undefined;
      }
    } else if (row.metadata && typeof row.metadata === 'object') {
      metadata = row.metadata as Record<string, unknown>;
    }

    return {
      id: row.id as string,
      type: row.type as Job['type'],
      status: row.status as Job['status'],
      baseId: row.base_id as number,
      itemId: (row.item_id as string | null) ?? undefined,
      idempotencyKey: (row.idempotency_key as string | null) ?? undefined,
      progress: (row.progress as number) ?? 0,
      priority: (row.priority as number) ?? 0,
      error: (row.error as string | null) ?? undefined,
      createdAt: row.created_at as number,
      updatedAt: row.updated_at as number,
      startedAt: (row.started_at as number | null) ?? undefined,
      completedAt: (row.completed_at as number | null) ?? undefined,
      retryCount: (row.retry_count as number) ?? 0,
      maxRetries: (row.max_retries as number) ?? 3,
      metadata,
    };
  }

  // info 批量映射查询结果
  private mapRows(rows: Record<string, unknown>[]): Job[] {
    return rows
      .map((row) => this.mapRow(row))
      .filter((job): job is Job => job !== undefined);
  }

  // info 创建任务
  createJob(
    type: JobType,
    baseId: number,
    itemId?: string,
    metadata?: Record<string, unknown>,
    idempotencyKey?: string,
  ): Job {
    // info 幂等性检查：如果提供了 idempotencyKey，查找同 key 的任务
    if (idempotencyKey) {
      const existingJob = this.getJobByIdempotencyKey(idempotencyKey);
      if (existingJob) {
        // info 非终态任务直接返回已有任务，避免重复创建
        if (
          existingJob.status !== 'completed' &&
          existingJob.status !== 'failed' &&
          existingJob.status !== 'cancelled'
        ) {
          aiLogger.info(
            `[JobStore] 幂等性检查命中：idempotencyKey=${idempotencyKey}，返回已有任务 id=${existingJob.id}`,
          );
          return existingJob;
        }
        // info 终态任务：允许创建新任务，仍沿用相同的 idempotencyKey
        aiLogger.info(
          `[JobStore] 幂等性检查：idempotencyKey=${idempotencyKey} 已有终态任务，允许重新创建`,
        );
      }
    }

    const now = Date.now();
    const id = randomUUID();
    const job: Job = {
      id,
      type,
      status: 'pending',
      baseId,
      itemId,
      idempotencyKey,
      progress: 0,
      priority: JOB_TYPE_PRIORITY[type],
      createdAt: now,
      updatedAt: now,
      retryCount: 0,
      maxRetries: 3,
      metadata,
    };

    this.db
      .prepare(
        `INSERT INTO knowledge_jobs (id, type, status, base_id, item_id, idempotency_key, progress, created_at, updated_at, retry_count, max_retries, metadata, priority)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        job.id,
        job.type,
        job.status,
        job.baseId,
        job.itemId || null,
        job.idempotencyKey || null,
        job.progress,
        job.createdAt,
        job.updatedAt,
        job.retryCount,
        job.maxRetries,
        job.metadata ? JSON.stringify(job.metadata) : null,
        job.priority,
      );

    return job;
  }

  // info 更新任务状态
  updateJobStatus(
    id: string,
    status: JobStatus,
    extra?: {
      progress?: number;
      error?: string;
      startedAt?: number;
      completedAt?: number;
      retryCount?: number;
    },
  ): void {
    const sets: string[] = ['status = ?', 'updated_at = ?'];
    const params: (string | number | null)[] = [status, Date.now()];

    if (extra?.progress !== undefined) {
      sets.push('progress = ?');
      params.push(extra.progress);
    }
    if (extra?.error !== undefined) {
      sets.push('error = ?');
      params.push(extra.error);
    }
    if (extra?.startedAt !== undefined) {
      sets.push('started_at = ?');
      params.push(extra.startedAt);
    }
    if (extra?.completedAt !== undefined) {
      sets.push('completed_at = ?');
      params.push(extra.completedAt);
    }
    if (extra?.retryCount !== undefined) {
      sets.push('retry_count = ?');
      params.push(extra.retryCount);
    }

    params.push(id);
    this.db
      .prepare(`UPDATE knowledge_jobs SET ${sets.join(', ')} WHERE id = ?`)
      .run(...params);
  }

  // info 获取待处理任务（按优先级降序、创建时间升序）
  getPendingJobs(limit: number = 10): Job[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM knowledge_jobs WHERE status = ? ORDER BY priority DESC, created_at ASC LIMIT ?',
      )
      .all('pending', limit) as Record<string, unknown>[];
    return this.mapRows(rows);
  }

  // info 按知识库通道获取待处理任务：每个通道最多 perLaneLimit 条，通道按最早排队时间排序
  // info 分通道取数避免单个知识库的深队列把其他知识库挤出调度窗口
  getPendingJobsByLane(options: {
    perLaneLimit: number;
    maxLanes: number;
  }): JobLane[] {
    const laneRows = this.db
      .prepare(
        `SELECT base_id, MIN(created_at) AS oldest_at
         FROM knowledge_jobs
         WHERE status = ?
         GROUP BY base_id
         ORDER BY oldest_at ASC
         LIMIT ?`,
      )
      .all('pending', options.maxLanes) as Array<{
      base_id: number;
      oldest_at: number;
    }>;

    const stmt = this.db.prepare(
      `SELECT * FROM knowledge_jobs
       WHERE status = ? AND base_id = ?
       ORDER BY priority DESC, created_at ASC
       LIMIT ?`,
    );

    return laneRows.map((lane) => ({
      baseId: lane.base_id,
      jobs: this.mapRows(
        stmt.all(
          'pending',
          lane.base_id,
          options.perLaneLimit,
        ) as Record<string, unknown>[],
      ),
    }));
  }

  // info 刷新运行中任务心跳（批量一次 UPDATE，避免逐任务写放大）
  touchHeartbeats(ids: readonly string[], now: number = Date.now()): number {
    if (ids.length === 0) return 0;
    const placeholders = ids.map(() => '?').join(', ');
    const result = this.db
      .prepare(
        `UPDATE knowledge_jobs SET updated_at = ? WHERE status = 'running' AND id IN (${placeholders})`,
      )
      .run(now, ...ids);
    return result.changes;
  }

  // info 复活任务：运行中转换为待处理，清空启动信息与错误，避免重复执行前保留中间态
  reviveJob(id: string, now: number = Date.now()): boolean {
    const result = this.db
      .prepare(
        `UPDATE knowledge_jobs
         SET status = 'pending', progress = 0, started_at = NULL, completed_at = NULL, error = NULL, updated_at = ?
         WHERE id = ?`,
      )
      .run(now, id);
    return result.changes > 0;
  }

  // info 取消滞留待处理任务：仅按最近一次更新时间判定，避免误伤刚复活的任务
  cancelStalePendingJobs(
    cutoff: number,
    now: number,
    error: string,
  ): number {
    const result = this.db
      .prepare(
        `UPDATE knowledge_jobs
         SET status = 'cancelled', error = ?, updated_at = ?, completed_at = ?
         WHERE status = 'pending' AND updated_at < ?`,
      )
      .run(error, now, now, cutoff);
    return result.changes;
  }

  // info 裁剪终态任务：先按保留期删除，再按保留上限淘汰最旧记录
  trimTerminalJobs(options: {
    now: number;
    retentionMs: number;
    maxTerminalRows: number;
  }): { deletedByAge: number; deletedByLimit: number } {
    const cutoff = options.now - options.retentionMs;
    const deletedByAge = this.db
      .prepare(
        `DELETE FROM knowledge_jobs
         WHERE status IN ('completed', 'failed', 'cancelled')
           AND COALESCE(completed_at, updated_at, created_at) < ?`,
      )
      .run(cutoff).changes;

    let deletedByLimit = 0;
    if (options.maxTerminalRows > 0) {
      deletedByLimit = this.db
        .prepare(
          `DELETE FROM knowledge_jobs
           WHERE status IN ('completed', 'failed', 'cancelled')
             AND id NOT IN (
               SELECT id FROM knowledge_jobs
               WHERE status IN ('completed', 'failed', 'cancelled')
               ORDER BY COALESCE(completed_at, updated_at, created_at) DESC
               LIMIT ?
             )`,
        )
        .run(options.maxTerminalRows).changes;
    }

    return { deletedByAge, deletedByLimit };
  }

  // info 队列深度统计：按状态汇总以及按知识库通道汇总
  getQueueStats(): JobQueueStats {
    const statusRows = this.db
      .prepare(
        'SELECT status, COUNT(*) AS count FROM knowledge_jobs GROUP BY status',
      )
      .all() as Array<{ status: JobStatus; count: number }>;

    const counts: Record<JobStatus, number> = {
      pending: 0,
      running: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const row of statusRows) {
      counts[row.status] = row.count;
    }

    const laneRows = this.db
      .prepare(
        `SELECT base_id, status, COUNT(*) AS count
         FROM knowledge_jobs
         WHERE status IN ('pending', 'running')
         GROUP BY base_id, status`,
      )
      .all() as Array<{ base_id: number; status: JobStatus; count: number }>;

    const laneMap = new Map<number, { baseId: number; pending: number; running: number }>();
    for (const row of laneRows) {
      const lane = laneMap.get(row.base_id) ?? {
        baseId: row.base_id,
        pending: 0,
        running: 0,
      };
      if (row.status === 'pending') lane.pending = row.count;
      if (row.status === 'running') lane.running = row.count;
      laneMap.set(row.base_id, lane);
    }

    return {
      pending: counts.pending,
      running: counts.running,
      completed: counts.completed,
      failed: counts.failed,
      cancelled: counts.cancelled,
      total:
        counts.pending +
        counts.running +
        counts.completed +
        counts.failed +
        counts.cancelled,
      lanes: Array.from(laneMap.values()),
    };
  }

  // info 获取运行中任务
  getRunningJobs(): Job[] {
    const rows = this.db
      .prepare('SELECT * FROM knowledge_jobs WHERE status = ?')
      .all('running') as Record<string, unknown>[];
    return this.mapRows(rows);
  }

  // info 根据 ID 获取任务
  getJobById(id: string): Job | undefined {
    const row = this.db
      .prepare('SELECT * FROM knowledge_jobs WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    return this.mapRow(row);
  }

  // info 根据幂等键获取任务
  getJobByIdempotencyKey(key: string): Job | undefined {
    const row = this.db
      .prepare(
        'SELECT * FROM knowledge_jobs WHERE idempotency_key = ? ORDER BY created_at DESC LIMIT 1',
      )
      .get(key) as Record<string, unknown> | undefined;
    return this.mapRow(row);
  }

  // info 根据知识库 ID 获取任务列表
  getJobsByBaseId(baseId: number, limit: number = 50): Job[] {
    const rows = this.db
      .prepare(
        'SELECT * FROM knowledge_jobs WHERE base_id = ? ORDER BY created_at DESC LIMIT ?',
      )
      .all(baseId, limit) as Record<string, unknown>[];
    return this.mapRows(rows);
  }

  // info 清理历史终态任务（默认保留7天）；不删除待处理与运行中任务，避免误删活跃队列
  cleanupOldJobs(days: number = 7): void {
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const result = this.db
      .prepare(
        `DELETE FROM knowledge_jobs
         WHERE status IN ('completed', 'failed', 'cancelled')
           AND COALESCE(completed_at, updated_at, created_at) < ?`,
      )
      .run(cutoff);
    if (result.changes > 0) {
      aiLogger.info(`[JobStore] 清理了 ${result.changes} 条旧任务`);
    }
  }

  // info 关闭数据库连接
  close(): void {
    this.db.close();
  }
}

// info 全局单例
export const jobStore = new JobStore();