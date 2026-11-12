/**
 * 系统朗读宿主单测（串行、优先级、中断、错误隔离）
 *
 * @jest-environment node
 */

// info 隔离真实子进程：Windows 链路只校验 spawn 参数与环境变量
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import {
  createSystemTtsHost,
  defaultTtsSegmentRunner,
  type TtsSegmentRunner,
} from '../systemTtsHost';

/** 被 mock 的 spawn 句柄 */
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;

/** 构造可控假子进程（EventEmitter + kill 桩） */
function makeFakeChild(): EventEmitter & { kill: jest.Mock } {
  const child = new EventEmitter() as EventEmitter & { kill: jest.Mock };
  child.kill = jest.fn();
  return child;
}

/** 构造在微任务后以指定退出码结束的假子进程 */
function makeFakeChildExiting(code: number | null): ChildProcess {
  const child = makeFakeChild();
  queueMicrotask(() => child.emit('close', code));
  return child as unknown as ChildProcess;
}

/** process.platform 为值属性，用 defineProperty 打桩并在用例后还原 */
const originalPlatformDescriptor = Object.getOwnPropertyDescriptor(process, 'platform');

/** 临时替换 process.platform（平台分支依赖） */
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

beforeEach(() => {
  mockSpawn.mockReset();
});

afterEach(() => {
  defaultTtsSegmentRunner.stop?.();
  if (originalPlatformDescriptor) {
    Object.defineProperty(process, 'platform', originalPlatformDescriptor);
  }
});

describe('defaultTtsSegmentRunner Windows 传文本', () => {
  it('经环境变量 base64 传文本且不使用 stdin', async () => {
    setPlatform('win32');
    mockSpawn.mockImplementation(() => makeFakeChildExiting(0));

    const text = '第一段：中文标点，换行\n第二段 emoji 🎙️';
    await defaultTtsSegmentRunner(text);

    expect(mockSpawn).toHaveBeenCalledTimes(1);
    const [command, args, options] = mockSpawn.mock.calls[0] as [
      string,
      string[],
      { stdio: unknown; env: NodeJS.ProcessEnv },
    ];
    expect(command).toBe('powershell.exe');
    expect(options.stdio).toBe('ignore');
    const encoded = options.env.TTS_TEXT_B64;
    expect(typeof encoded).toBe('string');
    expect(Buffer.from(encoded as string, 'base64').toString('utf8')).toBe(text);
    // info 文本只走环境变量，脚本不再读 stdin
    const script = args[args.length - 1];
    expect(script).toContain('$env:TTS_TEXT_B64');
    expect(script).not.toContain('[Console]::In');
    // info 未指定音色时不强制 SelectVoice，沿用系统默认
    expect(options.env.TTS_VOICE).toBeUndefined();
  });

  it('Windows 系统朗读传递音量环境变量', async () => {
    setPlatform('win32');
    mockSpawn.mockImplementation(() => makeFakeChildExiting(0));

    await defaultTtsSegmentRunner('你好', { volume: 35 });

    const [, , options] = mockSpawn.mock.calls[0] as [
      string,
      string[],
      { env: NodeJS.ProcessEnv },
    ];
    expect(options.env.TTS_VOLUME).toBe('35');
  });

  it('空文本不启动进程', async () => {
    setPlatform('win32');
    await defaultTtsSegmentRunner(' \n\t ');
    expect(mockSpawn).not.toHaveBeenCalled();
  });

  it('退出码非零经 onError 上报', async () => {
    setPlatform('win32');
    mockSpawn.mockImplementation(() => makeFakeChildExiting(2));
    const onError = jest.fn();
    const host = createSystemTtsHost(defaultTtsSegmentRunner, { onError });

    await host.speak('会失败');

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toBeInstanceOf(Error);
    expect((onError.mock.calls[0][0] as Error).message).toBe('TTS 进程退出码 2');
    expect(onError.mock.calls[0][1]).toBe('会失败');
  });
});

