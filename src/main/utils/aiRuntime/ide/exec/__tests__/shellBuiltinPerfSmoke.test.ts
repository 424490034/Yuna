/**
 * @jest-environment node
 */
/**
 * shell 内建派发性能冒烟
 *
 * 覆盖：默认真实内建命令连续派发、复杂命令回退系统 shell、派发规模放大后的单位成本。
 * 只读真实执行结果做正确性校验，不对被测模块做任何替身。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  assertPerfBudget,
  assertPerfScaling,
  bestPerfAsync,
  evaluatePerfBudget,
  evaluatePerfScaling,
} from '../../../perf/perfBudgetCore';
import { dispatchBuiltinCommand } from '../shellBuiltinCore';

/** 单用例超时上限（慢机 CI 余量） */
jest.setTimeout(30_000);

/** 计时取样次数（取最优，压制调度噪声） */
const BEST_ATTEMPTS = 3;

/** 大规模派发次数 */
const LARGE_DISPATCHES = 2_000;

/** 小规模派发次数 */
const SMALL_DISPATCHES = 500;

/** 大规模连续派发预算（毫秒） */
const DISPATCH_BUDGET_MS = 2_000;

/** 复杂命令回退预算（毫秒） */
const FALLBACK_BUDGET_MS = 1_000;

/** 规模放大后单位成本允许倍数 */
const MAX_PER_UNIT_RATIO = 6;

/** 交替执行的真实内建命令 */
const COMMAND_SEQUENCE = ['echo performance smoke', 'true', 'false', 'pwd'] as const;

/**
 * 连续派发内建命令，返回累计标准输出长度
 *
 * @param count 派发次数
 * @param cwd 工作目录
 * @returns 累计输出长度
 */
async function dispatchMany(count: number, cwd: string): Promise<number> {
  let outputLength = 0;
  for (let index = 0; index < count; index += 1) {
    const command = COMMAND_SEQUENCE[index % COMMAND_SEQUENCE.length];
    const result = await dispatchBuiltinCommand(command, { cwd });
    if (!result) {
      throw new Error(`内建命令未被接管：${command}`);
    }
    outputLength += result.stdout.length;
  }
  return outputLength;
}

/**
 * 连续派发含 shell 语法的命令，统计回退次数
 *
 * @param count 派发次数
 * @param cwd 工作目录
 * @returns 回退次数
 */
async function fallbackMany(count: number, cwd: string): Promise<number> {
  let fallbacks = 0;
  for (let index = 0; index < count; index += 1) {
    const result = await dispatchBuiltinCommand('echo value | cat', { cwd });
    if (result === null) {
      fallbacks += 1;
    }
  }
  return fallbacks;
}

describe('shell 内建派发性能冒烟', () => {
  let cwd = '';

  beforeEach(() => {
    cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-builtin-perf-'));
  });

  afterEach(() => {
    fs.rmSync(cwd, { recursive: true, force: true });
  });

  it('大规模连续派发在预算内且结果真实', async () => {
    const measured = await bestPerfAsync(() => dispatchMany(LARGE_DISPATCHES, cwd), BEST_ATTEMPTS);
    expect(measured.result).toBeGreaterThan(0);
    const evaluation = evaluatePerfBudget({
      label: `内建派发 ${LARGE_DISPATCHES} 次`,
      durationMs: measured.durationMs,
      budgetMs: DISPATCH_BUDGET_MS,
    });
    assertPerfBudget(evaluation);
  });

  it('复杂命令全部回退系统 shell 且在预算内', async () => {
    const measured = await bestPerfAsync(() => fallbackMany(LARGE_DISPATCHES, cwd), BEST_ATTEMPTS);
    expect(measured.result).toBe(LARGE_DISPATCHES);
    const evaluation = evaluatePerfBudget({
      label: `复杂命令回退 ${LARGE_DISPATCHES} 次`,
      durationMs: measured.durationMs,
      budgetMs: FALLBACK_BUDGET_MS,
    });
    assertPerfBudget(evaluation);
  });

  it('派发规模放大后单位成本不退化', async () => {
    const small = await bestPerfAsync(() => dispatchMany(SMALL_DISPATCHES, cwd), BEST_ATTEMPTS);
    const large = await bestPerfAsync(() => dispatchMany(LARGE_DISPATCHES, cwd), BEST_ATTEMPTS);
    const evaluation = evaluatePerfScaling({
      label: '内建派发规模',
      smallDurationMs: small.durationMs,
      smallUnits: SMALL_DISPATCHES,
      largeDurationMs: large.durationMs,
      largeUnits: LARGE_DISPATCHES,
      maxPerUnitRatio: MAX_PER_UNIT_RATIO,
    });
    assertPerfScaling(evaluation);
  });
});
