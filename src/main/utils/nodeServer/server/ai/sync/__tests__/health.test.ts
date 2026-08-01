// info SyncHealthCheck 健康检查测试
// info 测试健康检查、快速检查、状态判定

jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { SyncHealthChecker } from '../health';

describe('SyncHealthChecker', () => {
  // info 每次测试前创建新实例
  let checker: SyncHealthChecker;

  beforeEach(() => {
    checker = new SyncHealthChecker();
    jest.clearAllMocks();
  });

  describe('check', () => {
    // info 测试健康检查
    it('应该返回健康状态', async () => {
      const result = await checker.check();
      expect(result.status).toBeDefined();
      expect(result.timestamp).toBeGreaterThan(0);
      expect(result.uptime).toBeGreaterThanOrEqual(0);
      expect(result.storage).toBeDefined();
      expect(result.storage.available).toBe(true);
      expect(result.metrics).toBeDefined();
      expect(result.rateLimiter).toBeDefined();
      expect(result.checks).toBeDefined();
    });

    // info 测试检查包含所有组件
    it('应该检查所有组件（存储、指标、限流）', async () => {
      const result = await checker.check();
      expect(result.checks.storage).toBe(true);
      expect(result.checks.metrics).toBe(true);
      expect(result.checks.rateLimiter).toBe(true);
    });

    // info 测试存储可用
    it('存储可用时应该返回 healthy', async () => {
      const result = await checker.check();
      expect(result.storage.available).toBe(true);
      expect(result.status).toBe('healthy');
    });

    // info 测试指标摘要
    it('应该包含指标摘要', async () => {
      const result = await checker.check();
      expect(result.metrics.totalOperations).toBeGreaterThanOrEqual(0);
      expect(result.metrics.successRate).toBeGreaterThanOrEqual(0);
      expect(result.metrics.avgLatency).toBeGreaterThanOrEqual(0);
    });

    // info 测试限流状态
    it('应该包含限流状态', async () => {
      const result = await checker.check();
      expect(result.rateLimiter.enabled).toBe(true);
      expect(result.rateLimiter.operations).toBeDefined();
      expect(result.rateLimiter.operations['draft:save']).toBeGreaterThanOrEqual(0);
    });
  });

  describe('quickCheck', () => {
    // info 测试快速检查
    it('应该返回快速检查结果', async () => {
      const result = await checker.quickCheck();
      expect(result.healthy).toBe(true);
    });

    // info 测试快速检查无错误
    it('健康时不应该有错误', async () => {
      const result = await checker.quickCheck();
      expect(result.error).toBeUndefined();
    });
  });

  describe('status determination', () => {
    // info 测试健康状态
    it('正常状态应该为 healthy', async () => {
      const result = await checker.check();
      expect(result.status).toBe('healthy');
    });

    // info 测试时间戳
    it('时间戳应该为当前时间附近', async () => {
      const before = Date.now();
      const result = await checker.check();
      const after = Date.now();
      expect(result.timestamp).toBeGreaterThanOrEqual(before);
      expect(result.timestamp).toBeLessThanOrEqual(after + 100);
    });
  });
});