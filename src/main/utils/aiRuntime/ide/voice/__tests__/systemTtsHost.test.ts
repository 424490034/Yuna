/**
 * 系统朗读宿主单测（串行、优先级、中断、错误隔离、入口参数透传）
 *
 * @jest-environment node
 */

// info 隔离真实子进程：Windows 链路只校验 spawn 参数与环境变量
jest.mock('node:child_process', () => ({
  spawn: jest.fn(),
}));

// info 播放进程增益打桩：只校验调用参数，不触碰真实音频设备
jest.mock('../audioSessionGain', () => ({
  setProcessAudioGain: jest.fn(async () => true),
}));

// info 入口 profile 解析打桩：系统语音参数统一由 profile 注入（档案合并走真实实现）
jest.mock('../voiceSettingsCore', () => ({
  ...jest.requireActual('../voiceSettingsCore'),
  resolveTtsProfileForEntry: jest.fn(),
}));

import { EventEmitter } from 'node:events';
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import {
  createSystemTtsHost,
  defaultTtsSegmentRunner,
  setSystemOutputGain,
  type TtsSegmentRunner,
} from '../systemTtsHost';
import { resolveTtsProfileForEntry } from '../voiceSettingsCore';
import { setProcessAudioGain } from '../audioSessionGain';

/** 被 mock 的 spawn 句柄 */
const mockSpawn = spawn as jest.MockedFunction<typeof spawn>;
/** 被 mock 的入口 profile 解析 */
const mockResolveProfile = resolveTtsProfileForEntry as jest.MockedFunction<
  typeof resolveTtsProfileForEntry
>;
/** 被 mock 的进程增益应用 */
const mockSetProcessGain = setProcessAudioGain as jest.MockedFunction<typeof setProcessAudioGain>;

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

/** 构造系统语音 profile（默认音量 100、无语速/音色） */
function makeProfile(patch: Partial<ReturnType<typeof resolveTtsProfileForEntry>> = {}) {
  return {
    engine: 'system' as const,
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    localTtsModel: 'mms-en' as const,
    localTtsVoice: '',
    systemVoice: '',
    rate: null,
    volume: 100,
    ...patch,
  };
}

