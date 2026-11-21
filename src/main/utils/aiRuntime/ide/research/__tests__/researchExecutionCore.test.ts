/**
 * Research 执行核心测试：真实短命令、白名单、迭代/时长预算、失败停止与状态存储。
 */

import { resolveResearchPolicy } from '../researchPolicyCore';
import { loadResearchState } from '../researchStorageCore';
import { createResearchCommandRunner, runResearchExecution } from '../researchExecutionCore';
import type { ResearchCommandRunner } from '../researchExecutionCore';
import {
  createTempProjectDir,
  nodeStep,
  removeTempProjectDir,
} from './helpers/researchExecutionTestUtils';

describe('researchExecutionCore 真实命令执行', () => {
  /** 每个用例独立的临时项目目录 */
  let projectDir = '';

  beforeEach(() => {
    projectDir = createTempProjectDir();
  });

  afterEach(() => {
    removeTempProjectDir(projectDir);
  });

  it('执行真实命令并写入运行状态与存储', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log("hello-research")')],
      runner: createResearchCommandRunner(),
      storage: { projectDir },
    });

    expect(result.ok).toBe(true);
    expect(result.stopReason).toBe('completed');
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.exitCode).toBe(0);
    expect(result.outcomes[0]?.stdout).toContain('hello-research');
    expect(result.state.status).toBe('completed');
    expect(result.state.iteration).toBe(1);

    const loaded = loadResearchState({ projectDir });
    expect(loaded.status).toBe('loaded');
    expect(loaded.state.runs).toHaveLength(1);
    expect(loaded.state.runs[0]?.command).toContain('node');
    expect(loaded.state.stopReason).toBe('completed');
  });

  it('白名单之外的命令被拒绝且不产生运行记录', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['git'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log("blocked")')],
      runner: createResearchCommandRunner(),
    });

    expect(result.stopReason).toBe('command-denied');
    expect(result.deniedCommand).toContain('node');
    expect(result.outcomes).toHaveLength(0);
    expect(result.state.iteration).toBe(0);
    expect(result.state.status).toBe('stopped');
  });

  it('达到迭代上限后停止', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 2,
      maxDurationMs: 60_000,
    });
    const commands = [
      nodeStep('console.log(1)'),
      nodeStep('console.log(2)'),
      nodeStep('console.log(3)'),
      nodeStep('console.log(4)'),
    ];

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands,
      runner: createResearchCommandRunner(),
    });

    expect(result.stopReason).toBe('iteration-limit');
    expect(result.outcomes).toHaveLength(2);
    expect(result.state.iteration).toBe(2);
    expect(result.state.status).toBe('stopped');
  });

  it('注入时钟触发时长上限', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 10,
      maxDurationMs: 1_000,
    });
    const baseRunner = createResearchCommandRunner();
    /** 模拟累计运行时长 */
    let simulatedElapsedMs = 0;
    const runner: ResearchCommandRunner = async (request) => {
      const outcome = await baseRunner(request);
      simulatedElapsedMs = 2_000;
      return outcome;
    };
    /** 起始时间 */
    const startMs = 10_000;

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('console.log(1)'), nodeStep('console.log(2)')],
      runner,
      now: () => startMs + simulatedElapsedMs,
    });

    expect(result.stopReason).toBe('duration-limit');
    expect(result.outcomes).toHaveLength(1);
    expect(result.state.iteration).toBe(1);
  });

  it('失败时按停止策略终止后续步骤', async () => {
    const policy = resolveResearchPolicy({
      enabled: true,
      allowedCommands: ['node'],
      maxIterations: 5,
      maxDurationMs: 60_000,
    });

    const result = await runResearchExecution({
      policy,
      cwd: projectDir,
      commands: [nodeStep('process.exit(1)'), nodeStep('console.log("after")')],
      runner: createResearchCommandRunner(),
      stopOnFailure: true,
    });

    expect(result.stopReason).toBe('error');
    expect(result.outcomes).toHaveLength(1);
    expect(result.outcomes[0]?.exitCode).toBe(1);
    expect(result.state.runs[0]?.stopReason).toBe('error');
  });
});
