/**
 * @jest-environment node
 */
// info TokenObserver 单元测试
// info 测试 Token 累积统计、cached/reasoning 独立统计、onUsageChange 回调、reset 清零

import { TokenObserver } from '../TokenObserver';
import type { TokenUsage } from '../../../../ai/feature/types';

// info 辅助：创建带 usage 的 mock step
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mockStep(usage: Record<string, number>): any {
  return { usage };
}

describe('TokenObserver', () => {
  // UT-TO01: onStepFinish 累积 Token
  describe('UT-TO01: onStepFinish 累积 Token', () => {
    it('3 次 step 的 Token 应正确累积', () => {
      const observer = new TokenObserver();
      const hooks = observer.toHooks();

      // info 模拟 3 次 step
      hooks.onStepFinish?.(mockStep({ promptTokens: 100, completionTokens: 50, totalTokens: 150 }));
      hooks.onStepFinish?.(mockStep({ promptTokens: 200, completionTokens: 80, totalTokens: 280 }));
      hooks.onStepFinish?.(mockStep({ promptTokens: 50, completionTokens: 20, totalTokens: 70 }));

      const cumulative = observer.getCumulative();
      expect(cumulative.inputTokens).toBe(350); // 100 + 200 + 50
      expect(cumulative.outputTokens).toBe(150); // 50 + 80 + 20
      expect(cumulative.totalTokens).toBe(500); // 150 + 280 + 70
    });
  });

  // UT-TO02: cachedTokens 和 reasoningTokens 独立统计
  describe('UT-TO02: cachedTokens 和 reasoningTokens 独立统计', () => {
    it('cachedInputTokens 和 reasoningTokens 正确映射', () => {
      const observer = new TokenObserver();
      const hooks = observer.toHooks();

      hooks.onStepFinish?.(mockStep({
        inputTokens: 100,
        outputTokens: 50,
        cachedInputTokens: 200,
        reasoningTokens: 30,
        totalTokens: 150
      }));

      const cumulative = observer.getCumulative();
      expect(cumulative.inputTokens).toBe(100);
      expect(cumulative.outputTokens).toBe(50);
      expect(cumulative.cachedTokens).toBe(200);
      expect(cumulative.reasoningTokens).toBe(30);
      expect(cumulative.totalTokens).toBe(150);
    });

    it('无 usage 数据时不累积', () => {
      const observer = new TokenObserver();
      const hooks = observer.toHooks();

      hooks.onStepFinish?.(mockStep({}));

      const cumulative = observer.getCumulative();
      expect(cumulative.inputTokens).toBe(0);
      expect(cumulative.outputTokens).toBe(0);
    });
  });

  // UT-TO03: onUsageChange 回调触发
  describe('UT-TO03: onUsageChange 回调触发', () => {
    it('每次 step 完成回调被触发', () => {
      const callbackLog: TokenUsage[] = [];
      const observer = new TokenObserver((usage) => {
        callbackLog.push(usage);
      });
      const hooks = observer.toHooks();

      hooks.onStepFinish?.(mockStep({ promptTokens: 100, completionTokens: 50, totalTokens: 150 }));
      hooks.onStepFinish?.(mockStep({ promptTokens: 200, completionTokens: 80, totalTokens: 280 }));

      expect(callbackLog.length).toBe(2);
      expect(callbackLog[0].totalTokens).toBe(150);
      expect(callbackLog[1].totalTokens).toBe(430); // 150 + 280 = 430 累积
    });

    it('无 onUsageChange 回调时不报错', () => {
      const observer = new TokenObserver(); // 无回调
      const hooks = observer.toHooks();

      expect(() => {
        hooks.onStepFinish?.(mockStep({ promptTokens: 100, completionTokens: 50, totalTokens: 150 }));
      }).not.toThrow();
    });
  });

  // UT-TO04: reset 清零
  describe('UT-TO04: reset 清零', () => {
    it('reset 后累积数据归零', () => {
      const observer = new TokenObserver();
      const hooks = observer.toHooks();

      hooks.onStepFinish?.(mockStep({ promptTokens: 100, completionTokens: 50, totalTokens: 150 }));
      hooks.onStepFinish?.(mockStep({ promptTokens: 200, completionTokens: 80, totalTokens: 280 }));

      // info 重置前有数据
      expect(observer.getCumulative().totalTokens).toBe(430);

      observer.reset();

      // info 重置后全零
      const zero = observer.getCumulative();
      expect(zero.inputTokens).toBe(0);
      expect(zero.outputTokens).toBe(0);
      expect(zero.cachedTokens).toBe(0);
      expect(zero.reasoningTokens).toBe(0);
      expect(zero.totalTokens).toBe(0);
    });
  });
});
