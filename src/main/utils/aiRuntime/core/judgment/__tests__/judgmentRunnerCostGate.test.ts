/**
 * judgmentRunner 成本门 — 预算边界 / 超预算跳过 / 成功记账 / 拒绝不重试
 */
import { JudgmentRunner } from '../judgmentRunner';
import type {
  JudgmentCostGate,
  JudgmentCostGateEvent,
  JudgmentCostRefusal,
  JudgmentCostUsage,
} from '../judgmentRunner';

/** 构造预算耗尽拒付结论 */
function createRefusal(): JudgmentCostRefusal {
  return {
    scope: 'session',
    spent: 1,
    budget: 1,
    currency: 'USD',
    message: '成本门拦截：会话预算已耗尽',
  };
}

/** 预算门测试替身（累计花费按固定单次成本） */
function createBudgetGate(input: { budget: number; costPerCall: number }): {
  gate: JudgmentCostGate;
  admitted: { count: number };
  records: Array<{ candidateId: string; attempt: number; usage?: JudgmentCostUsage }>;
} {
  let spent = 0;
  const admitted = { count: 0 };
  const records: Array<{ candidateId: string; attempt: number; usage?: JudgmentCostUsage }> = [];
  const gate: JudgmentCostGate = {
    admit(): JudgmentCostRefusal | undefined {
      if (spent >= input.budget) {
        return createRefusal();
      }
      admitted.count += 1;
      return undefined;
    },
    record({ candidateId, attempt, usage }): void {
      spent += input.costPerCall;
      records.push({ candidateId, attempt, ...(usage ? { usage } : {}) });
    },
  };
  return { gate, admitted, records };
}

describe('JudgmentRunner 成本门', () => {
  it('预算边界：首次放行并记账，达到预算后跳过模型回退默认值', async () => {
    const budget = createBudgetGate({ budget: 1, costPerCall: 1 });
    const observed: JudgmentCostGateEvent[] = [];
    const runner = new JudgmentRunner<string>({
      costGate: budget.gate,
      onCostGate: (event) => observed.push(event),
    });
    const run = jest.fn().mockResolvedValue({ text: 'YES', usage: { inputTokens: 8, outputTokens: 1 } });
    const parse = (raw: string): string | undefined => (raw === 'YES' ? 'yes' : undefined);

    const first = await runner.run({ cacheKey: 'k1', candidateId: 'judge-a', run, parse, fallback: 'no' });
    expect(first).toMatchObject({ value: 'yes', source: 'model', attempts: 1 });
    expect(budget.records).toHaveLength(1);
    expect(observed.some((event) => event.action === 'recorded')).toBe(true);

    const second = await runner.run({ cacheKey: 'k2', candidateId: 'judge-a', run, parse, fallback: 'no' });
    expect(second).toMatchObject({ value: 'no', source: 'cost-fallback', attempts: 0 });
    expect(run).toHaveBeenCalledTimes(1);
    expect(observed.some((event) => event.action === 'refused')).toBe(true);
  });

  it('超预算直接跳过：不发起模型调用且不进入重试', async () => {
    const budget = createBudgetGate({ budget: 0, costPerCall: 1 });
    const runner = new JudgmentRunner<string>({ costGate: budget.gate });
    const run = jest.fn().mockResolvedValue('YES');
    const outcome = await runner.run({
      cacheKey: 'k1',
      candidateId: 'judge-a',
      run,
      parse: (raw) => (raw === 'YES' ? 'yes' : undefined),
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'cost-fallback', attempts: 0, retried: false });
    expect(run).not.toHaveBeenCalled();
    expect(budget.admitted.count).toBe(0);
  });

  it('瞬态失败后第二次尝试被成本门拦截：不重复调用模型且不无限重试', async () => {
    let admitted = 0;
    const gate: JudgmentCostGate = {
      admit({ attempt }): JudgmentCostRefusal | undefined {
        if (attempt >= 2) {
          return createRefusal();
        }
        admitted += 1;
        return undefined;
      },
      record(): void {
        // info 失败尝试无 usage，不记账
      },
    };
    const runner = new JudgmentRunner<string>({ costGate: gate });
    const run = jest.fn().mockRejectedValue({ status: 503 });
    const outcome = await runner.run({
      cacheKey: 'k1',
      candidateId: 'judge-a',
      run,
      parse: (raw) => (raw === 'YES' ? 'yes' : undefined),
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'fb', source: 'cost-fallback', attempts: 1, retried: false });
    expect(run).toHaveBeenCalledTimes(1);
    expect(admitted).toBe(1);
  });

  it('未配置成本门时行为不变（字符串返回值兼容）', async () => {
    const runner = new JudgmentRunner<string>();
    const run = jest.fn().mockResolvedValue('YES');
    const outcome = await runner.run({
      cacheKey: 'k1',
      candidateId: 'judge-a',
      run,
      parse: (raw) => (raw === 'YES' ? 'yes' : undefined),
      fallback: 'fb',
    });
    expect(outcome).toMatchObject({ value: 'yes', source: 'model', attempts: 1 });
  });
});
