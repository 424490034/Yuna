// info 同步系统管理端点处理器
// info 提供健康检查、指标查询、批量操作、审计日志查询

import { syncHealthChecker } from './sync/health';
import { syncMetrics } from './sync/metrics';
import { batchProcessor, BatchOperationItem } from './sync/batch';
import { auditLogger } from './sync/audit';
import { MemorySyncStorage } from './sync/storage';
import { ValidationError } from './sync/errorHandler';
import { validateRequestBody } from './sync/schemas';
import { z } from 'zod';

// info 健康检查请求（无参数）
const healthCheckSchema = z.object({});

// info 指标查询请求
const metricsQuerySchema = z.object({
  // info 操作名称过滤（可选）
  operation: z.string().optional(),
});

// info 批量操作请求
const batchOperationSchema = z.object({
  // info 批量操作项列表
  operations: z.array(
    z.object({
      type: z.enum(['create', 'update', 'delete']),
      id: z.string().min(1),
      data: z.record(z.string(), z.unknown()).optional(),
      ttlMs: z.number().int().positive().optional(),
    }),
  ).min(1).max(100),
  // info 是否使用事务模式
  transactional: z.boolean().optional().default(false),
});

// info 审计日志查询请求
const auditQuerySchema = z.object({
  operation: z.string().optional(),
  result: z.enum(['success', 'failure']).optional(),
  fromTimestamp: z.number().optional(),
  toTimestamp: z.number().optional(),
  limit: z.number().int().min(1).max(1000).optional().default(50),
  offset: z.number().int().min(0).optional().default(0),
});

// info 审计日志统计请求
const auditStatsSchema = z.object({
  fromTimestamp: z.number().optional(),
});

// info 健康检查处理器
export async function syncHealthHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  const validation = validateRequestBody(requestBody.body, healthCheckSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  return syncHealthChecker.check();
}

// info 指标查询处理器
export async function syncMetricsHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  const validation = validateRequestBody(requestBody.body, metricsQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { operation } = validation.data;

  if (operation) {
    const opMetrics = syncMetrics.getOperationMetrics(operation);
    return {
      operation,
      metrics: opMetrics,
      uptime: syncMetrics.getUptime(),
    };
  }

  return {
    snapshot: syncMetrics.getSnapshot(),
    uptime: syncMetrics.getUptime(),
  };
}

// info 批量操作处理器
export async function syncBatchHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  const validation = validateRequestBody(requestBody.body, batchOperationSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  const { operations, transactional } = validation.data;

  // info 校验批量操作数据
  const batchErrors = batchProcessor.validateBatchOperations(operations as BatchOperationItem[]);
  if (batchErrors.length > 0) {
    throw new ValidationError(batchErrors);
  }

  // info 使用通用存储
  const storage = new MemorySyncStorage<Record<string, unknown>>();

  if (transactional) {
    return batchProcessor.executeBatchTransactional(
      storage,
      operations as BatchOperationItem<Record<string, unknown>>[],
    );
  }

  return batchProcessor.executeBatch(
    storage,
    operations as BatchOperationItem<Record<string, unknown>>[],
  );
}

// info 审计日志查询处理器
export async function syncAuditQueryHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  const validation = validateRequestBody(requestBody.body, auditQuerySchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  return auditLogger.query(validation.data);
}

// info 审计日志统计处理器
export async function syncAuditStatsHandler({
  requestBody,
}: {
  requestBody: { body: unknown };
}) {
  const validation = validateRequestBody(requestBody.body, auditStatsSchema);
  if (!validation.success) {
    throw new ValidationError(validation.errors);
  }

  return auditLogger.getOperationStats(validation.data.fromTimestamp);
}