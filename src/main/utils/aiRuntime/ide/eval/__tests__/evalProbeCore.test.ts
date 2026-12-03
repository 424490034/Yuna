/** @jest-environment node */

import { probeCandidates, runBoundedProbe } from '../evalProbeCore';
import type { ProbeChild, ProbeSpawn } from '../evalProbeCore';
import { createKillDeps, FakeProbeChild } from './helpers/fakeProcessChildren';

// 构造始终挂起的探针启动函数
function hangingSpawn(pid: number, spawned: string[]): ProbeSpawn {
  return (command) => {
    spawned.push(command);
    return new FakeProbeChild(pid) as unknown as ProbeChild;
  };
}

describe('evalProbeCore', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('挂起进程超过上限后被终止并返回超时', async () => {
    jest.useFakeTimers();
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });
    const child = new FakeProbeChild(111);
    const spawn: ProbeSpawn = () => child as unknown as ProbeChild;

    const promise = runBoundedProbe({
      command: 'python',
      args: ['-c', 'import sys; sys.exit(0)'],
      timeoutMs: 100,
      spawn,
      killDeps: deps,
      platform: 'linux',
    });
    await jest.advanceTimersByTimeAsync(100);
    const outcome = await promise;

    expect(outcome).toEqual({ status: 'timeout' });
    expect(groups).toEqual([111]);
    jest.useRealTimers();
  });

  it('多个候选共享同一总预算', async () => {
    jest.useFakeTimers();
    const spawned: string[] = [];
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });
    let pid = 200;
    const spawn: ProbeSpawn = (command) => {
      spawned.push(command);
      pid += 1;
      return new FakeProbeChild(pid) as unknown as ProbeChild;
    };

    const promise = probeCandidates({
      candidates: [{ command: 'first' }, { command: 'second' }],
      timeoutMs: 100,
      deadlineMs: 120,
      spawn,
      killDeps: deps,
      platform: 'linux',
    });
    await jest.advanceTimersByTimeAsync(100);
    await jest.advanceTimersByTimeAsync(20);
    const result = await promise;

    expect(spawned).toEqual(['first', 'second']);
    expect(result.candidate).toBeNull();
    expect(result.attempts.map((attempt) => attempt.outcome.status)).toEqual([
      'timeout',
      'timeout',
    ]);
    expect(groups).toEqual([201, 202]);
    jest.useRealTimers();
  });

  it('取消信号触发时立即终止探针进程', async () => {
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });
    const controller = new AbortController();
    const child = new FakeProbeChild(333);
    const spawn: ProbeSpawn = () => child as unknown as ProbeChild;

    const promise = runBoundedProbe({
      command: 'python',
      timeoutMs: 1000,
      signal: controller.signal,
      spawn,
      killDeps: deps,
      platform: 'linux',
    });
    controller.abort();
    const outcome = await promise;

    expect(outcome).toEqual({ status: 'aborted' });
    expect(groups).toEqual([333]);
  });

  it('ENOENT 快速失败后继续下一候选', async () => {
    const deps = createKillDeps();
    const spawn: ProbeSpawn = (command) => {
      if (command === 'missing') {
        const child = new FakeProbeChild(401);
        queueMicrotask(() => {
          const error = new Error('spawn missing ENOENT') as Error & { code?: string };
          error.code = 'ENOENT';
          child.emitError(error);
        });
        return child as unknown as ProbeChild;
      }
      const child = new FakeProbeChild(402);
      queueMicrotask(() => child.emitExit(0, null));
      return child as unknown as ProbeChild;
    };

    const result = await probeCandidates({
      candidates: [{ command: 'missing' }, { command: 'python' }],
      timeoutMs: 100,
      deadlineMs: 100,
      spawn,
      killDeps: deps,
      platform: 'linux',
    });

    expect(result.candidate?.command).toBe('python');
    expect(result.attempts.map((attempt) => attempt.outcome.status)).toEqual([
      'missing',
      'ok',
    ]);
  });

  it('候选探针失败后不残留子进程', async () => {
    const deps = createKillDeps();
    const child = new FakeProbeChild(501);
    const spawn: ProbeSpawn = () => {
      queueMicrotask(() => child.emitExit(1, null));
      return child as unknown as ProbeChild;
    };

    const result = await probeCandidates({
      candidates: [{ command: 'python' }],
      timeoutMs: 100,
      deadlineMs: 100,
      spawn,
      killDeps: deps,
      platform: 'linux',
    });

    expect(result.candidate).toBeNull();
    expect(result.outcome.status).toBe('failed');
    expect(child.exitCode).toBe(1);
  });
});
