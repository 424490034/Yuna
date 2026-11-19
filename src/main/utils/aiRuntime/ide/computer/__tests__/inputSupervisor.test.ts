/**
 * @jest-environment node
 */
// info 输入 worker 监督用例：启动/停止/取消/强制终止、Escape 停止后拒绝输入、崩溃重启、无孤儿进程

import { DesktopError } from '../errors';
import {
  DesktopInputSupervisor,
  type InputWorkerProcess,
  type InputWorkerSpawn,
} from '../inputSupervisor';
import type { DesktopInputAction } from '../inputActions';

/** 假 worker 进程：记录写入并按请求回放响应 */
class FakeWorker implements InputWorkerProcess {
  pid: number | undefined;

  /** 写入的原始行 */
  readonly written: string[] = [];

  /** stdout 订阅者 */
  private stdoutHandler: ((chunk: string) => void) | null = null;

  /** stderr 订阅者 */
  private stderrHandler: ((chunk: string) => void) | null = null;

  /** 退出订阅者 */
  private exitHandler: ((code: number | null) => void) | null = null;

  /** 是否已 kill */
  killed = false;

  /** 是否已关闭 stdin（优雅停止路径） */
  inputEnded = false;

  /** 已收到的动作 */
  readonly actions: DesktopInputAction[] = [];

  /** 下一次响应是否模拟 Escape 停止 */
  escapeNext = false;

  /** 下一次响应是否失败 */
  failNext = false;

  constructor(pid = 1001) {
    this.pid = pid;
  }

  write(chunk: string): void {
    this.written.push(chunk);
    for (const line of chunk.split(/\r?\n/)) {
      if (line.trim() === '') continue;
      const request = JSON.parse(line) as { id: string; action: DesktopInputAction };
      this.actions.push(request.action);
      const response = this.escapeNext
        ? { id: request.id, ok: false, code: 'ESCAPE_STOPPED', reason: '用户按下 Escape' }
        : this.failNext
          ? { id: request.id, ok: false, code: 'INPUT_FAILED', reason: '注入失败' }
          : { id: request.id, ok: true, result: { x: request.action.kind === 'move' ? request.action.x : 0 } };
      this.escapeNext = false;
      this.failNext = false;
      queueMicrotask(() => this.stdoutHandler?.(`${JSON.stringify(response)}\n`));
    }
  }

  endInput(): void {
    this.inputEnded = true;
    queueMicrotask(() => this.exitHandler?.(0));
  }

  onStdout(handler: (chunk: string) => void): void {
    this.stdoutHandler = handler;
  }

  onStderr(handler: (chunk: string) => void): void {
    this.stderrHandler = handler;
  }

  onExit(handler: (code: number | null) => void): void {
    this.exitHandler = handler;
  }

  kill(): boolean {
    this.killed = true;
    queueMicrotask(() => this.exitHandler?.(1));
    return true;
  }

  /** 模拟 worker 崩溃 */
  crash(): void {
    this.exitHandler?.(1);
  }

  /** 模拟 stderr */
  emitStderr(text: string): void {
    this.stderrHandler?.(text);
  }
}

/** 构造监督器与进程工厂 */
function createHarness(): {
  supervisor: DesktopInputSupervisor;
  processes: FakeWorker[];
  killTree: jest.Mock;
} {
  const processes: FakeWorker[] = [];
  const killTree = jest.fn(async () => undefined);
  const spawn: InputWorkerSpawn = () => {
    const worker = new FakeWorker(2000 + processes.length);
    processes.push(worker);
    return worker;
  };
  const supervisor = new DesktopInputSupervisor({
    spawn,
    killTree,
    requestTimeoutMs: 3_000,
    stopTimeoutMs: 500,
    maxRestarts: 2,
  });
  return { supervisor, processes, killTree };
}

/** 构造移动动作 */
function move(x: number): DesktopInputAction {
  return { kind: 'move', x, y: 0 };
}

