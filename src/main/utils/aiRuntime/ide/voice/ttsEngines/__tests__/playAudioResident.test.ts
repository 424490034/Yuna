/**
 * WAV 播放器常驻进程单测：进程复用、串行、中断、异常退出重建
 *
 * @jest-environment node
 */

// info 隔离真实子进程：只校验常驻协议（stdin 送路径 + START/DONE 标记）
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

import { EventEmitter } from 'node:events';
import { spawn, type ChildProcess } from 'node:child_process';

import { playWavFile, stopWavPlayback } from '../playAudio';

/** 被 mock 的 spawn */
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;

/** 假常驻进程句柄 */
interface FakeChild extends EventEmitter {
  /** stdin 桩 */
  stdin: { write: jest.Mock; end: jest.Mock };
  /** stdout（测试手动 emit data） */
  stdout: EventEmitter;
  /** 终止桩 */
  kill: jest.Mock;
  /** 进程 id */
  pid: number;
}

/** 构造假常驻进程 */
function makeFakeChild(pid = 1234): FakeChild {
  const child = new EventEmitter() as FakeChild;
  child.stdin = { write: jest.fn(() => true), end: jest.fn() };
  child.stdout = new EventEmitter();
  child.kill = jest.fn();
  child.pid = pid;
  return child;
}

/** 模拟常驻进程输出一行标记 */
function emitMark(child: FakeChild, ...marks: string[]): void {
  child.stdout.emit('data', Buffer.from(`${marks.join('\n')}\n`));
}

/** process.platform 打桩（模块内按调用时读取） */
const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform');

/** 临时切换平台 */
function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
}

beforeEach(() => {
  mockSpawn.mockReset();
  setPlatform('win32');
  // info 清空上一用例遗留的常驻会话
  stopWavPlayback();
});

afterEach(() => {
  stopWavPlayback();
  if (originalPlatform) {
    Object.defineProperty(process, 'platform', originalPlatform);
  }
});

describe('playAudio 常驻进程', () => {
  it('首次播放创建进程，后续播放复用同一进程', async () => {
    const child = makeFakeChild();
    mockSpawn.mockReturnValue(child as unknown as ChildProcess);

    const first = playWavFile('/tmp/a.wav');
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    emitMark(child, 'START', 'DONE');
    await first;

    const second = playWavFile('/tmp/b.wav');
    // info 第二段不再新建进程
    expect(mockSpawn).toHaveBeenCalledTimes(1);
    emitMark(child, 'START', 'DONE');
    await second;

    // info 两段路径都以 UTF-8 base64 送入同一进程（规避中文路径代码页问题）
    expect(child.stdin.write).toHaveBeenNthCalledWith(
      1,
      `${Buffer.from('/tmp/a.wav', 'utf8').toString('base64')}\n`,
    );
    expect(child.stdin.write).toHaveBeenNthCalledWith(
      2,
      `${Buffer.from('/tmp/b.wav', 'utf8').toString('base64')}\n`,
    );
  });

  it('START 标记触发 onStart 回调', async () => {
    const child = makeFakeChild();
    mockSpawn.mockReturnValue(child as unknown as ChildProcess);
    const onStart = jest.fn();

    const playing = playWavFile('/tmp/a.wav', { onStart });
    expect(onStart).not.toHaveBeenCalled();
    emitMark(child, 'START');
    expect(onStart).toHaveBeenCalledTimes(1);
    emitMark(child, 'DONE');
    await playing;
  });

  it('多段严格串行：前一段 DONE 之前后一段不结算', async () => {
    const child = makeFakeChild();
    mockSpawn.mockReturnValue(child as unknown as ChildProcess);

    const first = playWavFile('/tmp/a.wav');
    const second = playWavFile('/tmp/b.wav');
    /** 第二段是否已结算 */
    let secondSettled = false;
    void second.then(() => {
      secondSettled = true;
    });

    emitMark(child, 'START', 'DONE');
    await first;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(secondSettled).toBe(false);

    emitMark(child, 'START', 'DONE');
    await second;
    expect(secondSettled).toBe(true);
  });

  it('中断后等待方以 TTS_ABORTED 结束并终止进程', async () => {
    const child = makeFakeChild();
    mockSpawn.mockReturnValue(child as unknown as ChildProcess);

    const playing = playWavFile('/tmp/a.wav');
    stopWavPlayback();

    await expect(playing).rejects.toMatchObject({ code: 'TTS_ABORTED' });
    expect(child.kill).toHaveBeenCalled();
  });

  it('进程异常退出时在途请求失败，下次播放重建进程', async () => {
    const broken = makeFakeChild(1111);
    mockSpawn.mockReturnValueOnce(broken as unknown as ChildProcess);

    const playing = playWavFile('/tmp/a.wav');
    broken.emit('close', 1);
    await expect(playing).rejects.toThrow(/退出/);

    const rebuilt = makeFakeChild(2222);
    mockSpawn.mockReturnValueOnce(rebuilt as unknown as ChildProcess);
    const next = playWavFile('/tmp/b.wav');
    expect(mockSpawn).toHaveBeenCalledTimes(2);
    emitMark(rebuilt, 'START', 'DONE');
    await next;
  });
});
