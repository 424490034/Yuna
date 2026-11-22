/**
 * Research 执行控制测试：超时、输出上限、取消、暂停恢复与策略关闭。
 */

import { resolveResearchPolicy } from '../researchPolicyCore';
import { createResearchCommandRunner, runResearchExecution } from '../researchExecutionCore';
import type { ResearchCommandRunner } from '../researchExecutionCore';
import {
  createTempProjectDir,
  nodeStep,
  removeTempProjectDir,
} from './helpers/researchExecutionTestUtils';

describe('researchExecutionCore 执行控制', () => {
  /** 每个用例独立的临时项目目录 */
  let projectDir = '';

  beforeEach(() => {
    projectDir = createTempProjectDir();
  });

  afterEach(() => {
    removeTempProjectDir(projectDir);
  });

  it('单条命令超时会被终止', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('setTimeout(() => {}, 5000)')],
      runner: createResearchCommandRunner(),
      timeoutMs: 200,
    });

    expect(result.stopReason).toBe('error');
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.timedOut).toBe(true);
    expect(result.state.runs[0]?.stopReason).toBe('error');
  });

  it('输出按字节上限截断', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('process.stdout.write("a".repeat(500))')],
      runner: createResearchCommandRunner(),
      maxOutputBytes: 64,
    });

    expect(result.outcomes[0]?.outputTruncated).toBe(true);
    expect(Buffer.byteLength(result.outcomes[0]?.stdout ?? '', 'utf8')).toBeLessThanOrEqual(64);
  });

  it('支持运行中的取消', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 10,
      maxDurationMs: 60_000,
    });
    const baseRunner = createResearchCommandRunner();
    /** 已完成运行数 */
    let completedRuns = 0;
    const runner: ResearchCommandRunner = async (request) => {
      completedRuns += 1;
      return baseRunner(request);
    };
    const commands = [nodeStep('console.log(1)'), nodeStep('console.log(2)'), nodeStep('console.log(3)')];

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands,
      runner,
      control: { shouldCancel: () => completedRuns >= 1 },
    });

    expect(result.stopReason).toBe('cancelled');
    expect(result.outcomes).toHaveLength(1);
    expect(result.state.status).toBe('stopped');
  });

  it('支持运行中的停止并写入指定原因', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 10,
      maxDurationMs: 60_000,
    });
    const baseRunner = createResearchCommandRunner();
    /** 已完成运行数 */
    let completedRuns = 0;
    const runner: ResearchCommandRunner = async (request) => {
      completedRuns += 1;
      return baseRunner(request);
    };

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log(1)'), nodeStep('console.log(2)')],
      runner,
      control: { shouldStop: () => completedRuns >= 1, stopReason: () => 'duration-limit' },
    });

    expect(result.stopReason).toBe('duration-limit');
    expect(result.outcomes).toHaveLength(1);
    expect(result.state.status).toBe('stopped');
    expect(result.state.stopReason).toBe('duration-limit');
  });

  it('暂停后恢复继续执行', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 10,
      maxDurationMs: 60_000,
    });
    /** 暂停标记 */
    let paused = true;
    setTimeout(() => {
      paused = false;
    }, 30);

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log("paused-ok")')],
      runner: createResearchCommandRunner(),
      control: { isPaused: () => paused, pausePollMs: 5 },
    });

    expect(result.stopReason).toBe('completed');
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.stdout).toContain('paused-ok');
  });

  it('策略关闭时立即停止且不执行命令', async () => {
    const policy = resolveResearchPolicy({ enabled: false });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log("never")')],
      runner: createResearchCommandRunner(),
    });

    expect(result.stopReason).toBe('disabled');
    expect(result.outcomes).toHaveLength(0);
    expect(result.state.status).toBe('idle');
  });
});
