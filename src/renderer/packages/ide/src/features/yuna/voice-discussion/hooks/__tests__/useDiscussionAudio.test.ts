/**
 * useDiscussionAudio 测试：单帧起播、链式调度、epoch 拒线、解码竞态丢弃、stopAll、连败降级 audio 队列、降级 error/play 拒绝恢复、speaking 翻转、卸载清理、getRefFrame 参考帧切片。
 * jsdom 无真实 Web Audio，AudioContext / BufferSource / audio 元素全部用替身注入。
 */
import { act, renderHook } from '@testing-library/react';

import { useDiscussionAudio } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionAudio';
import { DISCUSSION_FRAME_SAMPLES } from '../../../../../../../agent-chat/src/voice-discussion/utils/audioResampler';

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

/** play() 拒绝一次性开关（置位后下一次 play 返回 rejected promise） */
let audioPlayRejectOnce = false;

/** AudioBuffer 替身（duration 参与调度计算；channelData 供参考帧切片） */
class FakeBuffer {
  /** 音频时长（秒） */
  duration: number;
  /** 采样率（与 AudioContext 一致；参考帧重采样用） */
  sampleRate = 16000;
  /** 声道数据（0..duration×采样率 样本，默认静音可注入正弦） */
  channelData: Float32Array;
  constructor(duration: number, fill?: (index: number) => number) {
    this.duration = duration;
    this.channelData = new Float32Array(Math.max(1, Math.round(duration * 16000)));
    if (fill) {
      for (let i = 0; i < this.channelData.length; i += 1) {
        this.channelData[i] = fill(i);
      }
    }
  }
  /** 声道数据读取（Web Audio AudioBuffer 形状） */
  getChannelData(): Float32Array {
    return this.channelData;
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

/** audio 元素替身：src / onended / onerror / play / pause 全可观测 */
class FakeAudio {
  /** 数据 URL */
  src = '';
  /** 播完回调（测试手动触发） */
  onended: (() => void) | null = null;
  /** 加载/解码失败回调（测试手动触发） */
  onerror: ((ev: Event) => void) | null = null;
  /** 播放调用记录（按开关返回 rejected promise 模拟自动播放拒绝） */
  play = jest.fn((): Promise<void> | undefined => {
    if (audioPlayRejectOnce) {
      audioPlayRejectOnce = false;
      return Promise.reject(new Error('play blocked'));
    }
    return undefined;
  });
  /** 暂停调用记录 */
  pause = jest.fn();
}

/** AudioContext 替身：currentTime 实时读、decode/createBufferSource/close 全替身 */
class FakeAudioContext {
  /** 目的地节点占位 */
  destination = {};
  /** 采样率（16k，与采音链一致，参考帧偏移换算用） */
  sampleRate = 16000;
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

/** 构造 tts-frame 事件（单帧整句默认 seq 0 final true；audio 为可区分各句的 base64 数据） */
function frame(epoch: number, sentenceId: number, seq = 0, final = true, audio = 'QUJD') {
  return { type: 'tts-frame' as const, epoch, sentenceId, seq, final, audio, mime: 'audio/mpeg' };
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
  audioPlayRejectOnce = false;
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
    expect(result.current.progressSentenceId).toBe(2);
    act(() => {
      result.current.stopAll();
    });
    expect(createdSources[0].stopped).toBe(true);
    expect(createdSources[1].stopped).toBe(true);
    expect(result.current.speaking).toBe(false);
    // info 进度句归零：避免新开/恢复会话沿用上一会话高亮
    expect(result.current.progressSentenceId).toBe(-1);
  });

  it('decode 连败 2 次 → 粘滞降级：失败句转 audio 队列，后续帧不再解码', async () => {
    decodeImpl.mockRejectedValueOnce(new Error('decode fail 1')).mockRejectedValueOnce(new Error('decode fail 2'));
    const { result } = renderHook(() => useDiscussionAudio());
    // info 第 1 次失败：计数 1，该句丢弃
    await pushAndFlush(result.current, frame(0, 1));
    // info 第 2 次失败：达到阈值进入降级，该句仍持有 base64 → 转 audio 队列
    await pushAndFlush(result.current, frame(0, 2, 0, true, 'QUJD'));
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].src).toBe('data:audio/mpeg;base64,QUJD');
    expect(createdAudios[0].play).toHaveBeenCalled();
    // info 降级粘滞：第 3 句不再触碰 decodeAudioData，直接入 audio 队列（第 1 句未播完则排队）
    await pushAndFlush(result.current, frame(0, 3, 0, true, 'RUZH'));
    expect(decodeImpl).toHaveBeenCalledTimes(2);
    expect(createdAudios).toHaveLength(1);
    expect(result.current.speaking).toBe(true);
    // info 第 2 句 onended 后接续播放第 3 句（数据不同，证明是接播而非重播）
    act(() => {
      createdAudios[0].onended?.();
    });
    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[1].src).toBe('data:audio/mpeg;base64,RUZH');
    expect(createdAudios[1].play).toHaveBeenCalled();
  });

  it('降级 audio 加载 error：按当句结束处理，接续下一句播放', async () => {
    decodeImpl.mockRejectedValueOnce(new Error('decode fail 1')).mockRejectedValueOnce(new Error('decode fail 2'));
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    await pushAndFlush(result.current, frame(0, 2, 0, true, 'QUJD'));
    expect(createdAudios).toHaveLength(1);
    // info 第 3 句入队排队（队头仍在播）
    await pushAndFlush(result.current, frame(0, 3, 0, true, 'RUZH'));
    expect(createdAudios).toHaveLength(1);
    // info data 加载 error 触发队头出队，接续第 3 句
    act(() => {
      createdAudios[0].onerror?.(new Event('error'));
    });
    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[1].src).toBe('data:audio/mpeg;base64,RUZH');
    expect(createdAudios[1].play).toHaveBeenCalled();
    expect(result.current.speaking).toBe(true);
    expect(result.current.progressSentenceId).toBe(3);
  });

  it('降级 audio play() 拒绝：走恢复路径出队，后续句可起播', async () => {
    audioPlayRejectOnce = true;
    decodeImpl.mockRejectedValueOnce(new Error('decode fail 1')).mockRejectedValueOnce(new Error('decode fail 2'));
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    // info 第 2 句入队起播，play() 立即拒绝 → 队列恢复 → 队列排空 speaking 复位
    await pushAndFlush(result.current, frame(0, 2, 0, true, 'QUJD'));
    expect(createdAudios).toHaveLength(1);
    expect(createdAudios[0].play).toHaveBeenCalled();
    expect(result.current.speaking).toBe(false);
    // info 第 3 句入队可正常起播（未因 play 拒绝停摆）
    await pushAndFlush(result.current, frame(0, 3, 0, true, 'RUZH'));
    expect(createdAudios).toHaveLength(2);
    expect(createdAudios[1].src).toBe('data:audio/mpeg;base64,RUZH');
    expect(createdAudios[1].play).toHaveBeenCalled();
    expect(result.current.speaking).toBe(true);
    expect(result.current.progressSentenceId).toBe(3);
  });

  it('迟到解码 rejection：世代推进期间失败不计连败，不伪触发粘滞降级', async () => {
    let rejectDecode!: (reason?: unknown) => void;
    decodeImpl.mockReturnValueOnce(
      new Promise<AudioBuffer>((_resolve, reject) => {
        rejectDecode = reject;
      }),
    );
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    // info 解码挂起期间推进世代，随后 rejection 到站应被拒线
    act(() => {
      result.current.setEpoch(1);
    });
    await act(async () => {
      rejectDecode(new Error('late fail'));
    });
    expect(createdAudios).toHaveLength(0);
    // info 新世代仅再失败 1 次：连败计数若已伪触发应为 1+1=2 会降级；修复后计数 1 不降级
    decodeImpl.mockRejectedValueOnce(new Error('decode fail'));
    await pushAndFlush(result.current, frame(1, 2));
    expect(createdAudios).toHaveLength(0);
    expect(result.current.speaking).toBe(false);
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

  it('getRefFrame：未播放时回 null，起播后按“最近 64ms 窗口”切 16k 参考帧', async () => {
    // info 恒值 0.5 填充声道数据，切片结果可直接按偏移断言
    decodeImpl.mockResolvedValue(new FakeBuffer(1, () => 0.5) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    // info 未播放：getRefFrame 回 null
    expect(result.current.getRefFrame()).toBeNull();
    await pushAndFlush(result.current, frame(0, 1));
    const source = createdSources[0]!;
    expect(source.startedAt).toBeCloseTo(100.02, 6);
    // info 起播瞬间尚无完整 64ms 历史：回 null
    ctxTime = 100.02;
    expect(result.current.getRefFrame()).toBeNull();
    // info 播放满一个采音帧后：窗口覆盖 buffer 头部 1024 样本
    ctxTime = 100.02 + 0.064;
    const refAfterFrame = result.current.getRefFrame();
    expect(refAfterFrame).not.toBeNull();
    expect(refAfterFrame).toHaveLength(DISCUSSION_FRAME_SAMPLES);
    expect(refAfterFrame![0]).toBeCloseTo(0.5, 6);
    // info 播放推进到 0.1s：窗口仍取最近 64ms（偏移 576）
    ctxTime = 100.12;
    const refMid = result.current.getRefFrame();
    expect(refMid![0]).toBeCloseTo(0.5, 6);
    // info 延迟 64ms 取更早窗口，仍命中本句
    expect(result.current.getRefFrame(64)).not.toBeNull();
    // info 播放进度超出 buffer 尾部（1s 时长，此刻=101.03 > 101.02）：回 null
    ctxTime = 101.03;
    expect(result.current.getRefFrame()).toBeNull();
    // info 播完回调后（source 出集合）：回 null
    ctxTime = 100.12;
    act(() => {
      source.onended?.();
    });
    expect(result.current.getRefFrame()).toBeNull();
  });

  it('getRefFrame/isAudible：多句链式取当前播放句；stopAll 后回 null', async () => {
    // info 两句不同填充值（第一句 0.1 / 第二句 0.9）区分当前句切片来源
    decodeImpl.mockResolvedValueOnce(new FakeBuffer(2, () => 0.1) as unknown as AudioBuffer);
    decodeImpl.mockResolvedValueOnce(new FakeBuffer(2, () => 0.9) as unknown as AudioBuffer);
    const { result } = renderHook(() => useDiscussionAudio());
    await pushAndFlush(result.current, frame(0, 1));
    await pushAndFlush(result.current, frame(0, 2));
    const first = createdSources[0]!;
    const second = createdSources[1]!;
    // info 第一句起播 100.02 时长 2s；此刻推进到 101.5（第一句播放中）：切片值 0.1
    ctxTime = 101.5;
    expect(result.current.getPlaybackAudible()).toBe(true);
    expect(result.current.getRefFrame()![0]).toBeCloseTo(0.1, 6);
    // info 此刻推进到 102.5（第二句播放中 102.02 起播）：切片值 0.9
    ctxTime = 102.5;
    expect(result.current.getRefFrame()![0]).toBeCloseTo(0.9, 6);
    // info 第一句 onended 迟到触发不影响第二句参考帧
    act(() => {
      first.onended?.();
    });
    expect(result.current.getRefFrame()![0]).toBeCloseTo(0.9, 6);
    // info stopAll 清队：回 null 且不再出声
    act(() => {
      result.current.stopAll();
    });
    expect(result.current.getRefFrame()).toBeNull();
    expect(result.current.getPlaybackAudible()).toBe(false);
    expect(second.stopped).toBe(true);
  });
});
