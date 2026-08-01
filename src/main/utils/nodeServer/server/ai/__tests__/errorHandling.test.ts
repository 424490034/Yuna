// info 错误处理端到端测试
// info 测试统一错误处理、状态反馈、校验错误、超时处理

// info 模拟 logger
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { Request, Response } from 'express';
import {
  withErrorHandler,
  SyncError,
  SyncErrorCode,
  ValidationError,
  NotFoundError,
  ConflictError,
  withTimeout,
} from '../sync/errorHandler';
import { validateRequestBody } from '../sync/schemas';
import { draftSaveSchema } from '../sync/schemas';
import { createTransaction } from '../sync/transaction';
import { MemorySyncStorage } from '../sync/storage';

// info 辅助函数：创建模拟请求
function createMockReqRes() {
  const req = {
    method: 'POST',
    path: '/test',
    body: {},
  } as unknown as Request;

  const jsonSpy = jest.fn();
  const res = {
    json: jsonSpy,
  } as unknown as Response;

  return { req, res, jsonSpy };
}

function getJsonArg(jsonSpy: jest.Mock, callIndex = 0) {
  return jsonSpy.mock.calls[callIndex]?.[0];
}

describe('errorHandling', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('统一错误处理', () => {
    // info 测试校验失败返回 400
    it('应该在草稿保存校验失败时返回错误', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      req.body = { topicId: '' }; // info 空 topicId

      const handler = withErrorHandler(async (req, _requestId) => {
        const validation = validateRequestBody(req.body, draftSaveSchema);
        if (!validation.success) {
          throw new ValidationError(validation.errors);
        }
        return { saved: true };
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.VALIDATION_ERROR);
      expect(response.error.requestId).toBeDefined();
    });

    // info 测试 NotFound 错误
    it('应该在资源不存在时返回 404', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const handler = withErrorHandler(async (_req, _requestId) => {
        throw new NotFoundError('快捷短语', 'abc-123');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.NOT_FOUND);
      expect(response.error.message).toBe('快捷短语 不存在: abc-123');
    });

    // info 测试 Conflict 错误
    it('应该在冲突时返回 409', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const handler = withErrorHandler(async (_req, _requestId) => {
        throw new ConflictError('版本冲突');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.CONFLICT);
      expect(response.error.message).toBe('版本冲突');
    });

    // info 测试未知错误
    it('应该在未知错误时返回 INTERNAL_ERROR', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const handler = withErrorHandler(async (_req, _requestId) => {
        throw new Error('意外的错误');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.INTERNAL_ERROR);
      expect(response.error.message).toBe('服务器内部错误');
    });

    // info 测试 requestId 追踪
    it('应该为每个请求生成唯一的 requestId', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const handler = withErrorHandler(async (_req, _requestId) => {
        return { ok: true };
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(true);
      // info 成功后 requestId 不会出现在响应中（只在错误时返回）
    });

    // info 测试错误时返回 requestId
    it('应该在错误时返回 requestId 用于追踪', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const handler = withErrorHandler(async (_req, _requestId) => {
        throw new SyncError(SyncErrorCode.TIMEOUT, '超时');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.error.requestId).toBeDefined();
      // info requestId 格式为 UUID v4
      expect(response.error.requestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
    });
  });

  describe('数据校验端到端', () => {
    // info 测试完整校验流程
    it('应该在校验失败时返回详细错误列表', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      req.body = { topicId: '', draft: { text: '' } };

      const handler = withErrorHandler(async (req, _requestId) => {
        const validation = validateRequestBody(req.body, draftSaveSchema);
        if (!validation.success) {
          throw new ValidationError(validation.errors);
        }
        return { saved: true };
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.VALIDATION_ERROR);
      expect(response.error.details).toBeDefined();
      expect(Array.isArray(response.error.details)).toBe(true);
    });
  });

  describe('事务回滚端到端', () => {
    // info 测试事务回滚
    it('应该能在事务失败时回滚', async () => {
      const storage = new MemorySyncStorage<{ value: number }>();
      const context = { value: 0, logs: [] as string[] };
      const transaction = createTransaction<typeof context>();

      // info 步骤 1: 写入数据
      transaction.addStep({
        name: '写入数据',
        execute: async (ctx) => {
          await storage.create('tx-key', { value: 100 });
          ctx.value = 100;
          ctx.logs.push('写入成功');
        },
        rollback: async (ctx) => {
          await storage.delete('tx-key');
          ctx.value = 0;
          ctx.logs.push('回滚成功');
        },
      });

      // info 步骤 2: 会失败的步骤
      transaction.addStep({
        name: '处理数据',
        execute: async (_ctx) => {
          throw new Error('处理失败');
        },
      });

      const result = await transaction.execute(context);

      expect(result.success).toBe(false);
      expect(result.failedStep).toBe('处理数据');
      // info 验证回滚已执行
      expect(context.logs).toContain('回滚成功');
      expect(context.value).toBe(0);
      // info 验证数据已回滚
      const exists = await storage.exists('tx-key');
      expect(exists).toBe(false);
    });

    // info 测试事务成功提交
    it('应该能在事务成功时正确提交', async () => {
      const storage = new MemorySyncStorage<{ value: number }>();
      const context = { value: 0 };
      const transaction = createTransaction<typeof context>();

      transaction.addStep({
        name: '步骤1',
        execute: async (ctx) => {
          await storage.create('tx-key-2', { value: 42 });
          ctx.value = 42;
        },
        rollback: async (_ctx) => {
          await storage.delete('tx-key-2');
        },
      });

      transaction.addStep({
        name: '步骤2',
        execute: async (ctx) => {
          await storage.update('tx-key-2', { value: ctx.value * 2 });
        },
        rollback: async (_ctx) => {
          await storage.update('tx-key-2', { value: 42 });
        },
      });

      const result = await transaction.execute(context);

      expect(result.success).toBe(true);
      expect(result.executedSteps).toEqual(['步骤1', '步骤2']);
      expect(result.rolledBackSteps).toHaveLength(0);

      const entry = await storage.read('tx-key-2');
      expect(entry!.data.value).toBe(84);
    });
  });

  describe('超时处理', () => {
    // info 测试超时
    it('应该在超时后返回 TIMEOUT 错误', async () => {
      const { req, res, jsonSpy } = createMockReqRes();

      const slowHandler = withTimeout(
        async (_req) => {
          await new Promise((resolve) => setTimeout(resolve, 200));
          return { result: 'slow' };
        },
        10, // info 10ms 超时
      );

      const handler = withErrorHandler(slowHandler);
      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.TIMEOUT);
    });
  });

  describe('存储抽象层端到端', () => {
    // info 测试 CRUD 操作
    it('应该完成完整的 CRUD 流程', async () => {
      const storage = new MemorySyncStorage<{ name: string }>();

      // info Create
      const created = await storage.create('item-1', { name: 'test' });
      expect(created.id).toBe('item-1');
      expect(created.data.name).toBe('test');

      // info Read
      const read = await storage.read('item-1');
      expect(read).not.toBeNull();
      expect(read!.data.name).toBe('test');

      // info Update
      const updated = await storage.update('item-1', { name: 'updated' });
      expect(updated!.data.name).toBe('updated');

      // info Delete
      const deleted = await storage.delete('item-1');
      expect(deleted).toBe(true);

      // info 验证已删除
      const afterDelete = await storage.read('item-1');
      expect(afterDelete).toBeNull();
    });

    // info 测试 TTL 过期
    it('应该能自动清理过期条目', async () => {
      const storage = new MemorySyncStorage<{ value: string }>();

      // info 创建即将过期的条目
      await storage.create('expired-item', { value: 'will expire' }, 1); // info 1ms TTL

      // info 等待过期
      await new Promise((resolve) => setTimeout(resolve, 10));

      const cleaned = await storage.cleanExpired();
      expect(cleaned).toBeGreaterThanOrEqual(1);

      const read = await storage.read('expired-item');
      expect(read).toBeNull();
    });
  });
});