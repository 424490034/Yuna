/**
 * useDiscussionAudio 测试：单帧起播、链式调度、epoch 拒线、解码竞态丢弃、stopAll、连败降级 audio 队列、speaking 翻转、卸载清理。
 * jsdom 无真实 Web Audio，AudioContext / BufferSource / audio 元素全部用替身注入。
 */
import { act, renderHook } from '@testing-library/react';

import { useDiscussionAudio } from '../useDiscussionAudio';

/** 当前 AudioContext 时间（测试可控） */
let ctxTime = 100;

/** 解码替身（逐用例配置 resolve / reject） */
const decodeImpl = jest.fn<Promise<AudioBuffer>, [ArrayBuffer]>();

/** 已创建的 AudioContext 替身集合（供卸载断言 close） */
const createdContexts: FakeAudioContext[] = [];

/** 已创建的 BufferSource 替身集合 */
const createdSources: FakeSource[] = [];

/** 已创建的 audio 元素替身集合 */
const createdAudios: FakeAudio[] = [];

/** AudioBuffer 替身（仅 duration 参与调度计算） */
class FakeBuffer {
  /** 音频时长（秒） */
  duration: number;
  constructor(duration: number) {
    this.duration = duration;
  }
}

/** BufferSource 替身：start/stop 可记录，onended 测试手动触发 */
class FakeSource {
  /** 调度起始时间（start 入参记录） */
  startedAt: number | null = null;
  /** 结束回调（测试手动触发） */
  onended: (() => void) | null = null;
  /** 是否已 stop */
  stopped = false;
  /** 连接目标 */
  connect = jest.fn();
  /** start 调度记录 */
  start(when?: number): void {
    this.startedAt = typeof when === 'number' ? when : 0;
  }
  /** stop 记录 */
  stop(): void {
    this.stopped = true;
  }
}

/** audio 元素替身：src / onended / play / pause 全可观测 */
class FakeAudio {
  /** 数据 URL */
  src = '';
  /** 播完回调（测试手动触发） */
  onended: (() => void) | null = null;
  /** 播放调用记录 */
  play = jest.fn();
  /** 暂停调用记录 */
  pause = jest.fn();
}

/** AudioContext 替身：currentTime 实时读、decode/createBufferSource/close 全替身 */
class FakeAudioContext {
  /** 目的地节点占位 */
  destination = {};
  constructor() {
    createdContexts.push(this);
  }
  /** 当前时间实时读取（测试中途推进仍生效） */
  get currentTime(): number {
    return ctxTime;
  }
  /** 创建 BufferSource 替身 */
  createBufferSource(): FakeSource {
    const source = new FakeSource();
    createdSources.push(source);
    return source;
  }
  /** 解码替身转发 */
  decodeAudioData(data: ArrayBuffer): Promise<AudioBuffer> {
    return decodeImpl(data);
  }
  /** 关闭替身 */
  close = jest.fn();
}

/** 原始 createElement（非 audio 标签回退真实实现） */
const realCreateElement = document.createElement.bind(document);

/** 构造 tts-frame 事件（单帧整句默认 seq 0 final true） */
function frame(epoch: number, sentenceId: number, seq = 0, final = true) {
  return { type: 'tts-frame' as const, epoch, sentenceId, seq, final, audio: 'QUJD', mime: 'audio/mpeg' };
}

/** 推帧并冲刷微任务（解码 promise 链在 act 内 settle） */
async function pushAndFlush(current: { pushFrame: (evt: ReturnType<typeof frame>) => void }, evt: ReturnType<typeof frame>): Promise<void> {
  act(() => {
    current.pushFrame(evt);
  });
  await act(async () => {});
}

