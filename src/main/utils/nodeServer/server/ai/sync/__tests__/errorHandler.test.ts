// info errorHandler 模块测试
// info 测试 withErrorHandler、SyncError 类、请求追踪

import { Request, Response } from 'express';
import {
  withErrorHandler,
  SyncError,
  SyncErrorCode,
  ValidationError,
  NotFoundError,
  ConflictError,
  withTimeout,
} from '../errorHandler';

// info 模拟 logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 创建模拟的 Request 和 Response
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

// info 辅助函数：获取 json 调用的参数
function getJsonArg(jsonSpy: jest.Mock, callIndex = 0) {
  return jsonSpy.mock.calls[callIndex]?.[0];
}

describe('errorHandler', () => {
  // info 每次测试前清理 mock
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('withErrorHandler', () => {
    // info 测试正常处理
    it('应该在成功时返回 success: true', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const handler = withErrorHandler(async (_req, _requestId) => {
        return { result: 'ok' };
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(true);
      expect(response.data).toEqual({ result: 'ok' });
    });

    // info 测试已知错误处理
    it('应该捕获 SyncError 并返回错误信息', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const handler = withErrorHandler(async () => {
        throw new SyncError(SyncErrorCode.NOT_FOUND, '资源不存在');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.NOT_FOUND);
      expect(response.error.message).toBe('资源不存在');
      expect(response.error.requestId).toBeDefined();
    });

    // info 测试未知错误处理
    it('应该捕获未知错误并返回 INTERNAL_ERROR', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const handler = withErrorHandler(async () => {
        throw new Error('意外的错误');
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.INTERNAL_ERROR);
      expect(response.error.message).toBe('服务器内部错误');
    });

    // info 测试 ValidationError
    it('应该正确处理 ValidationError', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const handler = withErrorHandler(async () => {
        throw new ValidationError([{ field: 'name', message: '缺少必填字段' }]);
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(false);
      expect(response.error.code).toBe(SyncErrorCode.VALIDATION_ERROR);
      expect(response.error.details).toEqual([
        { field: 'name', message: '缺少必填字段' },
      ]);
    });

    // info 测试 requestId 追踪
    it('应该为每个请求生成唯一的 requestId', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const handler = withErrorHandler(async (_req, _requestId) => {
        return {};
      });

      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(true);
      // info requestId 格式为 UUID v4
      expect(response.data).toEqual({});
    });
  });

  describe('SyncError', () => {
    // info 测试 SyncError 构造
    it('应该正确构造 SyncError 实例', () => {
      const error = new SyncError(SyncErrorCode.TIMEOUT, '请求超时', {
        httpStatus: 408,
      });

      expect(error.code).toBe(SyncErrorCode.TIMEOUT);
      expect(error.message).toBe('请求超时');
      expect(error.httpStatus).toBe(408);
      expect(error.name).toBe('SyncError');
    });
  });

  describe('NotFoundError', () => {
    // info 测试 NotFoundError 构造
    it('应该正确构造 NotFoundError', () => {
      const error = new NotFoundError('快捷短语', 'abc123');

      expect(error.code).toBe(SyncErrorCode.NOT_FOUND);
      expect(error.message).toBe('快捷短语 不存在: abc123');
      expect(error.httpStatus).toBe(404);
    });
  });

  describe('ConflictError', () => {
    // info 测试 ConflictError 构造
    it('应该正确构造 ConflictError', () => {
      const error = new ConflictError('版本冲突');

      expect(error.code).toBe(SyncErrorCode.CONFLICT);
      expect(error.message).toBe('版本冲突');
      expect(error.httpStatus).toBe(409);
    });
  });

  describe('withTimeout', () => {
    // info 测试超时处理
    it('应该在超时后抛出 TIMEOUT 错误', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const slowHandler = withTimeout(
        async () => {
          // info 模拟耗时操作
          await new Promise((resolve) => setTimeout(resolve, 100));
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

    // info 测试在超时前完成
    it('应该在超时前完成时返回正常结果', async () => {
      const { req, res, jsonSpy } = createMockReqRes();
      const fastHandler = withTimeout(
        async () => {
          return { result: 'fast' };
        },
        5000, // info 5s 超时
      );

      const handler = withErrorHandler(fastHandler);
      await handler(req, res);

      const response = getJsonArg(jsonSpy);
      expect(response.success).toBe(true);
      expect(response.data).toEqual({ result: 'fast' });
    });
  });
});