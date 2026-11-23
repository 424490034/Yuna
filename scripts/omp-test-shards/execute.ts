/** 分片执行与结果聚合。 */
import { spawnSync } from 'node:child_process';
import { classifyFailure } from './classify';
import { runShard, runShardAsync } from './executor';
import { parseJestJson, sanitizeMessage } from './jestJson';
import type {
  FailureRecord,
  ShardFileReport,
  ShardPlan,
  ShardReport,
} from './types';

/** 执行选项。 */
export interface ExecuteOptions {
  /** 串行执行。 */
  runInBand: boolean;
  /** 单次 Jest 调用超时（毫秒）。 */
  chunkTimeoutMs: number;
  /** 单个 Jest 进程的 worker 上限（并行分片时限制总并发）。 */
  maxWorkers?: number;
}

/** 读取 git 信息。 */
export function readGitInfo(): { commit: string; branch: string } {
  const run = (args: string[]): string => {
    const result = spawnSync('git', args, { encoding: 'utf8' });
    return result.status === 0 ? result.stdout.trim() : '';
  };
  return {
    commit: run(['rev-parse', '--short', 'HEAD']) || 'unknown',
    branch: run(['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown',
  };
}

/** 构造未执行分片报告。 */
export function buildPlannedShard(plan: ShardPlan): ShardReport {
  return {
    id: plan.id,
    mode: plan.mode,
    status: 'planned',
    durationMs: 0,
    files: plan.files.map((file) => ({
      path: file.path,
      testCount: file.testCount,
      estimatedMs: file.estimatedMs,
      durationMs: 0,
      status: 'planned',
    })),
    numTotalTests: plan.totalTests,
    numPassedTests: 0,
    numFailedTests: 0,
    numPendingTests: 0,
  };
}

/** 执行器不可用时的分片错误结果。 */
function runnerError(
  plan: ShardPlan,
  startedAt: number,
  message: string,
): { report: ShardReport; failures: FailureRecord[] } {
  return {
    report: {
      id: plan.id,
      mode: plan.mode,
      status: 'error',
      durationMs: Date.now() - startedAt,
      files: plan.files.map((file) => ({
        path: file.path,
        testCount: file.testCount,
        estimatedMs: file.estimatedMs,
        durationMs: 0,
        status: 'skipped',
      })),
      numTotalTests: 0,
      numPassedTests: 0,
      numFailedTests: 0,
      numPendingTests: 0,
    },
    failures: [
      {
        shardId: plan.id,
        file: '<runner>',
        testName: '<runner>',
        category: 'environment',
        reason: 'runner-error',
        message,
      },
    ],
  };
}

/** 执行单个分片并汇总失败（同步路径，保留为安全回退）。 */
export function executeShard(
  plan: ShardPlan,
  rootDir: string,
  jestDir: string,
  options: ExecuteOptions,
): { report: ShardReport; failures: FailureRecord[] } {
  const startedAt = Date.now();
  try {
    const runs = runShard({
      rootDir,
      plan,
      outputDir: jestDir,
      runInBand: options.runInBand,
      timeoutMs: options.chunkTimeoutMs,
      ...(options.maxWorkers !== undefined ? { maxWorkers: options.maxWorkers } : {}),
    });
    return summarizeShard(plan, runs, startedAt, rootDir, options);
  } catch (error) {
    const message = sanitizeMessage(
      error instanceof Error ? error.message : String(error),
      rootDir,
    );
    return runnerError(plan, startedAt, message);
  }
}

/** 异步执行单个分片并汇总失败（分片间可并行）。 */
export async function executeShardAsync(
  plan: ShardPlan,
  rootDir: string,
  jestDir: string,
  options: ExecuteOptions,
): Promise<{ report: ShardReport; failures: FailureRecord[] }> {
  const startedAt = Date.now();
  try {
    const runs = await runShardAsync({
      rootDir,
      plan,
      outputDir: jestDir,
      runInBand: options.runInBand,
      timeoutMs: options.chunkTimeoutMs,
      ...(options.maxWorkers !== undefined ? { maxWorkers: options.maxWorkers } : {}),
    });
    return summarizeShard(plan, runs, startedAt, rootDir, options);
  } catch (error) {
    const message = sanitizeMessage(
      error instanceof Error ? error.message : String(error),
      rootDir,
    );
    return runnerError(plan, startedAt, message);
  }
}

/** 汇总分片内多次 Jest 调用结果。 */
function summarizeShard(
  plan: ShardPlan,
  runs: ReturnType<typeof runShard>,
  startedAt: number,
  rootDir: string,
  options: ExecuteOptions,
): { report: ShardReport; failures: FailureRecord[] } {
  const estimateByPath = new Map(plan.files.map((file) => [file.path, file.estimatedMs]));
  const fileReports: ShardFileReport[] = [];
  const failures: FailureRecord[] = [];
  let totalTests = 0;
  let passed = 0;
  let failed = 0;
  let pending = 0;
  let runError = false;

  for (const run of runs) {
    if (!run.raw) {
      runError = true;
      const runnerMessage = run.timedOut
        ? `Jest 调用超时（${options.chunkTimeoutMs}ms）${run.stderr ? `：${run.stderr}` : ''}`
        : run.stderr || 'Jest 未输出 JSON';
      failures.push({
        shardId: plan.id,
        file: '<unknown>',
        testName: '<runner>',
        category: 'environment',
        reason: run.timedOut ? 'runner-timeout' : 'runner-error',
        message: sanitizeMessage(runnerMessage, rootDir),
      });
      continue;
    }
    const parsed = parseJestJson(run.raw, rootDir);
    totalTests += parsed.numTotalTests;
    passed += parsed.numPassedTests;
    failed += parsed.numFailedTests;
    pending += parsed.numPendingTests;
    for (const file of parsed.files) {
      fileReports.push({
        path: file.path,
        testCount: file.testCount,
        estimatedMs: estimateByPath.get(file.path) ?? 0,
        durationMs: file.durationMs,
        status: file.status,
      });
    }
    for (const failure of parsed.failures) {
      const classified = classifyFailure(failure.message);
      failures.push({
        shardId: plan.id,
        file: failure.file,
        testName: failure.testName,
        category: classified.category,
        reason: classified.reason,
        message: failure.message,
      });
    }
  }

  failed = Math.max(
    failed,
    new Set(failures.map((item) => `${item.file}:${item.testName}`)).size,
  );
  const status: ShardReport['status'] = runError
    ? 'error'
    : failures.length > 0 || failed > 0
      ? 'failed'
      : 'passed';
  return {
    report: {
      id: plan.id,
      mode: plan.mode,
      status,
      durationMs: Date.now() - startedAt,
      files: fileReports.sort((left, right) => left.path.localeCompare(right.path)),
      numTotalTests: totalTests,
      numPassedTests: passed,
      numFailedTests: failed,
      numPendingTests: pending,
    },
    failures,
  };
}
