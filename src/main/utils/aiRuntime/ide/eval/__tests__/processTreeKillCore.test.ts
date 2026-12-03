/** @jest-environment node */

import { killProcessTree, reapChild } from '../processTreeKillCore';
import type { ReapableChild } from '../processTreeKillCore';
import { createKillDeps, FakeReapChild } from './helpers/fakeProcessChildren';

describe('processTreeKillCore', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('Windows 优先走 taskkill 终止整棵进程树', async () => {
    const taskkillPids: number[] = [];
    const deps = createKillDeps({
      platform: 'win32',
      runTaskkill: async (pid) => {
        taskkillPids.push(pid);
        return true;
      },
    });

    const result = await killProcessTree({ pid: 4321 }, deps);

    expect(taskkillPids).toEqual([4321]);
    expect(result).toMatchObject({ attempted: true, mode: 'taskkill', skippedReason: null });
  });

  it('POSIX 通过进程组 SIGKILL 清理子进程', async () => {
    const groups: Array<{ pid: number; signal: NodeJS.Signals }> = [];
    const deps = createKillDeps({
      platform: 'linux',
      killGroup: (pid, signal) => {
        groups.push({ pid, signal });
      },
    });

    const result = await killProcessTree(1234, deps);

    expect(groups).toEqual([{ pid: 1234, signal: 'SIGKILL' }]);
    expect(result.mode).toBe('group');
  });

  it('进程组终止失败时回退到直杀', async () => {
    const directPids: number[] = [];
    const deps = createKillDeps({
      platform: 'linux',
      killGroup: () => {
        throw new Error('group unavailable');
      },
      killPid: (pid) => {
        directPids.push(pid);
        return true;
      },
    });

    const result = await killProcessTree(4321, deps);

    expect(directPids).toEqual([4321]);
    expect(result.mode).toBe('direct');
  });

  it('原生能力可用时优先使用原生终止', async () => {
    const taskkillPids: number[] = [];
    const deps = createKillDeps({
      platform: 'win32',
      runNativeKillTree: async () => true,
      runTaskkill: async (pid) => {
        taskkillPids.push(pid);
        return true;
      },
    });

    const result = await killProcessTree(5678, deps);

    expect(result.mode).toBe('native');
    expect(taskkillPids).toEqual([]);
  });

  it('启动标识不一致时跳过，避免 pid 复用误杀', async () => {
    const directPids: number[] = [];
    const deps = createKillDeps({
      readIdentity: () => ({ pid: 99, marker: 'reused' }),
      killPid: (pid) => {
        directPids.push(pid);
        return true;
      },
    });

    const result = await killProcessTree(
      { pid: 99, identity: { pid: 99, marker: 'original' } },
      deps,
    );

    expect(result.skippedReason).toBe('pid-reused');
    expect(result.attempted).toBe(false);
    expect(directPids).toEqual([]);
  });

  it('目标已退出时不重复终止', async () => {
    const deps = createKillDeps();
    const result = await killProcessTree({ pid: 99, isExited: () => true }, deps);

    expect(result.skippedReason).toBe('already-exited');
    expect(result.attempted).toBe(false);
  });

  it('回收子进程超时后终止进程树并返回超时结果', async () => {
    jest.useFakeTimers();
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });
    const child = new FakeReapChild();

    const promise = reapChild(child as unknown as ReapableChild, {
      timeoutMs: 50,
      killGraceMs: 50,
      deps,
    });
    await jest.advanceTimersByTimeAsync(50);
    await jest.advanceTimersByTimeAsync(50);
    const result = await promise;

    expect(groups).toEqual([4321]);
    expect(result).toMatchObject({ killed: true, timedOut: true, exited: false });
    jest.useRealTimers();
  });

  it('回收子进程正常退出时不触发终止', async () => {
    jest.useFakeTimers();
    const groups: number[] = [];
    const deps = createKillDeps({
      killGroup: (pid) => {
        groups.push(pid);
      },
    });
    const child = new FakeReapChild();
    setTimeout(() => child.emitExit(0, null), 20);

    const promise = reapChild(child as unknown as ReapableChild, { timeoutMs: 100, deps });
    await jest.advanceTimersByTimeAsync(20);
    const result = await promise;

    expect(groups).toEqual([]);
    expect(result).toMatchObject({ exited: true, killed: false, timedOut: false, code: 0 });
    jest.useRealTimers();
  });
});
