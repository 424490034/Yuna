/**
 * @jest-environment node
 */
// info HooksRunner 单元测试
// info 测试多 hooks 合并、顺序执行、异常隔离、prepareStep 链、onError 决策

// info mock logger 避免 Electron 依赖链加载失败
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import { HooksRunner } from '../HooksRunner';
import type {
  AgentLoopHooks,
  ErrorContext,
} from '../../../../ai/feature/types';

// info 辅助：创建带计数的 mock hook
function createCountingHook(_name: string): {
  hook: Partial<AgentLoopHooks>;
  getCount: () => number;
} {
  let count = 0;
  return {
    hook: {
      onStart: () => {
        count++;
      },
      onFinish: () => {
        count++;
      },
    },
    getCount: () => count,
  };
}

// info 辅助：创建会抛错的 hook
function createThrowingHook(name: string): Partial<AgentLoopHooks> {
  return {
    onStart: () => {
      throw new Error(`${name} onStart error`);
    },
    onFinish: () => {
      throw new Error(`${name} onFinish error`);
    },
  };
}

describe('HooksRunner', () => {
  // UT-HR01: 按顺序执行 hooks
  describe('UT-HR01: 按顺序执行 hooks', () => {
    it('3 个 hooks 的 onStart 按注册顺序依次执行', async () => {
      const h1 = createCountingHook('h1');
      const h2 = createCountingHook('h2');
      const h3 = createCountingHook('h3');

      const runner = new HooksRunner([h1.hook, h2.hook, h3.hook]);
      await runner.runOnStart();

      expect(h1.getCount()).toBe(1);
      expect(h2.getCount()).toBe(1);
      expect(h3.getCount()).toBe(1);

      // info 验证空 hooks 不抛错（UT-HR03）
      const emptyRunner = new HooksRunner([]);
      await expect(emptyRunner.runOnStart()).resolves.toBeUndefined();
    });
  });

  // UT-HR02: 钩子异常隔离
  describe('UT-HR02: 钩子异常隔离', () => {
    it('第 2 个 hook 抛错，第 1 和第 3 个正常执行', async () => {
      const h1 = createCountingHook('h1');
      const throwing = createThrowingHook('errorHook');
      const h3 = createCountingHook('h3');

      const runner = new HooksRunner([
        h1.hook,
        { onStart: throwing.onStart },
        h3.hook,
      ]);

      // info 不应抛异常
      await expect(runner.runOnStart()).resolves.toBeUndefined();

      expect(h1.getCount()).toBe(1);
      expect(h3.getCount()).toBe(1);
    });

    it('runOnFinish 异常隔离', async () => {
      const h1 = createCountingHook('h1');
      const throwing = createThrowingHook('errorHook');
      const h3 = createCountingHook('h3');

      const runner = new HooksRunner([
        h1.hook,
        { onFinish: throwing.onFinish },
        h3.hook,
      ]);

      await expect(runner.runOnFinish()).resolves.toBeUndefined();

      expect(h1.getCount()).toBe(1);
      expect(h3.getCount()).toBe(1);
    });
  });

  // UT-HR03: 空 hooks 数组
  describe('UT-HR03: 空 hooks 数组', () => {
    it('空 hooks 数组不抛异常', async () => {
      const runner = new HooksRunner([]);

      await expect(runner.runOnStart()).resolves.toBeUndefined();
      await expect(runner.runOnFinish()).resolves.toBeUndefined();
      expect(runner.getPrepareStep()).toBeUndefined();
    });
  });

  // UT-HR04: prepareStep 返回第一个非空
  describe('UT-HR04: prepareStep 链', () => {
    it('3 个 hooks 各自返回不同的 prepareStep，合并后 last-wins', async () => {
      type PrepareFn = NonNullable<AgentLoopHooks['prepareStep']>;

      const hook1: Partial<AgentLoopHooks> = {
        prepareStep: (async () => ({
          temperature: 0.5,
        })) as unknown as PrepareFn,
      };
      const hook2: Partial<AgentLoopHooks> = {
        prepareStep: (async () => ({
          maxOutputTokens: 100,
        })) as unknown as PrepareFn,
      };
      const hook3: Partial<AgentLoopHooks> = {
        prepareStep: (async () => ({
          temperature: 0.8,
        })) as unknown as PrepareFn,
      };

      const runner = new HooksRunner([hook1, hook2, hook3]);
      const prepareStep = runner.getPrepareStep();

      expect(prepareStep).toBeDefined();

      // info last-wins: merge all results
      const result = await prepareStep!(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        {} as any,
      );

      expect(result).toBeDefined();
      // info shallow merge: temperature last-wins = 0.8, maxOutputTokens comes from hook2
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((result as any).temperature).toBe(0.8);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      expect((result as any).maxOutputTokens).toBe(100);
    });

    it('单个 hook 有 prepareStep 时直接返回', () => {
      type PrepareFn = NonNullable<AgentLoopHooks['prepareStep']>;
      const hook1: Partial<AgentLoopHooks> = {
        prepareStep: (async () => ({
          temperature: 0.7,
        })) as unknown as PrepareFn,
      };

      const runner = new HooksRunner([hook1]);
      expect(runner.getPrepareStep()).toBeDefined();
    });

    it('无 prepareStep 返回 undefined', () => {
      const runner = new HooksRunner([]);
      expect(runner.getPrepareStep()).toBeUndefined();
    });
  });

  // UT-HR05: onError 收集决定
  describe('UT-HR05: onError 收集决定', () => {
    type OnErrorFn = NonNullable<AgentLoopHooks['onError']>;

    it('3 个 hooks 分别返回 abort/retry/abort，最终返回 retry', async () => {
      const hook1: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'abort') as OnErrorFn,
      };
      const hook2: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'retry') as OnErrorFn,
      };
      const hook3: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'abort') as OnErrorFn,
      };

      const runner = new HooksRunner([hook1, hook2, hook3]);
      const ctx: ErrorContext = { error: new Error('test') };
      const result = await runner.runOnError(ctx);

      expect(result).toBe('retry');
    });

    it('所有 hooks 返回 abort，最终返回 abort', async () => {
      const hook1: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'abort') as OnErrorFn,
      };
      const hook2: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'abort') as OnErrorFn,
      };

      const runner = new HooksRunner([hook1, hook2]);
      const ctx: ErrorContext = { error: new Error('test') };
      const result = await runner.runOnError(ctx);

      expect(result).toBe('abort');
    });

    it('无 onError hooks 返回 abort（默认）', async () => {
      const runner = new HooksRunner([]);
      const ctx: ErrorContext = { error: new Error('test') };
      const result = await runner.runOnError(ctx);

      expect(result).toBe('abort');
    });

    it('onError 异常隔离：某个抛错，其余正常决策', async () => {
      const hook1: Partial<AgentLoopHooks> = {
        onError: (async () => {
          throw new Error('hook1 error');
        }) as OnErrorFn,
      };
      const hook2: Partial<AgentLoopHooks> = {
        onError: (async (): Promise<'retry' | 'abort'> => 'retry') as OnErrorFn,
      };

      const runner = new HooksRunner([hook1, hook2]);
      const ctx: ErrorContext = { error: new Error('test') };
      const result = await runner.runOnError(ctx);

      expect(result).toBe('retry');
    });
  });
});
