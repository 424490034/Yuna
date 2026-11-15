import { EventEmitter } from 'node:events';
import type { spawn } from 'node:child_process';

/** 假子进程 */
export interface FakeFfmpegProcess extends EventEmitter {
  /** 标准输出 */
  stdout: EventEmitter;
  /** 标准错误 */
  stderr: EventEmitter;
  /** 进程号 */
  pid: number;
  /** 结束进程 */
  kill: jest.Mock;
}

/** 创建假子进程 */
export const createFakeFfmpegProcess = (): FakeFfmpegProcess => {
  const proc = new EventEmitter() as FakeFfmpegProcess;
  proc.stdout = new EventEmitter();
  proc.stderr = new EventEmitter();
  proc.pid = 4242;
  proc.kill = jest.fn(() => true);
  return proc;
};

/** 子进程控制器 */
export interface FakeFfmpegSpawner {
  /** 注入的创建函数 */
  spawnFn: typeof spawn;
  /** 待消费的操作进程 */
  operations: FakeFfmpegProcess[];
  /** 创建调用记录 */
  spawnMock: jest.Mock;
}

/**
 * 创建假子进程工厂
 * @param version 版本号
 * @returns 子进程控制器
 */
export const createFakeFfmpegSpawner = (
  version = '6.0.1',
): FakeFfmpegSpawner => {
  const operations: FakeFfmpegProcess[] = [];
  const spawnMock = jest.fn((_command: string, args: readonly string[]) => {
    const proc = createFakeFfmpegProcess();
    if (args[0] === '-version') {
      setTimeout(() => {
        proc.stdout.emit('data', Buffer.from(`ffmpeg version ${version}`));
        proc.emit('close', 0);
      }, 0);
      return proc;
    }
    operations.push(proc);
    return proc;
  });
  return {
    spawnFn: spawnMock as unknown as typeof spawn,
    operations,
    spawnMock,
  };
};

/**
 * 等待条件成立
 * @param predicate 条件
 * @param timeoutMs 超时
 */
export const waitFor = async (
  predicate: () => boolean,
  timeoutMs = 1000,
): Promise<void> => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error('等待条件超时');
};

/**
 * 等待下一个操作进程
 * @param spawner 子进程控制器
 * @returns 操作进程
 */
export const takeOperation = async (
  spawner: FakeFfmpegSpawner,
): Promise<FakeFfmpegProcess> => {
  await waitFor(() => spawner.operations.length > 0);
  const proc = spawner.operations[0];
  spawner.operations.shift();
  return proc;
};