beforeEach(() => {
  ctxTime = 100;
  createdContexts.length = 0;
  createdSources.length = 0;
  createdAudios.length = 0;
  decodeImpl.mockReset();
  // info 拦截 audio 元素创建，其余标签回退真实实现
  jest.spyOn(document, 'createElement').mockImplementation(((tag: string, options?: ElementCreationOptions) => {
    if (tag === 'audio') {
      const el = new FakeAudio();
      createdAudios.push(el);
      return el as unknown as HTMLAudioElement;
    }
    return realCreateElement(tag, options);
  }) as typeof document.createElement);
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value: FakeAudioContext,
  });
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('useDiscussionAudio', () => {
  it('单帧句：pushFrame → 解码 → 立即调度 start(currentTime + 0.02)', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(1) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    expect(decodeImpl).toHaveBeenCalledTimes(1);
    const source = createdSources[0];
    expect(source).toBeDefined();
    expect(source.startedAt).toBeCloseTo(100.02, 6);
    expect(source.connect).toHaveBeenCalled();
    expect(result.current.speaking).toBe(true);
    expect(result.current.progressSentenceId).toBe(1);
  });

  it('两句链式：第二句 start = 第一句理论结束时间（prevEnd）', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(5) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    await pushAndFlush(result.current, frame(0, 2));
    const first = createdSources[0];
    const second = createdSources[1];
    expect(first.startedAt).toBeCloseTo(100.02, 6);
    // info 第一句 100.02 起播 5 秒，第二句必须排到 105.02 而非立刻插播
    expect(second.startedAt).toBeCloseTo(105.02, 6);
    expect(second.startedAt as number).toBeGreaterThanOrEqual((first.startedAt as number) + 5);
  });

  it('epoch 拒线：setEpoch(2) 后旧世代帧直接丢弃不解码', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(1) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    act(() => {
      result.current.setEpoch(2);
    });
    await pushAndFlush(result.current, frame(1, 1));
    expect(decodeImpl).not.toHaveBeenCalled();
    expect(createdSources).toHaveLength(0);
    expect(result.current.speaking).toBe(false);
  });

  it('解码竞态：解码挂起期间 setEpoch，resolve 后不入队不调度', async () => {
    let resolveDecode!: (buffer: AudioBuffer) => void;
    decodeImpl.mockReturnValue(
      new Promise<AudioBuffer>((resolve) => {
        resolveDecode = resolve;
      }),
    );
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    // info 解码挂起期间排队 → speaking 为 true
    expect(result.current.speaking).toBe(true);
    act(() => {
      result.current.setEpoch(1);
    });
    await act(async () => {
      resolveDecode(new FakeBuffer(2) as unknown as AudioBuffer);
    });
    expect(createdSources).toHaveLength(0);
    expect(result.current.speaking).toBe(false);
  });

  it('stopAll：已调度 source 全部 stop 且 speaking 复位', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(4) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    await pushAndFlush(result.current, frame(0, 2));
    expect(createdSources).toHaveLength(2);
    act(() => {
      result.current.stopAll();
    });
    expect(createdSources[0].stopped).toBe(true);
    expect(createdSources[1].stopped).toBe(true);
    expect(result.current.speaking).toBe(false);
  });

  it('decode 连败 2 次 → 粘滞降级：失败句转 audio 队列，后续帧不再解码', async () => {
    decodeImpl.mockRejectedValueOnce(new Error('decode fail 1')).mockRejectedValueOnce(new Error('decode fail 2'));
    const { result } = renderHook(() => useDiscussionAudio());
    // info 第 1 次失败：计数 1，该句丢弃
    await pushAndFlush(result.current, frame(0, 1));
    // info 第 2 次失败：达到阈值进入降级，该句仍持有 base64 → 转 audio 队列
    await pushAndFlush(result.current, frame(0, 2));
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].src).toBe('data:audio/mpeg;base64,QUJD');
    expect(createdAudios[0].play).toHaveBeenCalled();
    // info 降级粘滞：第 3 句不再触碰 decodeAudioData，直接入 audio 队列（第 1 句未播完则排队）
    await pushAndFlush(result.current, frame(0, 3));
    expect(decodeImpl).toHaveBeenCalledTimes(2);
    expect(createdAudios).toHaveLength(1);
    expect(result.current.speaking).toBe(true);
    // info 第 1 句 onended 后接续播放第 3 句
    act(() => {
      createdAudios[0].onended?.();
    });
    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[1].src).toBe('data:audio/mpeg;base64,QUJD');
  });

  it('speaking 翻转：入队为 true，队列播完（onended）后为 false', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(2) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    expect(result.current.speaking).toBe(true);
    act(() => {
      createdSources[0].onended?.();
    });
    expect(result.current.speaking).toBe(false);
  });

  it('卸载清理：已调度 source stop 且 AudioContext close', async () => {
    decodeImpl.mockResolvedValue(new FakeBuffer(2) as unknown as AudioBuffer);
    const { result, unmount } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    unmount();
    expect(createdSources[0].stopped).toBe(true);
    expect(createdContexts[0].close).toHaveBeenCalled();
  });
});
