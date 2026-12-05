import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import type { ProcessTreeKillDeps } from '../../processTreeKillCore';

// 创建可注入的进程树终止依赖
export function createKillDeps(
  overrides: Partial<ProcessTreeKillDeps> = {},
): ProcessTreeKillDeps {
  return {
    platform: 'linux',
    readIdentity: () => null,
    killPid: () => true,
    killGroup: () => undefined,
    runTaskkill: async () => false,
    runNativeKillTree: async () => false,
    wait: async () => undefined,
    ...overrides,
  };
}

// 探针假子进程
export class FakeProbeChild extends EventEmitter {
  readonly pid: number;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  // 模拟直接结束
  kill(): boolean {
    return true;
  }

  // 模拟子进程退出
  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }

  // 模拟启动错误
  emitError(error: Error): void {
    this.emit('error', error);
  }
}

// Python 工作进程假子进程
export class FakePythonChild extends EventEmitter {
  readonly pid: number;
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  constructor(pid: number) {
    super();
    this.pid = pid;
  }

  // 模拟直接结束
  kill(): boolean {
    return true;
  }

  // 模拟启动成功
  emitSpawn(): void {
    this.emit('spawn');
  }

  // 模拟子进程退出
  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }

  // 模拟启动错误
  emitError(error: Error): void {
    this.emit('error', error);
  }

  // 模拟首个就绪帧
  emitReady(): void {
    this.stdout.write(`${JSON.stringify({ type: 'ready' })}\n`);
  }
}

// 可回收子进程假实现
export class FakeReapChild extends EventEmitter {
  readonly pid = 4321;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;

  // 模拟子进程退出
  emitExit(code: number | null, signal: NodeJS.Signals | null = null): void {
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
  }
}
