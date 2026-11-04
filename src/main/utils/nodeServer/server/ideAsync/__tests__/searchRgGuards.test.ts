/**
 * rg 运行守卫测试：spawn 失败、stdin EPIPE、消费循环异常、路径告警、无退出码。
 * 目的：全树检索异常时必须有明确收敛路径，不能永久挂起工具调用。
 */

import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { spawn } from 'child_process';

jest.mock('child_process', () => {
  const actual = jest.requireActual('child_process') as Record<string, unknown>;
  return { ...actual, spawn: jest.fn() };
});

import {
  runRgSearchStreaming,
  type RgSearchParams,
  type RgStreamOnEvent,
} from '../searchRgCore';

/** 假子进程：stdout/stderr 用可写流，stdin 可手动触发 EPIPE */
interface FakeProc {
  stdout: PassThrough;
  stderr: PassThrough;
  stdin: PassThrough;
  kill: () => boolean;
  emit: (event: string, ...args: unknown[]) => boolean;
  on: (event: string, listener: (...args: unknown[]) => void) => FakeProc;
}

/** 记录 kill 次数，供「异常后主动结束子进程」断言 */
let killCount = 0;

/** 当前测试使用的假子进程 */
let currentProc: FakeProc;

/** 构造假子进程（事件与流均为可控内存对象） */
function makeProc(): FakeProc {
  const emitter = new EventEmitter();
  const proc: FakeProc = {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: new PassThrough(),
    kill: () => {
      killCount += 1;
      return true;
    },
    emit: (event: string, ...args: unknown[]) => emitter.emit(event, ...args),
    on: (event: string, listener: (...args: unknown[]) => void) => {
      emitter.on(event, listener);
      return proc;
    },
  };
  return proc;
}

/** 等待一个事件循环轮次，确保异步监听已挂载 */
function tick(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** 基础检索参数（spawn 已 mock，目录不参与真实扫描） */
function baseParams(): RgSearchParams {
  return { directory: process.cwd(), query: 'needle' };
}

describe('runRgSearchStreaming 卡死守卫', () => {
  beforeEach(() => {
    killCount = 0;
    currentProc = makeProc();
    jest
      .mocked(spawn)
      .mockReturnValue(currentProc as unknown as ChildProcessWithoutNullStreams);
  });

  afterEach(() => {
    currentProc.stdout.destroy();
    currentProc.stderr.destroy();
    currentProc.stdin.destroy();
    jest.clearAllMocks();
  });

  it('spawn 失败显式回错，不等待永不出现的 close', async () => {
    const pending = runRgSearchStreaming(baseParams(), () => undefined);
    await tick();
    const failure = Object.assign(new Error('spawn rg ENOENT'), { code: 'ENOENT' });
    currentProc.emit('error', failure);
    currentProc.stdout.end();

    const result = await pending;
    expect(result.error ?? '').toContain('rg failed to run');
    expect(result.error ?? '').toContain('ENOENT');
    expect(result.stats.exitCode).toBeNull();
  });

  it('stdin EPIPE 被吞掉，不产生未捕获异常且正常收尾', async () => {
    const pending = runRgSearchStreaming(baseParams(), () => undefined);
    await tick();
    const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
    expect(() => currentProc.stdin.emit('error', epipe)).not.toThrow();
    currentProc.stdout.end();
    currentProc.emit('close', 0, null);

    const result = await pending;
    expect(result.error).toBeUndefined();
    expect(result.stats.exitCode).toBe(0);
  });

  it('消费循环异常时主动 kill 子进程并上抛原始错误', async () => {
    const onEvent: RgStreamOnEvent = (event) => {
      if (event.type === 'match') {
        throw new Error('consumer boom');
      }
    };
    const pending = runRgSearchStreaming(baseParams(), onEvent);
    await tick();
    const matchLine = JSON.stringify({
      type: 'match',
      data: {
        path: { text: 'src/a.ts' },
        lines: { text: 'hit\n' },
        line_number: 1,
        submatches: [{ start: 0, end: 3 }],
      },
    });
    currentProc.stdout.end(`${matchLine}\n`);
    currentProc.emit('close', 0, null);

    await expect(pending).rejects.toThrow('consumer boom');
    expect(killCount).toBeGreaterThan(0);
  });

  it('exit=2 但只有路径告警时按正常结束处理', async () => {
    const pending = runRgSearchStreaming(baseParams(), () => undefined);
    await tick();
    currentProc.stderr.write('rg: /root/secret: Permission denied (os error 13)\n');
    currentProc.stdout.end();
    currentProc.emit('close', 2, null);

    const result = await pending;
    expect(result.error).toBeUndefined();
    expect(result.stats.exitCode).toBe(2);
    expect(result.stats.warnings ?? '').toContain('Permission denied');
  });

  it('进程无退出码且无信号时显式回错', async () => {
    const pending = runRgSearchStreaming(baseParams(), () => undefined);
    await tick();
    currentProc.stdout.end();
    currentProc.emit('close', null, null);

    const result = await pending;
    expect(result.error ?? '').toContain('without exit code');
    expect(result.stats.exitCode).toBeNull();
  });
});
