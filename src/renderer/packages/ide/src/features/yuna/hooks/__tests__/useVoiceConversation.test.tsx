/**
 * 语音输入状态机测试：端点事件自动停止、短语音丢弃、转写回调、401 提示、资源释放。
 * 浏览器录音 API 与 nodeServer 接口均以替身注入，覆盖状态流转而非真实设备。
 */
import { act, renderHook, waitFor } from '@testing-library/react';

import { useVoiceConversation } from '../../../../../../agent-chat/src/hooks/useVoiceConversation';

/** 端点检测请求替身 */
const mockEndpoint = jest.fn();
/** 转写请求替身 */
const mockTranscribe = jest.fn();
/** 中止在途转写替身 */
const mockCancelTranscribe = jest.fn();
/** 本地预览替身 */
const mockPreview = jest.fn();
/** 朗读避让替身 */
const mockDuck = jest.fn(async () => ({ data: { ok: true } }));
/** 朗读增益恢复替身 */
const mockUnduck = jest.fn(async () => ({ data: { ok: true } }));

jest.mock('../../../../../../agent-chat/src/apis/voice', () => ({
  useSttEndpoint: () => [{}, mockEndpoint],
  useSttTranscribe: () => [{}, mockTranscribe, mockCancelTranscribe],
  useSttPreview: () => [{}, mockPreview],
  useDuckVoice: () => [{}, mockDuck],
  useUnduckVoice: () => [{}, mockUnduck],
}));

/** 当前帧能量（控制是否检测到语音） */
let currentEnergy = 0.5;
/** 端点 push 返回的事件 */
let pushEvents: Array<{ type: 'speech-start' | 'speech-end'; atMs: number; durationMs?: number }> = [];

/** MediaRecorder 替身 */
class FakeMediaRecorder {
  /** 支持的类型探测 */
  static isTypeSupported(type: string): boolean {
    return type.startsWith('audio/webm');
  }
  /** 录音状态 */
  state: 'inactive' | 'recording' = 'inactive';
  /** 数据回调 */
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  /** 停止回调 */
  onstop: (() => void) | null = null;
  /** 开始录音 */
  start(): void {
    this.state = 'recording';
  }
  /** 停止录音并吐出数据 */
  stop(): void {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['voice-data'], { type: 'audio/webm' }) });
    this.onstop?.();
  }
}

/** 分析节点替身 */
class FakeAnalyser {
  /** 帧长度 */
  fftSize = 512;
  /** 连接 */
  connect(): void {}
  /** 断开 */
  disconnect(): void {}
  /** 填入选定能量 */
  getFloatTimeDomainData(target: Float32Array): void {
    target.fill(currentEnergy);
  }
}

/** 音频上下文替身 */
class FakeAudioContext {
  /** 上下文状态 */
  state: AudioContextState = 'running';
  /** 创建媒体源 */
  createMediaStreamSource(): { connect: () => void } {
    return { connect: () => undefined };
  }
  /** 创建分析节点 */
  createAnalyser(): FakeAnalyser {
    return new FakeAnalyser();
  }
  /** 恢复 */
  async resume(): Promise<void> {}
  /** 关闭 */
  async close(): Promise<void> {
    this.state = 'closed';
  }
}

/** 麦克风轨道停止替身 */
const stopTrack = jest.fn();
/** getUserMedia 替身 */
const getUserMedia = jest.fn();

/** 注册浏览器录音 API 替身 */
function installMediaMocks(): void {
  Object.defineProperty(window, 'MediaRecorder', {
    configurable: true,
    writable: true,
    value: FakeMediaRecorder,
  });
  Object.defineProperty(window, 'AudioContext', {
    configurable: true,
    writable: true,
    value: FakeAudioContext,
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia },
  });
}