describe('DesktopInputSupervisor', () => {
  it('首次动作按需拉起 worker，并复用同一进程', async () => {
    const { supervisor, processes } = createHarness();
    await supervisor.run(move(1));
    await supervisor.run(move(2));
    expect(processes).toHaveLength(1);
    expect(processes[0]?.actions).toHaveLength(2);
    await supervisor.close();
  });

  it('Escape 停止后拒绝后续输入，直到用户确认恢复', async () => {
    const { supervisor, processes } = createHarness();
    processes.length = 0;
    await supervisor.start();
    const worker = processes[0]!;
    worker.escapeNext = true;
    await expect(supervisor.run(move(1))).rejects.toMatchObject({
      code: 'ESCAPE_STOPPED',
    });
    expect(supervisor.status().escapeStopped).toBe(true);
    await expect(supervisor.run(move(2))).rejects.toMatchObject({
      code: 'ESCAPE_STOPPED',
    });
    // info 后续动作没有到达 worker（无注入）
    expect(worker.actions.filter((action) => action.kind === 'move')).toHaveLength(1);
    await supervisor.resumeAfterEscape();
    expect(supervisor.status().escapeStopped).toBe(false);
    await supervisor.run(move(3));
    expect(worker.actions.filter((action) => action.kind === 'move')).toHaveLength(2);
    await supervisor.close();
  });

  it('取消动作会强制终止 worker 并清理进程', async () => {
    const { supervisor, processes, killTree } = createHarness();
    processes.length = 0;
    await supervisor.start();
    const worker = processes[0]!;
    // info 不回应请求，模拟卡死
    worker.write = () => undefined;
    const pending = supervisor.run({ kind: 'drag', fromX: 0, fromY: 0, toX: 10, toY: 10 });
    // info 等待请求真正写入后再取消，覆盖“执行中取消”路径
    await new Promise((resolve) => setTimeout(resolve, 0));
    await supervisor.cancel();
    await expect(pending).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(worker.killed).toBe(true);
    expect(killTree).toHaveBeenCalledWith(worker.pid);
    expect(supervisor.status().state).toBe('stopped');
  });

  it('强制终止关闭 stdin 并等待进程退出', async () => {
    const { supervisor, processes } = createHarness();
    await supervisor.start();
    const worker = processes[0]!;
    await supervisor.forceKill();
    expect(worker.killed).toBe(true);
    expect(supervisor.status().state).toBe('stopped');
  });

  it('崩溃后下一次调用自动重启，并累计重启次数', async () => {
    const { supervisor, processes } = createHarness();
    await supervisor.start();
    processes[0]!.crash();
    expect(supervisor.status().state).toBe('crashed');
    // info 崩溃后的下一次输入自动拉起新 worker
    await supervisor.run(move(1));
    expect(processes).toHaveLength(2);
    expect(supervisor.status().restarts).toBe(1);
    processes[1]!.crash();
    await supervisor.run(move(2));
    expect(processes).toHaveLength(3);
    expect(supervisor.status().restarts).toBe(2);
    await supervisor.close();
  });

  it('超过重启上限后明确失败，不留下进程', async () => {
    const { supervisor, processes } = createHarness();
    for (let index = 0; index < 6; index += 1) {
      await supervisor.start().catch(() => undefined);
      const worker = processes.at(-1);
      worker?.crash();
    }
    await expect(supervisor.start()).rejects.toBeInstanceOf(DesktopError);
    expect(supervisor.status().state).toBe('crashed');
    await supervisor.close();
  });

  it('停止后再次调用会重新启动（不残留孤儿）', async () => {
    const { supervisor, processes } = createHarness();
    await supervisor.start();
    await supervisor.stop();
    expect(supervisor.status().state).toBe('stopped');
    // info 优雅停止通过关闭 stdin 退出，不需要强杀
    expect(processes[0]!.inputEnded).toBe(true);
    expect(processes[0]!.killed).toBe(false);
    await supervisor.run(move(1));
    expect(processes).toHaveLength(2);
    await supervisor.close();
  });
});
