// info SyncRateLimiter 限流器测试
// info 测试令牌获取、限流触发、配置、重置

import { SyncRateLimiter } from '../rateLimiter';
import { SyncError, SyncErrorCode } from '../errorHandler';

describe('SyncRateLimiter', () => {
  // info 每次测试前创建新实例
  let limiter: SyncRateLimiter;

  beforeEach(() => {
    limiter = new SyncRateLimiter();
  });

  describe('tryAcquire', () => {
    // info 测试首次获取令牌
    it('首次获取令牌应该成功', async () => {
      limiter.register('draft:save', { maxTokens: 10, refillRate: 5 });
      const result = await limiter.tryAcquire('draft:save');
      expect(result).toBe(true);
    });

    // info 测试令牌耗尽后限流
    it('令牌耗尽后应该被限流', async () => {
      // info 注册操作（maxTokens: 3, refillRate: 0 不自动补充）
      limiter.register('draft:save', { maxTokens: 3, refillRate: 0, tokensPerOperation: 1 });

      // info 消耗 3 个令牌
      expect(await limiter.tryAcquire('draft:save')).toBe(true);
      expect(await limiter.tryAcquire('draft:save')).toBe(true);
      expect(await limiter.tryAcquire('draft:save')).toBe(true);

      // info 第 4 次应该失败
      expect(await limiter.tryAcquire('draft:save')).toBe(false);
    });

    // info 测试自定义令牌消耗
    it('应该支持自定义令牌消耗量', async () => {
      limiter.register('draft:save', { maxTokens: 10, refillRate: 0, tokensPerOperation: 1 });

      // info 消耗 5 个令牌
      const result = await limiter.tryAcquire('draft:save', 5);
      expect(result).toBe(true);

      const available = limiter.getAvailableTokens('draft:save');
      expect(available).toBe(5);
    });

    // info 测试未注册操作使用默认配置
    it('未注册操作应该使用默认配置', async () => {
      const result = await limiter.tryAcquire('unknown:operation');
      expect(result).toBe(true);
    });
  });

  describe('executeWithLimit', () => {
    // info 测试限流执行
    it('未触发限流时应该正常执行', async () => {
      limiter.register('draft:save', { maxTokens: 10, refillRate: 5 });
      const result = await limiter.executeWithLimit('draft:save', async () => 'success');
      expect(result).toBe('success');
    });

    // info 测试触发限流时抛出异常
    it('触发限流时应该抛出 RATE_LIMITED 错误', async () => {
      limiter.register('draft:save', { maxTokens: 1, refillRate: 0 });

      // info 消耗唯一令牌
      await limiter.tryAcquire('draft:save');

      // info 第二次执行应被限流
      await expect(
        limiter.executeWithLimit('draft:save', async () => 'should not reach'),
      ).rejects.toThrow(SyncError);
    });

    // info 测试限流错误包含正确错误码
    it('限流错误应该包含 RATE_LIMITED 错误码', async () => {
      limiter.register('draft:save', { maxTokens: 1, refillRate: 0 });
      await limiter.tryAcquire('draft:save');

      try {
        await limiter.executeWithLimit('draft:save', async () => '');
      } catch (error) {
        expect(error).toBeInstanceOf(SyncError);
        expect((error as SyncError).code).toBe(SyncErrorCode.RATE_LIMITED);
      }
    });
  });

  describe('getAvailableTokens', () => {
    // info 测试获取可用令牌数
    it('未操作时应该返回最大令牌数', () => {
      limiter.register('draft:save', { maxTokens: 10, refillRate: 5 });
      const tokens = limiter.getAvailableTokens('draft:save');
      expect(tokens).toBe(10);
    });

    // info 测试未注册操作返回默认值
    it('未注册操作应该返回默认最大令牌数', () => {
      const tokens = limiter.getAvailableTokens('unknown');
      expect(tokens).toBe(30); // info 默认 maxTokens
    });
  });

  describe('reset', () => {
    // info 测试重置
    it('重置后应该恢复全部令牌', async () => {
      limiter.register('draft:save', { maxTokens: 10, refillRate: 0 });
      await limiter.tryAcquire('draft:save');
      await limiter.tryAcquire('draft:save');

      expect(limiter.getAvailableTokens('draft:save')).toBe(8);

      limiter.reset();
      expect(limiter.getAvailableTokens('draft:save')).toBe(10);
    });

    // info 测试重置特定操作
    it('应该能重置特定操作', async () => {
      limiter.register('draft:save', { maxTokens: 5, refillRate: 0 });
      limiter.register('draft:load', { maxTokens: 5, refillRate: 0 });

      await limiter.tryAcquire('draft:save');
      await limiter.tryAcquire('draft:load');

      limiter.resetOperation('draft:save');
      expect(limiter.getAvailableTokens('draft:save')).toBe(5);
      expect(limiter.getAvailableTokens('draft:load')).toBe(4);
    });
  });
});