beforeEach(() => {
  mockSpawn.mockReset();
  mockResolveProfile.mockReset();
  mockSetProcessGain.mockReset();
  mockSetProcessGain.mockResolvedValue(true);
  mockResolveProfile.mockImplementation(() => makeProfile());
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
    // info 具体入口由调用方指定，调度层按入口 profile 取参数
    expect(mockResolveProfile).toHaveBeenCalledWith(undefined);
    // info 未指定音色时不强制 SelectVoice，沿用系统默认
    expect(options.env.TTS_VOICE).toBeUndefined();
  });

  it('Windows 系统朗读按 profile 传递音量/音色/语速', async () => {
    setPlatform('win32');
    mockSpawn.mockImplementation(() => makeFakeChildExiting(0));
    mockResolveProfile.mockImplementation(() =>
      makeProfile({ volume: 35, systemVoice: 'Microsoft Huihui', rate: 2 }),
    );

    await defaultTtsSegmentRunner('你好');

    const [, , options] = mockSpawn.mock.calls[0] as [
      string,
      string[],
      { env: NodeJS.ProcessEnv },
    ];
    expect(options.env.TTS_VOLUME).toBe('35');
    expect(options.env.TTS_VOICE).toBe('Microsoft Huihui');
    expect(options.env.TTS_RATE).toBe('2');
  });

  it('避让增益应用到活动朗读进程且不改播放文本', async () => {
    setPlatform('win32');
    const child = makeFakeChild() as EventEmitter & { kill: jest.Mock; pid?: number };
    child.pid = 4242;
    mockSpawn.mockImplementation(() => child as unknown as ChildProcess);

    const running = defaultTtsSegmentRunner('需要避让的文本');
    await new Promise<void>((resolve) => setImmediate(resolve));
    const applied = await setSystemOutputGain(0.25);

    expect(applied).toBe(true);
    expect(mockSetProcessGain).toHaveBeenCalledWith(4242, 0.25);

    child.emit('close', 0);
    await running;
    // info 复位模块级增益，避免影响后续用例
    await setSystemOutputGain(1);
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

  it('新会话丢弃旧会话尚未开始的待播片段', async () => {
    const log: string[] = [];
    const gate: { release?: () => void } = {};
    const runner = jest.fn(async (text: string) => {
      log.push(text);
      if (text === 'A1') {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
    });
    const host = createSystemTtsHost(runner);
    const first = host.speak('A1', 0, { sessionId: 'a' });
    const queued = host.speak('A2', 0, { sessionId: 'a' });
    const latest = host.speak('B1', 0, { sessionId: 'b' });

    expect(host.queue.pending().map((segment) => segment.text)).toEqual(['B1']);
    gate.release?.();
    await Promise.all([first, queued, latest]);
    expect(log).toEqual(['A1', 'B1']);
  });

  it('旧会话迟到分片不会抢回播放权', async () => {
    const log: string[] = [];
    const gate: { release?: () => void } = {};
    const runner = jest.fn(async (text: string) => {
      log.push(text);
      if (text === 'A1') {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
    });
    const host = createSystemTtsHost(runner);
    const first = host.speak('A1', 0, { sessionId: 'a' });
    const queuedOld = host.speak('A2', 0, { sessionId: 'a' });
    const latest = host.speak('B1', 0, { sessionId: 'b' });
    // 旧会话在切换后才到达的后续分片
    const lateOld = host.speak('A3', 0, { sessionId: 'a' });

    expect(host.queue.pending().map((segment) => segment.text)).toEqual(['B1']);
    gate.release?.();
    await Promise.all([first, queuedOld, latest, lateOld]);
    expect(log).toEqual(['A1', 'B1']);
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

  it('入口与等待语义透传执行器，不再携带语音参数', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('你好', 0, { entry: 'pet', awaitCompletion: true });
    expect(runner).toHaveBeenCalledWith('你好', { entry: 'pet', awaitCompletion: true });
  });

  it('未携带参数时执行器收到 undefined', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner);
    await host.speak('你好');
    expect(runner).toHaveBeenCalledWith('你好', undefined);
  });

  it('播放当前段时预取下一段（双缓冲）', async () => {
    const gate: { release?: () => void } = {};
    const runner = jest.fn(async () => {
      await new Promise<void>((resolve) => {
        gate.release = resolve;
      });
    });
    const prepare = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, { prepare });

    host.speak('第一段', 0, { sessionId: 's' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    host.speak('第二段', 0, { sessionId: 's' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    // info 首段播放期间，第二段应已被预取
    expect(prepare).toHaveBeenCalledWith('第二段', expect.objectContaining({ sessionId: 's' }));
    gate.release?.();
    host.stop();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  });

  it('队列空闲入队时预热首段', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const prepare = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, { prepare });

    host.speak('首段文本');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));

    expect(prepare).toHaveBeenCalledWith('首段文本', undefined);
    host.stop();
  });

  it('预取失败静默不阻断播放', async () => {
    const runner = jest.fn().mockResolvedValue(undefined);
    const prepare = jest.fn().mockRejectedValue(new Error('engine down'));
    const host = createSystemTtsHost(runner, { prepare });

    await host.speak('预取失败的文本');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(runner).toHaveBeenCalledTimes(1);
    host.stop();
  });

  it('正在播放的片段不重复预取', async () => {
    const gate: { release?: () => void } = {};
    const runner = jest.fn(async (text: string) => {
      if (text === '同段文本' && !gate.release) {
        await new Promise<void>((resolve) => {
          gate.release = resolve;
        });
      }
    });
    const prepare = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, { prepare });

    const first = host.speak('同段文本');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    // info 首段仍在播放时再次入队同文本：在途预取去重，不应重复发起
    const second = host.speak('同段文本');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(prepare).toHaveBeenCalledTimes(1);
    gate.release?.();
    await Promise.all([first, second]);
    host.stop();
  });

  it('stop 后不再登记预取', async () => {
    const gate: { release?: () => void } = {};
    const runner = jest.fn(async () => {
      await new Promise<void>((resolve) => {
        gate.release = resolve;
      });
    });
    const prepare = jest.fn().mockResolvedValue(undefined);
    const host = createSystemTtsHost(runner, { prepare });

    host.speak('第一段', 0, { sessionId: 's' });
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    host.stop();
    gate.release?.();
    host.speak('停止后的新段');
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(prepare).toHaveBeenCalledWith('停止后的新段', undefined);
    host.stop();
  });
});
