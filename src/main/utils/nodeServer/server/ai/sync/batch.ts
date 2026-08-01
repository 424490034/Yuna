// info 后端批量操作处理器
// info 支持批量创建、更新、删除操作，提供事务性批量处理

import { v4 as uuidV4 } from 'uuid';
import { ISyncStorage, StorageEntry } from './storage';
import { createTransaction } from './transaction';

// info 批量操作类型
export enum BatchOperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
}

// info 批量操作项
export interface BatchOperationItem<T = unknown> {
  // info 操作类型
  type: BatchOperationType;
  // info 条目 ID
  id: string;
  // info 数据（create/update 时需要）
  data?: T;
  // info TTL（毫秒）
  ttlMs?: number;
}

// info 批量操作结果
export interface BatchOperationResult {
  // info 操作项 ID
  id: string;
  // info 是否成功
  success: boolean;
  // info 错误信息（失败时）
  error?: string;
  // info 操作类型
  type: BatchOperationType;
}

// info 批量操作汇总
export interface BatchResultSummary {
  // info 总操作数
  total: number;
  // info 成功数
  succeeded: number;
  // info 失败数
  failed: number;
  // info 各操作结果
  results: BatchOperationResult[];
}

// info 批量操作处理器
export class BatchProcessor {
  // info 执行批量操作（非事务模式：每个操作独立，失败不中断）
  async executeBatch<T>(
    storage: ISyncStorage<T>,
    operations: BatchOperationItem<T>[],
  ): Promise<BatchResultSummary> {
    const results: BatchOperationResult[] = [];

    for (const op of operations) {
      try {
        switch (op.type) {
          case BatchOperationType.CREATE: {
            if (!op.data) {
              throw new Error('创建操作缺少数据');
            }
            await storage.create(op.id, op.data, op.ttlMs);
            break;
          }
          case BatchOperationType.UPDATE: {
            if (!op.data) {
              throw new Error('更新操作缺少数据');
            }
            await storage.update(op.id, op.data);
            break;
          }
          case BatchOperationType.DELETE: {
            await storage.delete(op.id);
            break;
          }
        }
        results.push({ id: op.id, success: true, type: op.type });
      } catch (error) {
        const errMsg = error instanceof Error ? error.message : String(error);
        results.push({ id: op.id, success: false, error: errMsg, type: op.type });
      }
    }

    return {
      total: operations.length,
      succeeded: results.filter((r) => r.success).length,
      failed: results.filter((r) => !r.success).length,
      results,
    };
  }

  // info 执行事务性批量操作（全部成功或全部回滚）
  async executeBatchTransactional<T>(
    storage: ISyncStorage<T>,
    operations: BatchOperationItem<T>[],
  ): Promise<BatchResultSummary> {
    const transaction = createTransaction<{
      storage: ISyncStorage<T>;
      operations: BatchOperationItem<T>[];
      results: BatchOperationResult[];
      snapshots: Map<string, StorageEntry<T> | null>;
    }>();

    const context = {
      storage,
      operations,
      results: [] as BatchOperationResult[],
      snapshots: new Map<string, StorageEntry<T> | null>(),
    };

    for (const op of operations) {
      const _opId = uuidV4();

      // info 保存快照（用于回滚，深拷贝数据防止后续修改影响快照）
      transaction.addStep({
        name: `快照:${op.id}`,
        execute: async (ctx) => {
          const snapshot = await ctx.storage.read(op.id);
          // info 深拷贝 snapshot 数据，防止后续 update 修改引用
          ctx.snapshots.set(
            op.id,
            snapshot ? { ...snapshot, data: JSON.parse(JSON.stringify(snapshot.data)) } : null,
          );
        },
      });

      switch (op.type) {
        case BatchOperationType.CREATE: {
          if (!op.data) {
            transaction.addStep({
              name: `创建:${op.id}`,
              execute: async () => {
                throw new Error('创建操作缺少数据');
              },
            });
            continue;
          }
          transaction.addStep({
            name: `创建:${op.id}`,
            execute: async (ctx) => {
              await ctx.storage.create(op.id, op.data!);
              ctx.results.push({ id: op.id, success: true, type: op.type });
            },
            rollback: async (ctx) => {
              await ctx.storage.delete(op.id);
            },
          });
          break;
        }
        case BatchOperationType.UPDATE: {
          if (!op.data) {
            transaction.addStep({
              name: `更新:${op.id}`,
              execute: async () => {
                throw new Error('更新操作缺少数据');
              },
            });
            continue;
          }
          transaction.addStep({
            name: `更新:${op.id}`,
            execute: async (ctx) => {
              await ctx.storage.update(op.id, op.data!);
              ctx.results.push({ id: op.id, success: true, type: op.type });
            },
            rollback: async (ctx) => {
              const snapshot = ctx.snapshots.get(op.id);
              if (snapshot) {
                await ctx.storage.update(op.id, snapshot.data);
              }
            },
          });
          break;
        }
        case BatchOperationType.DELETE: {
          transaction.addStep({
            name: `删除:${op.id}`,
            execute: async (ctx) => {
              await ctx.storage.delete(op.id);
              ctx.results.push({ id: op.id, success: true, type: op.type });
            },
            rollback: async (ctx) => {
              const snapshot = ctx.snapshots.get(op.id);
              if (snapshot) {
                await ctx.storage.create(op.id, snapshot.data);
              }
            },
          });
          break;
        }
      }
    }

    const result = await transaction.execute(context);

    if (!result.success) {
      return {
        total: operations.length,
        succeeded: 0,
        failed: operations.length,
        results: operations.map((op) => ({
          id: op.id,
          success: false,
          error: `事务回滚: ${result.error?.message ?? '未知错误'}`,
          type: op.type,
        })),
      };
    }

    return {
      total: operations.length,
      succeeded: context.results.length,
      failed: 0,
      results: context.results,
    };
  }

  // info 校验批量操作数据
  validateBatchOperations<T>(
    operations: BatchOperationItem<T>[],
  ): Array<{ index: number; field: string; message: string }> {
    const errors: Array<{ index: number; field: string; message: string }> = [];

    for (let i = 0; i < operations.length; i++) {
      const op = operations[i];

      // info 校验 ID
      if (!op.id || op.id.trim().length === 0) {
        errors.push({ index: i, field: 'id', message: 'ID 不能为空' });
      }

      // info 校验数据类型
      if (!Object.values(BatchOperationType).includes(op.type)) {
        errors.push({ index: i, field: 'type', message: `不支持的操作类型: ${op.type}` });
      }

      // info 校验 create/update 操作的数据
      if (
        (op.type === BatchOperationType.CREATE ||
          op.type === BatchOperationType.UPDATE) &&
        op.data === undefined
      ) {
        errors.push({
          index: i,
          field: 'data',
          message: `"${op.type}" 操作必须提供 data`,
        });
      }
    }

    return errors;
  }
}

// info 全局批量处理器单例
export const batchProcessor = new BatchProcessor();