describe('systemTtsHost', () => {
  it('多段朗读严格串行', async () => {
    const log: string[] = [];
    let active = 0;
    const host = createSystemTtsHost(async (text) => {
      active += 1;
      expect(active).toBe(1);
      log.push(`start:${text}`);
      await new Promise((resolve) => setTimeout(resolve, 5));
      log.push(`end:${text}`);
      active -= 1;
    });
    await Promise.all([host.speak('第一段'), host.speak('第二段')]);
    expect(log).toEqual(['start:第一段', 'end:第一段', 'start:第二段', 'end:第二段']);
  });

  it('空文本不入队', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('   ');
    expect(runner).not.toHaveBeenCalled();
  });

  it('中断清空待播并结算等待者', async () => {
    const runner = jest.fn().mockImplementation(
      () => new Promise<void>((resolve) => setTimeout(resolve, 20)),
    );
    const host = createSystemTtsHost(runner);
    const first = host.speak('正在播');
    const second = host.speak('排队中');
    host.stop();
    await Promise.all([first, second]);
    expect(host.queue.pending()).toHaveLength(0);
  });

  it('中断同时停止执行器（杀掉当前进程）', async () => {
    const stop = jest.fn();
    const runner = Object.assign(
      jest.fn().mockImplementation(() => new Promise<void>(() => undefined)),
      { stop },
    ) as TtsSegmentRunner;
    const host = createSystemTtsHost(runner);
    const pending = host.speak('正在播');
    host.stop();
    await pending;
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('awaitCompletion=true 时执行器失败向调用方 reject', async () => {
    const runner = jest.fn().mockRejectedValue(new Error('boom'));
    const onError = jest.fn();
    const host = createSystemTtsHost(runner, { onError });

    await expect(
      host.speak('会失败', 0, { awaitCompletion: true }),
    ).rejects.toThrow('boom');
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('awaitCompletion=false 时执行器失败仍 resolve', async () => {
    const runner = jest.fn().mockRejectedValue(new Error('boom'));
    const host = createSystemTtsHost(runner, { onError: jest.fn() });

    await expect(host.speak('会失败')).resolves.toBeUndefined();
  });

  it('单段失败不阻断后续片段', async () => {
    const onError = jest.fn();
    const runner = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom'))
      .mockResolvedValueOnce(undefined);
    const host = createSystemTtsHost(runner, { onError });
    await host.speak('会失败');
    await host.speak('应成功');
    expect(runner).toHaveBeenCalledTimes(2);
    expect(host.queue.playedCount).toBe(2);
    expect(onError).toHaveBeenCalledWith(expect.any(Error), '会失败');
  });

  it('音色与语速透传执行器', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('你好', 0, { voice: 'zh-CN-Xiaoxiao', rate: 2 });
    expect(runner).toHaveBeenCalledWith('你好', { voice: 'zh-CN-Xiaoxiao', rate: 2 });
  });

  it('未显式传参时按解析钩子补默认参数', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, {
      resolveDefaults: () => ({ voice: '默认音色', rate: 2 }),
    });
    await host.speak('你好');
    expect(runner).toHaveBeenCalledWith('你好', { voice: '默认音色', rate: 2 });
  });

  it('显式传参逐字段优先于解析默认', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, {
      resolveDefaults: () => ({ voice: '默认音色', rate: 2 }),
    });
    await host.speak('只覆盖音色', 0, { voice: '显式音色' });
    expect(runner).toHaveBeenCalledWith('只覆盖音色', { voice: '显式音色', rate: 2 });
    await host.speak('只覆盖语速', 0, { rate: -1 });
    expect(runner).toHaveBeenCalledWith('只覆盖语速', { voice: '默认音色', rate: -1 });
  });

  it('解析默认为空时不携带参数（保持系统默认）', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, { resolveDefaults: () => ({}) });
    await host.speak('你好');
    expect(runner).toHaveBeenCalledWith('你好', undefined);
  });
});