describe('useVoiceConversation', () => {
  /** 可控时钟 */
  let fakeNow = 1_000;
  /** 时钟替身 */
  let nowSpy: jest.SpyInstance<number, []>;

  beforeEach(() => {
    currentEnergy = 0.5;
    pushEvents = [];
    stopTrack.mockReset();
    getUserMedia.mockReset();
    getUserMedia.mockResolvedValue({
      getTracks: () => [{ stop: stopTrack }],
    } as unknown as MediaStream);
    installMediaMocks();
    fakeNow = 1_000;
    nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => fakeNow);
    mockTranscribe.mockReset();
    mockCancelTranscribe.mockReset();
    mockPreview.mockReset();
    mockPreview.mockResolvedValue({ data: { ok: true, status: 'ok', text: '' } });
    mockDuck.mockClear();
    mockUnduck.mockClear();
    mockEndpoint.mockReset();
    mockEndpoint.mockImplementation((config: { data: { action: string } }) => {
      if (config.data.action === 'push') {
        return Promise.resolve({ data: { ok: true, events: pushEvents, speaking: false } });
      }
      return Promise.resolve({ data: { ok: true, events: [], speaking: false } });
    });
  });

  afterEach(() => {
    nowSpy.mockRestore();
  });

  it('端点 speech-end 触发自动停止并回调转写文本', async () => {
    pushEvents = [{ type: 'speech-end', atMs: 800, durationMs: 500 }];
    mockTranscribe.mockResolvedValue({ data: { text: ' 你好世界 ' } });
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({ language: 'auto', submitTrigger: 'release', onTranscript, onInsert }),
    );

    await act(async () => {
      await result.current.start();
    });
    expect(result.current.status).toBe('recording');
    expect(mockDuck).toHaveBeenCalledTimes(1);

    // info 帧采集约 100ms 触发一次 push；push 返回语音结束事件后自动转写
    fakeNow += 800;
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith('你好世界'));
    await waitFor(() => expect(result.current.status).toBe('idle'));
    const request = mockTranscribe.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(request.data.audioFileName).toBe('voice.webm');
    expect(request.data.language).toBeUndefined();
    expect(String(request.data.audioBase64)).not.toContain('data:');
    expect(mockEndpoint).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'finish' }) }),
    );
    expect(stopTrack).toHaveBeenCalled();
    expect(mockUnduck).toHaveBeenCalledTimes(1);
  });

  it('过短录音丢弃并提示未检测到语音', async () => {
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({ language: 'auto', submitTrigger: 'release', onTranscript, onInsert }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await result.current.stop();
    });

    expect(result.current.status).toBe('idle');
    expect(result.current.error?.key).toBe('app.voiceErrEmpty');
    expect(mockTranscribe).not.toHaveBeenCalled();
    expect(onTranscript).not.toHaveBeenCalled();
    expect(stopTrack).toHaveBeenCalled();
  });

  it('转写 401 映射为未配置密钥提示', async () => {
    mockTranscribe.mockRejectedValue({
      response: { status: 401, data: { message: 'Unauthorized' } },
    });
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({ language: 'en', submitTrigger: 'release', onTranscript, onInsert }),
    );

    await act(async () => {
      await result.current.start();
    });
    // info 等待至少一帧能量采样，避免被最短语音保护拦截
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await result.current.stop();
    });

    expect(result.current.status).toBe('idle');
    expect(result.current.error?.key).toBe('app.voiceErrAuth');
    expect(onTranscript).not.toHaveBeenCalled();
    const request = mockTranscribe.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(request.data.language).toBe('en');
  });

  it('never 策略只填入草稿不发送', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: ' 你好世界 ' } });
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'never',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await result.current.stop();
    });

    expect(onInsert).toHaveBeenCalledWith('你好世界');
    expect(onTranscript).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('say-submit 命中口令后裁剪并发送', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: '帮我检查一下 submit' } });
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'say-submit',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await result.current.stop();
    });

    expect(onTranscript).toHaveBeenCalledWith('帮我检查一下');
    expect(onInsert).not.toHaveBeenCalled();
  });

  it('重复停止只提交一次', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: '继续' } });
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'release',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await Promise.all([result.current.stop(), result.current.stop()]);
    });

    expect(mockTranscribe).toHaveBeenCalledTimes(1);
    expect(onTranscript).toHaveBeenCalledTimes(1);
  });

  it('转写期间取消后忽略迟到结果', async () => {
    let resolveTranscribe: ((value: { data: { text: string } }) => void) | undefined;
    mockTranscribe.mockImplementation(
      () =>
        new Promise<{ data: { text: string } }>((resolve) => {
          resolveTranscribe = resolve;
        }),
    );
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'release',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    let stopPromise: Promise<void> = Promise.resolve();
    act(() => {
      stopPromise = result.current.stop();
    });
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.cancel();
    });
    // info 取消必须中止在途转写请求，而非仅忽略迟到结果
    expect(mockCancelTranscribe).toHaveBeenCalledTimes(1);
    expect(mockUnduck).toHaveBeenCalled();
    await act(async () => {
      resolveTranscribe?.({ data: { text: '继续' } });
      await stopPromise;
    });

    expect(onTranscript).not.toHaveBeenCalled();
    expect(onInsert).not.toHaveBeenCalled();
    expect(result.current.status).toBe('idle');
  });

  it('卸载时中止在途转写请求', async () => {
    mockTranscribe.mockImplementation(() => new Promise(() => undefined));
    const { result, unmount } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'release',
        onTranscript: jest.fn(),
        onInsert: jest.fn(),
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    act(() => {
      void result.current.stop();
    });
    await waitFor(() => expect(mockTranscribe).toHaveBeenCalledTimes(1));
    unmount();
    expect(mockCancelTranscribe).toHaveBeenCalled();
  });

  it('发送失败时回退填入草稿并提示', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: '继续' } });
    const onTranscript = jest.fn().mockRejectedValue(new Error('send failed'));
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'release',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await result.current.stop();
    });

    expect(onInsert).toHaveBeenCalledWith('继续');
    expect(result.current.error?.key).toBe('app.voiceErrSubmit');
    expect(result.current.status).toBe('idle');
  });

  it('提交期间取消后不再回填草稿', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: '继续' } });
    let rejectTranscript: ((reason: Error) => void) | undefined;
    const onTranscript = jest.fn(
      () =>
        new Promise<void>((_resolve, reject) => {
          rejectTranscript = reject;
        }),
    );
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'release',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    let stopPromise: Promise<void> = Promise.resolve();
    act(() => {
      stopPromise = result.current.stop();
    });
    await waitFor(() => expect(onTranscript).toHaveBeenCalledTimes(1));
    act(() => {
      result.current.cancel();
    });
    await act(async () => {
      rejectTranscript?.(new Error('send failed'));
      await stopPromise;
    });

    expect(onInsert).not.toHaveBeenCalled();
    expect(result.current.error).toBeNull();
    expect(result.current.status).toBe('idle');
  });

  it('填入草稿失败时提示写入失败', async () => {
    mockTranscribe.mockResolvedValue({ data: { text: '你好世界' } });
    const onTranscript = jest.fn();
    const onInsert = jest.fn().mockRejectedValue(new Error('insert failed'));
    const { result } = renderHook(() =>
      useVoiceConversation({
        language: 'auto',
        submitTrigger: 'never',
        onTranscript,
        onInsert,
      }),
    );

    await act(async () => {
      await result.current.start();
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
    });
    fakeNow += 600;
    await act(async () => {
      await result.current.stop();
    });

    expect(onTranscript).not.toHaveBeenCalled();
    expect(result.current.error?.key).toBe('app.voiceErrInsert');
    expect(result.current.status).toBe('idle');
  });

  it('麦克风未授权时给出可读错误并回到空闲态', async () => {
    const denial = new Error('denied');
    denial.name = 'NotAllowedError';
    getUserMedia.mockRejectedValue(denial);
    const onTranscript = jest.fn();
    const onInsert = jest.fn();
    const { result } = renderHook(() =>
      useVoiceConversation({ language: 'auto', submitTrigger: 'release', onTranscript, onInsert }),
    );

    await act(async () => {
      await result.current.start();
    });

    expect(result.current.status).toBe('idle');
    expect(result.current.error?.key).toBe('app.voiceErrPermission');
    expect(mockTranscribe).not.toHaveBeenCalled();
  });
});
