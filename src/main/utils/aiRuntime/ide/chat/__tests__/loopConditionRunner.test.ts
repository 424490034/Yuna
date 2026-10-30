/**
 * loopConditionRunner 单测 — /loop 条件循环受控执行
 * 覆盖：exit code 三态映射（纯函数）、轮末三态推进（注入 fake）、审批门拦截、
 * 条件描述回显；真实通道仅以 node -e 短命令各验一条（exit 0 / exit 2 / 超时）。
 */

import type { LoopConditionConfig } from '../loopCommandCore';
import {
  LOOP_CONDITION_DEFAULT_TIMEOUT_MS,
  describeLoopCondition,
  evaluateLoopCondition,
  mapLoopConditionExitCode,
  settleConditionRound,
  type LoopConditionVerdict,
} from '../loopConditionRunner';

/** while 条件声明 */
const WHILE_CHECK: LoopConditionConfig = { mode: 'while', command: 'check-cmd' };

/** until 条件声明 */
const UNTIL_CHECK: LoopConditionConfig = { mode: 'until', command: 'check-cmd' };

/** 收窄 verdict 消息字段（断言用） */
function messageOf(verdict: LoopConditionVerdict): string {
  return verdict.kind === 'continue' ? '' : verdict.message;
}

describe('mapLoopConditionExitCode（三态判定）', () => {
  it('while：0=续轮，1=条件不达停轮（含命令回显与 exit code）', () => {
    expect(mapLoopConditionExitCode({ exitCode: 0, condition: WHILE_CHECK, output: '' })).toEqual({
      kind: 'continue',
    });
    const halt = mapLoopConditionExitCode({ exitCode: 1, condition: WHILE_CHECK, output: '' });
    expect(halt.kind).toBe('halt');
    expect(messageOf(halt)).toContain('check-cmd');
    expect(messageOf(halt)).toContain('exit 1');
  });

  it('until：0=条件达成停轮，1=续轮', () => {
    const halt = mapLoopConditionExitCode({ exitCode: 0, condition: UNTIL_CHECK, output: '' });
    expect(halt.kind).toBe('halt');
    expect(messageOf(halt)).toContain('达成');
    expect(messageOf(halt)).toContain('check-cmd');
    expect(mapLoopConditionExitCode({ exitCode: 1, condition: UNTIL_CHECK, output: '' })).toEqual({
      kind: 'continue',
    });
  });

  it('>1 视为条件本身损坏并附输出首行定位', () => {
    const broken = mapLoopConditionExitCode({
      exitCode: 127,
      condition: WHILE_CHECK,
      output: '\n  command not found: check-cmd\n',
    });
    expect(broken.kind).toBe('error');
    expect(messageOf(broken)).toContain('127');
    expect(messageOf(broken)).toContain('command not found');
    expect(messageOf(broken)).toContain('check-cmd');
  });

  it('无退出码视为条件损坏', () => {
    expect(mapLoopConditionExitCode({ exitCode: null, condition: UNTIL_CHECK, output: '' }).kind).toBe('error');
  });
});

describe('describeLoopCondition（条件回显）', () => {
  it('极性与命令拼接', () => {
    expect(describeLoopCondition(WHILE_CHECK)).toBe('while `check-cmd`');
    expect(describeLoopCondition(UNTIL_CHECK)).toBe('until `check-cmd`');
  });
});

describe('settleConditionRound（轮末三态推进）', () => {
  /** 构造录制型结算依赖 */
  function makeDeps(evaluate: () => Promise<LoopConditionVerdict>) {
    const calls = { stopped: '', dispatched: false };
    return {
      calls,
      deps: {
        evaluate,
        isCurrent: () => true,
        stopWithMessage: (message: string) => {
          calls.stopped = message;
        },
        dispatchNextRound: () => {
          calls.dispatched = true;
        },
      },
    };
  }

  it('continue → 续轮派发', async () => {
    const { deps, calls } = makeDeps(async () => ({ kind: 'continue' }));
    await settleConditionRound(WHILE_CHECK, deps);
    expect(calls.dispatched).toBe(true);
    expect(calls.stopped).toBe('');
  });

  it('halt → 停轮并落文案', async () => {
    const { deps, calls } = makeDeps(async () => ({ kind: 'halt', message: '条件不达' }));
    await settleConditionRound(WHILE_CHECK, deps);
    expect(calls.stopped).toBe('条件不达');
    expect(calls.dispatched).toBe(false);
  });

  it('评估期间状态失效 → 放弃评估结论', async () => {
    const calls = { stopped: '', dispatched: false };
    await settleConditionRound(WHILE_CHECK, {
      evaluate: async () => ({ kind: 'continue' }),
      isCurrent: () => false,
      stopWithMessage: (message: string) => {
        calls.stopped = message;
      },
      dispatchNextRound: () => {
        calls.dispatched = true;
      },
    });
    expect(calls.dispatched).toBe(false);
    expect(calls.stopped).toBe('');
  });
});

describe('evaluateLoopCondition（受控执行）', () => {
  it('审批门拒绝时不执行命令并停轮说明', async () => {
    const verdict = await evaluateLoopCondition(WHILE_CHECK, { approvalGate: () => false });
    expect(verdict.kind).toBe('error');
    expect(messageOf(verdict)).toContain('审批');
  });

  it('缺省超时常量（30s）', () => {
    expect(LOOP_CONDITION_DEFAULT_TIMEOUT_MS).toBe(30_000);
  });

  it('真实通道：node -e exit 0 → while 续轮', async () => {
    const verdict = await evaluateLoopCondition(
      { mode: 'while', command: 'node -e "process.exit(0)"' },
      { timeoutMs: 10_000 },
    );
    expect(verdict).toEqual({ kind: 'continue' });
  }, 15_000);

  it('真实通道：node -e exit 2 → 条件损坏停轮说明', async () => {
    const verdict = await evaluateLoopCondition(
      { mode: 'while', command: 'node -e "process.exit(2)"' },
      { timeoutMs: 10_000 },
    );
    expect(verdict.kind).toBe('error');
    expect(messageOf(verdict)).toContain('exit 2');
  }, 15_000);

  it('真实通道：until 条件达成（exit 0）→ 停轮', async () => {
    const verdict = await evaluateLoopCondition(
      { mode: 'until', command: 'node -e "process.exit(0)"' },
      { timeoutMs: 10_000 },
    );
    expect(verdict.kind).toBe('halt');
    expect(messageOf(verdict)).toContain('达成');
  }, 15_000);

  it('真实通道：超时判条件损坏（node 挂起 500ms 截杀）', async () => {
    const verdict = await evaluateLoopCondition(
      { mode: 'while', command: 'node -e "setTimeout(function(){},60000)"' },
      { timeoutMs: 500 },
    );
    expect(verdict.kind).toBe('error');
    expect(messageOf(verdict)).toContain('超时');
  }, 15_000);
});
