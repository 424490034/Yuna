/**
 * speculativeReadSession 单元测试：部分 JSON 路径提取、提前入队、最终参数对账丢弃、
 * 复杂参数与不适格路径防线、会话开关与关闭语义。
 */
import os from 'node:os';
import path from 'node:path';
import {
  clearActiveSpeculativeCoordinators,
  clearSpeculativeReadSetups,
  extractPartialJsonString,
  getActiveSpeculativeCoordinator,
  openSpeculativeReadSession,
  registerSpeculativeReadSetup,
} from '../speculativeReadSession';
import {
  createSpeculativeReadToolBinding,
  type SpeculativeReadToolBinding,
} from '../speculativeReadToolBinding';
import type { SpeculativeExecutionTelemetry } from '../speculativeExecutionCore';

describe('speculativeReadSession', () => {
  const workspaceRoot = path.join(os.tmpdir(), 'spec-read-session-ws');
  let executeCalls: Array<Record<string, unknown>> = [];
  let binding: SpeculativeReadToolBinding;
  let telemetry: SpeculativeExecutionTelemetry[] = [];

  beforeEach(() => {
    executeCalls = [];
    telemetry = [];
    const created = createSpeculativeReadToolBinding({
      name: 'read_file',
      tool: {
        description: 'fake read_file',
        execute: async (input: Record<string, unknown>) => {
          executeCalls.push(input);
          return `content:${String(input.relPath)}`;
        },
      },
      workspaceRoot,
      lookupCoordinator: () => getActiveSpeculativeCoordinator('k'),
    });
    if (!created) {
      throw new Error('绑定创建失败');
    }
    binding = created;
    registerSpeculativeReadSetup('k', {
      bindings: new Map([['read_file', binding]]),
      host: { authorize: () => true },
    });
  });

  afterEach(() => {
    clearActiveSpeculativeCoordinators();
    clearSpeculativeReadSetups();
  });

  /** 开启默认会话并返回 */
  function openSession(signal?: AbortSignal) {
    return openSpeculativeReadSession({
      key: 'k',
      enabled: true,
      maxInFlight: 2,
      signal,
      onTelemetry: (event) => telemetry.push(event),
    });
  }

  describe('extractPartialJsonString', () => {
    it('闭引号未到齐返回 undefined，到齐后还原转义', () => {
      expect(extractPartialJsonString('{"relPath":"src/ind', 'relPath')).toBeUndefined();
      expect(extractPartialJsonString('{"relPath":"src/index.ts"', 'relPath')).toBe(
        'src/index.ts',
      );
      expect(
        extractPartialJsonString('{"relPath":"dir\\\\file.ts"}', 'relPath'),
      ).toBe('dir\\file.ts');
    });
  });

  /** 等待微任务清空（admit 内部首个 await 后候选登记生效） */
  function flush(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }

  it('增量到齐即提前入队；认领复用暂存结果且仅执行一次', async () => {
    const session = openSession();
    session?.onToolInputStart('t1', 'read_file');
    session?.onToolInputDelta('t1', '{"rel');
    session?.onToolInputDelta('t1', 'Path":"src/');
    session?.onToolInputDelta('t1', 'a.ts"}');
    await flush();
    const coordinator = getActiveSpeculativeCoordinator('k');
    expect(coordinator?.candidateCount).toBe(1);
    const claimed = await coordinator?.claim('t1', 'read_file', { relPath: 'src/a.ts' });
    expect(claimed?.result).toBe('content:src/a.ts');
    expect(executeCalls).toEqual([{ relPath: 'src/a.ts' }]);
    expect(telemetry.some((event) => event.outcome === 'committed')).toBe(true);
  });

  it('最终参数对账：漂移丢弃候选，一致保留', async () => {
    const session = openSession();
    session?.onToolInputStart('t2', 'read_file');
    session?.onToolInputDelta('t2', '{"relPath":"src/a.ts"}');
    await flush();
    session?.onToolCallFinal('t2', 'read_file', { relPath: 'src/b.ts' });
    const coordinator = getActiveSpeculativeCoordinator('k');
    expect(coordinator?.candidateCount).toBe(0);
    expect(await coordinator?.claim('t2', 'read_file', { relPath: 'src/b.ts' })).toBeUndefined();
    expect(
      telemetry.some(
        (event) => event.outcome === 'discarded' && event.reason === 'final_call_changed',
      ),
    ).toBe(true);

    session?.onToolInputStart('t3', 'read_file');
    session?.onToolInputDelta('t3', '{"relPath":"src/c.ts"}');
    await flush();
    session?.onToolCallFinal('t3', 'read_file', { relPath: 'src/c.ts' });
    expect(getActiveSpeculativeCoordinator('k')?.candidateCount).toBe(1);
  });

  it('复杂参数（分页/大纲等非路径字段）不预判', async () => {
    const session = openSession();
    session?.onToolInputStart('t4', 'read_file');
    session?.onToolInputDelta('t4', '{"offset":5,"relPath":"src/a.ts"}');
    const coordinator = getActiveSpeculativeCoordinator('k');
    expect(coordinator?.candidateCount).toBe(0);
    expect(await coordinator?.claim('t4', 'read_file', { offset: 5, relPath: 'src/a.ts' })).toBeUndefined();
    expect(executeCalls).toEqual([]);
  });

  it('不适格路径（根外/二进制）不预判', async () => {
    const session = openSession();
    session?.onToolInputStart('t5', 'read_file');
    session?.onToolInputDelta('t5', '{"relPath":"../outside.ts"}');
    session?.onToolInputStart('t6', 'read_file');
    session?.onToolInputDelta('t6', '{"relPath":"assets/pic.png"}');
    expect(getActiveSpeculativeCoordinator('k')?.candidateCount).toBe(0);
    expect(executeCalls).toEqual([]);
  });

  it('非 read 类工具忽略；无线程键/未启用/无登记返回 undefined', () => {
    const session = openSession();
    session?.onToolInputStart('t7', 'run_command');
    session?.onToolInputDelta('t7', '{"command":"ls"}');
    session?.onToolCallFinal('t7', 'run_command', { command: 'ls' });
    expect(getActiveSpeculativeCoordinator('k')?.candidateCount).toBe(0);
    expect(openSpeculativeReadSession({ key: 'k', enabled: false })).toBeUndefined();
    expect(openSpeculativeReadSession({ key: 'missing', enabled: true })).toBeUndefined();
    expect(openSpeculativeReadSession({ key: '', enabled: true })).toBeUndefined();
  });

  it('关闭会话摘除活跃协调器并丢弃未认领候选（幂等；中止信号自动关闭）', async () => {
    const session = openSession();
    session?.onToolInputStart('t8', 'read_file');
    session?.onToolInputDelta('t8', '{"relPath":"src/a.ts"}');
    await flush();
    expect(getActiveSpeculativeCoordinator('k')?.candidateCount).toBe(1);
    session?.close('stream finished');
    expect(getActiveSpeculativeCoordinator('k')).toBeUndefined();
    session?.close('again');

    const controller = new AbortController();
    const abortedSession = openSession(controller.signal);
    abortedSession?.onToolInputStart('t9', 'read_file');
    abortedSession?.onToolInputDelta('t9', '{"relPath":"src/a.ts"}');
    await flush();
    expect(getActiveSpeculativeCoordinator('k')?.candidateCount).toBe(1);
    controller.abort();
    expect(getActiveSpeculativeCoordinator('k')).toBeUndefined();
  });
});
