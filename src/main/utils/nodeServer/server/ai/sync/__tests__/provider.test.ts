// info 同步服务提供者单元测试
// info 测试 SyncProvider 初始化/销毁/注册存储/事务

// info 模拟 logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { SyncProvider, getSyncProvider, destroySyncProvider } from '../provider';
import { MemorySyncStorage } from '../storage';

describe('SyncProvider', () => {
  afterEach(async () => {
    await destroySyncProvider();
    jest.clearAllMocks();
  });

  describe('初始化', () => {
    // info 测试初始化
    it('应该成功初始化', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();

      expect(provider.isInitialized).toBe(true);
    });

    // info 测试重复初始化
    it('重复初始化不应报错', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();
      await provider.initialize();

      expect(provider.isInitialized).toBe(true);
    });
  });

  describe('注册存储', () => {
    // info 测试注册存储实例
    it('应该成功注册存储实例', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();

      const storage = new MemorySyncStorage<{ value: number }>();
      provider.registerStorage('test-storage', storage);

      // info 验证存储被注册（通过健康检查确认）
      const health = await provider.getHealth();
      expect(health.status).toBe('healthy');
    });
  });

  describe('创建事务', () => {
    // info 测试创建事务
    it('应该创建事务管理器', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();

      const transaction = provider.createTransaction<{ value: number }>();

      expect(transaction).toBeDefined();
      expect(transaction.stepCount).toBe(0);
    });
  });

  describe('获取指标', () => {
    // info 测试获取指标快照
    it('应该返回指标快照', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: true,
        enableAudit: false,
      });

      await provider.initialize();

      const metrics = provider.getMetrics();
      expect(metrics.summary).toHaveProperty('totalOperations');
      expect(metrics.summary).toHaveProperty('totalError');
    });
  });

  describe('获取健康状态', () => {
    // info 测试获取健康状态
    it('应该返回健康状态', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();

      const health = await provider.getHealth();
      expect(health.status).toBeDefined();
      expect(health.timestamp).toBeGreaterThan(0);
    });
  });

  describe('销毁', () => {
    // info 测试销毁
    it('应该成功销毁', async () => {
      const provider = new SyncProvider({
        cleanIntervalMs: 0,
        metricsIntervalMs: 0,
        enableMetrics: false,
        enableAudit: false,
      });

      await provider.initialize();
      expect(provider.isInitialized).toBe(true);

      await provider.destroy();
      expect(provider.isInitialized).toBe(false);
    });
  });

  describe('全局单例', () => {
    // info 测试全局单例
    it('getSyncProvider 应该返回同一实例', () => {
      const p1 = getSyncProvider({ enableMetrics: false });
      const p2 = getSyncProvider({ enableMetrics: false });

      expect(p1).toBe(p2);
    });

    // info 测试销毁全局单例
    it('destroySyncProvider 应该销毁全局实例', async () => {
      const provider = getSyncProvider({ enableMetrics: false });
      await destroySyncProvider();

      expect(provider.isInitialized).toBe(false);
    });
  });
});