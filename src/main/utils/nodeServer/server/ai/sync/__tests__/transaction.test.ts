// info transaction 模块测试
// info 测试 TransactionManager 的提交/回滚/多步骤

import { createTransaction, TransactionManager } from '../transaction';

// info 模拟 logger
jest.mock('../../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

// info 事务上下文类型
interface TestContext {
  value: number;
  logs: string[];
}

describe('TransactionManager', () => {
  let transaction: TransactionManager<TestContext>;

  beforeEach(() => {
    transaction = createTransaction<TestContext>();
  });

  describe('execute', () => {
    // info 测试单步骤成功
    it('应该执行单个步骤', async () => {
      transaction.addStep({
        name: 'step1',
        execute: async (ctx) => {
          ctx.value = 42;
        },
      });

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(true);
      expect(result.executedSteps).toEqual(['step1']);
      expect(context.value).toBe(42);
      expect(result.rolledBackSteps).toEqual([]);
    });

    // info 测试多步骤顺序执行
    it('应该按顺序执行多个步骤', async () => {
      transaction
        .addStep({
          name: 'step1',
          execute: async (ctx) => {
            ctx.value = 1;
            ctx.logs.push('step1');
          },
        })
        .addStep({
          name: 'step2',
          execute: async (ctx) => {
            ctx.value = ctx.value * 2;
            ctx.logs.push('step2');
          },
        })
        .addStep({
          name: 'step3',
          execute: async (ctx) => {
            ctx.value = ctx.value + 10;
            ctx.logs.push('step3');
          },
        });

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(true);
      expect(result.executedSteps).toEqual(['step1', 'step2', 'step3']);
      expect(context.value).toBe(12); // info (1 * 2) + 10 = 12
      expect(context.logs).toEqual(['step1', 'step2', 'step3']);
    });

    // info 测试回滚
    it('步骤失败时应该逆序回滚已执行的步骤', async () => {
      const rollbackCalled: string[] = [];

      transaction
        .addStep({
          name: 'step1',
          execute: async (ctx) => {
            ctx.value = 100;
          },
          rollback: async (ctx) => {
            ctx.value = 0;
            rollbackCalled.push('step1');
          },
        })
        .addStep({
          name: 'step2',
          execute: async (ctx) => {
            ctx.value = 200;
          },
          rollback: async (ctx) => {
            ctx.value = 100;
            rollbackCalled.push('step2');
          },
        })
        .addStep({
          name: 'step3',
          execute: async () => {
            throw new Error('步骤3失败');
          },
        });

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(false);
      expect(result.failedStep).toBe('step3');
      expect(result.executedSteps).toEqual(['step1', 'step2']);
      // info 逆序回滚：step2 先回滚，step1 后回滚
      expect(rollbackCalled).toEqual(['step2', 'step1']);
      // info 回滚后值被 step1 的 rollback 恢复为 0
      expect(context.value).toBe(0);
    });

    // info 测试回滚失败容错
    it('回滚失败时不应中断其他回滚', async () => {
      const rollbackCalled: string[] = [];

      transaction
        .addStep({
          name: 'step1',
          execute: async (ctx) => {
            ctx.value = 100;
          },
          rollback: async () => {
            rollbackCalled.push('step1');
            throw new Error('回滚失败');
          },
        })
        .addStep({
          name: 'step2',
          execute: async (ctx) => {
            ctx.value = 200;
          },
          rollback: async () => {
            rollbackCalled.push('step2');
          },
        })
        .addStep({
          name: 'step3',
          execute: async () => {
            throw new Error('步骤3失败');
          },
        });

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(false);
      // info step2 和 step1 的回滚都被调用过（step2 逆序先回滚，step1 尽管回滚失败但被调用过）
      expect(rollbackCalled).toContain('step1');
      expect(rollbackCalled).toContain('step2');
    });

    // info 测试无回滚的步骤
    it('无回滚的步骤失败时不应报错', async () => {
      transaction
        .addStep({
          name: 'step1',
          execute: async (ctx) => {
            ctx.value = 100;
          },
          // info 无 rollback
        })
        .addStep({
          name: 'step2',
          execute: async () => {
            throw new Error('失败');
          },
        });

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(false);
      expect(result.executedSteps).toEqual(['step1']);
      // info 无回滚时 rolledBackSteps 为空
      expect(result.rolledBackSteps).toEqual([]);
    });

    // info 测试空事务
    it('空事务应该成功', async () => {
      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(true);
      expect(result.executedSteps).toEqual([]);
    });
  });

  describe('addSteps', () => {
    // info 测试批量添加步骤
    it('应该批量添加步骤', async () => {
      const steps = [
        {
          name: 'step1',
          execute: async (ctx: TestContext) => {
            ctx.value = 1;
          },
        },
        {
          name: 'step2',
          execute: async (ctx: TestContext) => {
            ctx.value = 2;
          },
        },
      ];

      transaction.addSteps(steps);

      const context: TestContext = { value: 0, logs: [] };
      const result = await transaction.execute(context);

      expect(result.success).toBe(true);
      expect(result.executedSteps).toEqual(['step1', 'step2']);
      expect(context.value).toBe(2);
    });
  });

  describe('stepCount', () => {
    // info 测试步骤计数
    it('应该返回正确的步骤数量', () => {
      expect(transaction.stepCount).toBe(0);

      transaction.addStep({
        name: 'step1',
        execute: async () => {},
      });

      expect(transaction.stepCount).toBe(1);
    });
  });

  describe('reset', () => {
    // info 测试重置事务
    it('应该清除所有步骤', () => {
      transaction.addStep({
        name: 'step1',
        execute: async () => {},
      });

      transaction.reset();

      expect(transaction.stepCount).toBe(0);
    });
  });
});