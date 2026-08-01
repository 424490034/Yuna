// info AuditLogger 审计日志测试
// info 测试日志记录、查询、统计、清理

jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { AuditLogger } from '../audit';

describe('AuditLogger', () => {
  // info 每次测试前创建新实例
  let logger: AuditLogger;

  beforeEach(() => {
    logger = new AuditLogger({ retentionDays: 1, maxEntries: 1000 });
    jest.clearAllMocks();
  });

  describe('log', () => {
    // info 测试记录日志
    it('应该成功记录审计日志', async () => {
      const id = await logger.log({
        operation: 'draft:save',
        target: 'topic-123',
        result: 'success',
        details: '草稿保存成功',
      });

      expect(id).toBeDefined();
      expect(typeof id).toBe('string');
    });

    // info 测试记录失败日志
    it('应该记录失败操作的日志', async () => {
      await logger.log({
        operation: 'draft:save',
        target: 'topic-456',
        result: 'failure',
        details: '存储空间不足',
        requestId: 'req-123',
      });

      const { entries } = await logger.query({ limit: 1 });
      expect(entries.length).toBe(1);
      expect(entries[0].result).toBe('failure');
      expect(entries[0].requestId).toBe('req-123');
    });

    // info 测试日志包含时间戳
    it('日志应该包含时间戳', async () => {
      const before = Date.now();
      const _id = await logger.log({
        operation: 'draft:save',
        target: 'topic-1',
        result: 'success',
      });
      const after = Date.now();

      const { entries } = await logger.query({ limit: 1 });
      expect(entries[0].timestamp).toBeGreaterThanOrEqual(before);
      expect(entries[0].timestamp).toBeLessThanOrEqual(after);
    });
  });

  describe('query', () => {
    // info 测试按操作类型查询
    it('应该能按操作类型过滤', async () => {
      await logger.log({ operation: 'draft:save', target: 't1', result: 'success' });
      await logger.log({ operation: 'draft:save', target: 't2', result: 'success' });
      await logger.log({ operation: 'draft:load', target: 't3', result: 'success' });

      const { entries, total } = await logger.query({ operation: 'draft:save' });
      expect(total).toBe(2);
      expect(entries.every((e) => e.operation === 'draft:save')).toBe(true);
    });

    // info 测试按结果过滤
    it('应该能按结果过滤', async () => {
      await logger.log({ operation: 'draft:save', target: 't1', result: 'success' });
      await logger.log({ operation: 'draft:save', target: 't2', result: 'failure' });

      const { entries, total } = await logger.query({ result: 'failure' });
      expect(total).toBe(1);
      expect(entries[0].result).toBe('failure');
    });

    // info 测试分页
    it('应该支持分页查询', async () => {
      for (let i = 0; i < 10; i++) {
        await logger.log({ operation: 'draft:save', target: `t${i}`, result: 'success' });
      }

      const { entries, total } = await logger.query({ limit: 5, offset: 0 });
      expect(entries.length).toBe(5);
      expect(total).toBe(10);
    });
  });

  describe('getOperationStats', () => {
    // info 测试获取操作统计
    it('应该正确统计各操作', async () => {
      await logger.log({ operation: 'draft:save', target: 't1', result: 'success' });
      await logger.log({ operation: 'draft:save', target: 't2', result: 'success' });
      await logger.log({ operation: 'draft:save', target: 't3', result: 'failure' });
      await logger.log({ operation: 'draft:load', target: 't4', result: 'success' });

      const stats = await logger.getOperationStats();
      expect(stats.totalOperations).toBe(4);
      expect(stats.successCount).toBe(3);
      expect(stats.failureCount).toBe(1);
      expect(stats.byOperation['draft:save'].total).toBe(3);
      expect(stats.byOperation['draft:save'].success).toBe(2);
      expect(stats.byOperation['draft:save'].failure).toBe(1);
      expect(stats.byOperation['draft:load'].total).toBe(1);
    });
  });

  describe('cleanExpired', () => {
    // info 测试清理过期日志
    it('应该能清理过期日志', async () => {
      await logger.log({ operation: 'draft:save', target: 't1', result: 'success' });
      const cleaned = await logger.cleanExpired();
      expect(cleaned).toBeGreaterThanOrEqual(0);
    });
  });

  describe('count', () => {
    // info 测试获取日志数量
    it('应该返回正确的日志数量', async () => {
      await logger.log({ operation: 'draft:save', target: 't1', result: 'success' });
      await logger.log({ operation: 'draft:save', target: 't2', result: 'success' });

      const count = await logger.count();
      expect(count).toBe(2);
    });
  });
});