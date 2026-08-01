// info 后端同步操作审计日志
// info 记录所有同步操作的详细日志，支持查询和清理

import { v4 as uuidV4 } from 'uuid';
import { MemorySyncStorage, type ISyncStorage } from './storage';
import { aiLogger } from '../../../../logger';

// info 审计日志条目
export interface AuditLogEntry {
  // info 日志 ID
  id: string;
  // info 操作类型
  operation: string;
  // info 操作目标（如 topicId, messageId）
  target: string;
  // info 操作结果
  result: 'success' | 'failure';
  // info 操作详情
  details?: string;
  // info 请求 ID
  requestId?: string;
  // info 操作者（可选）
  operator?: string;
  // info 操作时间
  timestamp: number;
  // info 操作耗时（毫秒）
  duration?: number;
}

// info 审计日志查询选项
export interface AuditLogQueryOptions {
  // info 按操作类型过滤
  operation?: string;
  // info 按结果过滤
  result?: 'success' | 'failure';
  // info 按时间范围过滤（开始时间）
  fromTimestamp?: number;
  // info 按时间范围过滤（结束时间）
  toTimestamp?: number;
  // info 返回条数限制
  limit?: number;
  // info 分页偏移
  offset?: number;
}

// info 审计日志管理器
export class AuditLogger {
  // info 审计日志存储
  private storage: ISyncStorage<AuditLogEntry>;
  // info 日志保留天数
  private retentionDays: number;
  // info 最大日志条目数
  private maxEntries: number;

  constructor(options?: {
    retentionDays?: number;
    maxEntries?: number;
  }) {
    this.storage = new MemorySyncStorage<AuditLogEntry>();
    this.retentionDays = options?.retentionDays ?? 30;
    this.maxEntries = options?.maxEntries ?? 100000;
  }

  // info 记录审计日志
  async log(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): Promise<string> {
    const id = uuidV4();
    const logEntry: AuditLogEntry = {
      ...entry,
      id,
      timestamp: Date.now(),
    };

    try {
      await this.storage.create(id, logEntry, this.retentionDays * 24 * 60 * 60 * 1000);
      aiLogger.debug(
        `[Audit] ${logEntry.operation} → ${logEntry.target}: ${logEntry.result}`,
      );
    } catch {
      // info 审计日志写入失败不阻塞主流程
      aiLogger.warn('[Audit] 写入审计日志失败');
    }

    return id;
  }

  // info 查询审计日志
  async query(options?: AuditLogQueryOptions): Promise<{
    entries: AuditLogEntry[];
    total: number;
  }> {
    const allEntries = await this.storage.list({
      orderBy: 'createdAt',
      orderDirection: 'desc',
    });

    // info 过滤
    let filtered = allEntries.map((e) => e.data);

    if (options?.operation) {
      filtered = filtered.filter((e) => e.operation === options.operation);
    }
    if (options?.result) {
      filtered = filtered.filter((e) => e.result === options.result);
    }
    if (options?.fromTimestamp) {
      filtered = filtered.filter((e) => e.timestamp >= options.fromTimestamp!);
    }
    if (options?.toTimestamp) {
      filtered = filtered.filter((e) => e.timestamp <= options.toTimestamp!);
    }

    const total = filtered.length;

    // info 分页
    if (options?.offset) {
      filtered = filtered.slice(options.offset);
    }
    if (options?.limit) {
      filtered = filtered.slice(0, options.limit);
    }

    return { entries: filtered, total };
  }

  // info 获取操作统计
  async getOperationStats(fromTimestamp?: number): Promise<{
    totalOperations: number;
    successCount: number;
    failureCount: number;
    byOperation: Record<string, { total: number; success: number; failure: number }>;
  }> {
    const allEntries = await this.storage.list();
    let entries = allEntries.map((e) => e.data);

    if (fromTimestamp) {
      entries = entries.filter((e) => e.timestamp >= fromTimestamp);
    }

    const byOperation: Record<string, { total: number; success: number; failure: number }> = {};
    let successCount = 0;
    let failureCount = 0;

    for (const entry of entries) {
      if (!byOperation[entry.operation]) {
        byOperation[entry.operation] = { total: 0, success: 0, failure: 0 };
      }
      byOperation[entry.operation].total++;
      if (entry.result === 'success') {
        byOperation[entry.operation].success++;
        successCount++;
      } else {
        byOperation[entry.operation].failure++;
        failureCount++;
      }
    }

    return {
      totalOperations: entries.length,
      successCount,
      failureCount,
      byOperation,
    };
  }

  // info 清理过期日志
  async cleanExpired(): Promise<number> {
    return this.storage.cleanExpired();
  }

  // info 获取日志数量
  async count(): Promise<number> {
    return this.storage.count();
  }

  // info 清空所有日志
  async clear(): Promise<void> {
    const allEntries = await this.storage.list();
    for (const entry of allEntries) {
      await this.storage.delete(entry.id);
    }
  }
}

// info 全局审计日志单例
export const auditLogger = new AuditLogger();