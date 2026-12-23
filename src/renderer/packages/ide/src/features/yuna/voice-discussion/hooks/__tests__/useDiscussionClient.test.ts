/**
 * useDiscussionClient 测试：start/resume/end/close 指令、SSE 事件分发（asr-final / asr-error
 * 同 id 去重 / llm-delta 累积与清空 / tts-frame 转发 / interrupted 世代拒线 / brief-ready）、
 * SSE 通道重渲染不断开（close 语义真实化）、action 身份跨渲染稳定、close 尾传丢弃、
 * uploadSegment 参数、sendVad 节流、agent-speaking 打断模式联动、elapsedSec 本地兜底。
 * useRequest / useDiscussionRecorder / useDiscussionAudio / EventSource 全部替身注入。
 */
import { act, renderHook } from '@testing-library/react';

import { NodeIPCServerUrl } from '../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/consts/request';
import type {
  DesignBrief,
  DiscussionSnapshot,
} from '../../../../../../../agent-chat/src/vendor/shared/ide/discussionSettings';
import { useDiscussionClient } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionClient';
import { useDiscussionAudio } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionAudio';
import { useDiscussionRecorder } from '../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionRecorder';
import { useRequest } from '../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest';

// info 端口探测桩：固定测试端口
jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/config/setupAxios', () => ({
  getServePort: () => 14520,
}));

// info useRequest 桩：按 url 分流到 sessionFetch / audioFetch
jest.mock('../../../../../../../agent-chat/src/vendor/renderer/packages/ide/src/hooks/useRequest', () => ({
  useRequest: jest.fn(),
}));

// info 采音 hook 桩：只保留状态接口，回调经 mock 实参捕获
jest.mock('../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionRecorder', () => ({
  useDiscussionRecorder: jest.fn(),
}));

// info 播放 hook 桩：pushFrame/setEpoch/stopAll 可观测
jest.mock('../../../../../../../agent-chat/src/voice-discussion/hooks/useDiscussionAudio', () => ({
  useDiscussionAudio: jest.fn(),
}));

/** EventSource 替身：与 sseClient 测试同一形态；close 语义真实化——close 后派发 message 被忽略 */
class FakeEventSource {
  /** 已创建实例集合 */
  static instances: FakeEventSource[] = [];
  /** 连接地址 */
  url: string;
  /** open 回调 */
  onopen: ((ev: MessageEvent) => void) | null = null;
  /** message 回调 */
  onmessage: ((ev: MessageEvent) => void) | null = null;
  /** error 回调 */
  onerror: ((ev: MessageEvent) => void) | null = null;
  /** 是否已关闭（close 后不再派发 message，与真实 EventSource 行为一致） */
  closed = false;
  /** close 调用记录并置关闭态 */
  close = jest.fn((): void => {
    this.closed = true;
  });

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  /** 触发 message（已 close 时静默忽略） */
  message(data: string): void {
    if (this.closed) {
      return;
    }
    this.onmessage?.({ data } as MessageEvent);
  }
}

/** 采音 hook 替身返回（方法全部 jest.fn 供断言） */
const recorderApi = {
  recording: true,
  error: null,
  muted: false,
  start: jest.fn(),
  stop: jest.fn(),
  setMuted: jest.fn(),
  setInterruptMode: jest.fn(),
  flushInterruptPending: jest.fn(),
};

/** 播放 hook 替身返回 */
const audioApi = {
  speaking: false,
  progressSentenceId: -1,
  pushFrame: jest.fn(),
  stopAll: jest.fn(),
  setEpoch: jest.fn(),
  getRefFrame: jest.fn(() => null),
  getPlaybackActive: jest.fn(() => false),
  getPlaybackAudible: jest.fn(() => false),
};

/** 会话指令 fetch 替身 */
const sessionFetch = jest.fn();
/** 音频上行 fetch 替身 */
const audioFetch = jest.fn();
/** 采音 hook 最近一次入参（onSegment / onLevel / onVolume 测试回调） */
let recorderParams: {
  onSegment: (wavBase64: string) => void;
  onLevel: (rms: number) => void;
  onVolume?: (rms: number) => void;
} | null = null;

/** 构造会话快照 */
function makeSnapshot(overrides: Partial<DiscussionSnapshot> = {}): DiscussionSnapshot {
  return {
    sessionId: 'sess-1',
    phase: 'listening',
    depth: 2,
    elapsedSec: 0,
    messages: [],
    rail: { focus: 'f', rootQuestion: 'q', you: 'y', understanding: 'u', advice: 'a', persisted: false },
    pending: null,
    epoch: 0,
    brief: null,
    muted: false,
    moderatorOn: false,
    interruptOn: true,
    modelLabel: 'test-model',
    ...overrides,
  };
}

/** 构造 Design Brief */
function makeBrief(): DesignBrief {
  return {
    sessionId: 'sess-1',
    markdown: '# Brief',
    rootQuestion: 'R',
    changeCount: 0,
    injected: false,
    checkpointPath: 'cp.md',
  };
}

/** 触发一次 start 并等待完成 */
async function startSession(result: { current: ReturnType<typeof useDiscussionClient> }): Promise<void> {
  await act(async () => {
    await result.current.start();
  });
}

/** 在指定 SSE 连接上派发事件（act 包裹触发渲染） */
function emit(es: FakeEventSource, evt: unknown): void {
  act(() => {
    es.message(JSON.stringify(evt));
  });
}

beforeEach(() => {
  FakeEventSource.instances = [];
  (window as unknown as { EventSource: unknown }).EventSource = FakeEventSource;
  recorderParams = null;
  (useDiscussionRecorder as jest.Mock).mockImplementation((params: typeof recorderParams) => {
    recorderParams = params;
    return recorderApi;
  });
  (useDiscussionAudio as jest.Mock).mockImplementation(() => audioApi);
  (useRequest as jest.Mock).mockImplementation(
    (config: { url: string }) => {
      const fetchFn = config.url === NodeIPCServerUrl.AiDiscussionSession ? sessionFetch : audioFetch;
      return [{ loading: false }, fetchFn];
    },
  );
  sessionFetch.mockReset();
  audioFetch.mockReset();
  recorderApi.start.mockClear();
  recorderApi.stop.mockClear();
  recorderApi.setMuted.mockClear();
  recorderApi.setInterruptMode.mockClear();
  audioApi.pushFrame.mockClear();
  audioApi.stopAll.mockClear();
  audioApi.setEpoch.mockClear();
  sessionFetch.mockResolvedValue({ data: { ok: true, sessionId: 'sess-1', snapshot: makeSnapshot() } });
});

afterEach(() => {
  jest.useRealTimers();
  delete (window as unknown as { EventSource?: unknown }).EventSource;
});

describe('useDiscussionClient', () => {
  it('start 成功 → snapshot 置位 + SSE connect + recorder start', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    expect(result.current.snapshot).toBeNull();
    await startSession(result);
    expect(sessionFetch).toHaveBeenCalledWith({ data: { action: 'start', yunaWinId: '' } });
    expect(result.current.snapshot?.sessionId).toBe('sess-1');
    expect(result.current.phase).toBe('listening');
    expect(FakeEventSource.instances).toHaveLength(1);
    expect(recorderApi.start).toHaveBeenCalledTimes(1);
    expect(result.current.recording).toBe(true);
  });

  it('recorder onVolume 每帧透传写 volumeRef（UI 感应条数据源）', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    // info 模拟采音帧能量：volumeRef 被覆盖写入最新 RMS
    act(() => {
      recorderParams?.onVolume?.(0.42);
    });
    expect(result.current.volumeRef.current).toBe(0.42);
    act(() => {
      recorderParams?.onVolume?.(0.1);
    });
    expect(result.current.volumeRef.current).toBe(0.1);
  });

  it('start/resume 连接 SSE 携带 sessionId query（首帧回真实快照）', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    expect(FakeEventSource.instances[0].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-1',
    );
  });

  it('resume 命中活跃会话连接 SSE 携带 sessionId query', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await act(async () => {
      const resumed = await result.current.resume();
      expect(resumed).toBe(true);
    });
    expect(FakeEventSource.instances[0].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-1',
    );
  });

  it('I3 resume 带 sessionId 定向恢复（继续讨论语义）', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    sessionFetch.mockResolvedValue({
      data: { ok: true, sessionId: 'sess-9', snapshot: makeSnapshot({ sessionId: 'sess-9' }) },
    });
    await act(async () => {
      const resumed = await result.current.resume('sess-9');
      expect(resumed).toBe(true);
    });
    expect(sessionFetch).toHaveBeenCalledWith({ data: { action: 'resume', sessionId: 'sess-9', yunaWinId: '' } });
    expect(FakeEventSource.instances[0].url).toBe(
      'http://127.0.0.1:14520/api/ai/discussion/events?sessionId=sess-9',
    );
  });

  it('asr-final 追加 user 消息且同 segmentId 去重', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'asr-final', segmentId: 'seg-1', text: '你好' });
    emit(es, { type: 'asr-final', segmentId: 'seg-1', text: '你好' });
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ id: 'seg-1', role: 'user', kind: 'text', text: '你好' });
  });

  it('asr-error 同 segmentId 去重替换不堆叠', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'asr-error', segmentId: 'seg-1', message: 'boom' });
    emit(es, { type: 'asr-error', segmentId: 'seg-1', message: 'boom-again' });
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.messages[0]).toMatchObject({ id: 'err-seg-1', text: '[识别失败] boom-again' });
  });

  it('applySnapshot 触发重渲染后 SSE 仍保持连接（channel 身份稳定，清理 effect 不误断开）', async () => {
    const { result, rerender } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    // info applySnapshot 已触发重渲染，清理 effect 不得跑 disconnectSse
    expect(es.close).not.toHaveBeenCalled();
    rerender();
    expect(es.close).not.toHaveBeenCalled();
    // info 重渲染后事件仍可达状态（close 语义真实化：close 后 message 会被忽略）
    emit(es, { type: 'asr-final', segmentId: 'seg-1', text: '你好' });
    expect(result.current.messages).toHaveLength(1);
  });

  it('start/end/close 等 action 身份跨渲染稳定（actionsContext 稳定）', async () => {
    const { result, rerender } = renderHook(() => useDiscussionClient());
    const before = {
      start: result.current.start,
      resume: result.current.resume,
      end: result.current.end,
      close: result.current.close,
      setDepth: result.current.setDepth,
      setMuted: result.current.setMuted,
    };
    await startSession(result);
    rerender();
    expect(result.current.start).toBe(before.start);
    expect(result.current.resume).toBe(before.resume);
    expect(result.current.end).toBe(before.end);
    expect(result.current.close).toBe(before.close);
    expect(result.current.setDepth).toBe(before.setDepth);
    expect(result.current.setMuted).toBe(before.setMuted);
  });

  it('llm-delta 累积 streamingText（换代清空重起）；assistant message 到达清空', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'llm-delta', turnId: 't1', delta: 'A' });
    emit(es, { type: 'llm-delta', turnId: 't1', delta: 'B' });
    expect(result.current.streamingText).toBe('AB');
    // info 换代：新 turnId 直接重起
    emit(es, { type: 'llm-delta', turnId: 't2', delta: 'C' });
    expect(result.current.streamingText).toBe('C');
    emit(es, { type: 'message', message: { id: 'm1', role: 'assistant', kind: 'text', text: 'C 收尾' } });
    expect(result.current.streamingText).toBe('');
    expect(result.current.messages).toHaveLength(1);
  });

  it('tts-frame 转发 pushFrame；interrupted → setEpoch + stopAll + streamingText 清空', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'llm-delta', turnId: 't1', delta: 'X' });
    const frame = { type: 'tts-frame', epoch: 0, sentenceId: 1, seq: 0, final: true, audio: 'QUJD', mime: 'audio/mpeg' };
    emit(es, frame);
    expect(audioApi.pushFrame).toHaveBeenCalledWith(frame);
    expect(result.current.streamingText).toBe('X');
    emit(es, { type: 'interrupted', epoch: 1 });
    expect(audioApi.setEpoch).toHaveBeenCalledWith(1);
    expect(audioApi.stopAll).toHaveBeenCalled();
    expect(result.current.streamingText).toBe('');
  });

  it('interrupted 后旧世代帧 pushFrame 被拒线：setEpoch 先于旧帧 pushFrame', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'interrupted', epoch: 2 });
    emit(es, { type: 'tts-frame', epoch: 1, sentenceId: 9, seq: 0, final: true, audio: 'QQ==', mime: 'audio/mpeg' });
    expect(audioApi.setEpoch).toHaveBeenCalledWith(2);
    expect(audioApi.pushFrame).toHaveBeenCalled();
    // info 播放核心按 epoch 拒线：这里断言 setEpoch 先于旧帧到达（调序契约）
    expect(audioApi.setEpoch.mock.invocationCallOrder[0]).toBeLessThan(
      audioApi.pushFrame.mock.invocationCallOrder[0],
    );
  });

  it('brief-ready → brief 置位', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    emit(FakeEventSource.instances[0], { type: 'brief-ready', brief: makeBrief() });
    expect(result.current.brief?.markdown).toBe('# Brief');
  });

  it('end → 停采音并保留状态窗口等 brief-ready', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    emit(FakeEventSource.instances[0], { type: 'asr-final', segmentId: 'seg-1', text: '你好' });
    sessionFetch.mockResolvedValue({
      data: {
        ok: true,
        sessionId: 'sess-1',
        snapshot: makeSnapshot({
          phase: 'converging',
          messages: [{ id: 'seg-1', role: 'user', kind: 'text', text: '你好' }],
        }),
      },
    });
    await act(async () => {
      await result.current.end();
    });
    expect(sessionFetch).toHaveBeenCalledWith({ data: { action: 'end', sessionId: 'sess-1' } });
    expect(recorderApi.stop).toHaveBeenCalled();
    expect(result.current.messages).toHaveLength(1);
    expect(result.current.phase).toBe('converging');
  });

  it('close → SSE 断开 + 停采音 + stopAll + 状态全量清空', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    emit(FakeEventSource.instances[0], { type: 'asr-final', segmentId: 'seg-1', text: '你好' });
    act(() => {
      result.current.close();
    });
    expect(FakeEventSource.instances[0].close).toHaveBeenCalled();
    expect(recorderApi.stop).toHaveBeenCalled();
    expect(audioApi.stopAll).toHaveBeenCalled();
    expect(result.current.snapshot).toBeNull();
    expect(result.current.messages).toHaveLength(0);
    expect(result.current.phase).toBe('idle');
  });

  it('close 先清会话 id / 停上传：recorder.stop 的 flush 尾段不上行', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    // info 模拟 recorder.stop 内 flush 触发的尾段 onSegment 回调
    recorderApi.stop.mockImplementationOnce(() => {
      recorderParams?.onSegment('TAIL');
    });
    act(() => {
      result.current.close();
    });
    expect(recorderApi.stop).toHaveBeenCalled();
    expect(audioFetch).not.toHaveBeenCalled();
  });

  it('uploadSegment 携带本地递增 segmentId 与 sessionId', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    act(() => {
      result.current.uploadSegment('WAV1');
    });
    act(() => {
      result.current.uploadSegment('WAV2');
    });
    expect(audioFetch).toHaveBeenCalledWith({ data: { type: 'stt', sessionId: 'sess-1', segmentId: 'seg-1', audioBase64: 'WAV1' } });
    expect(audioFetch).toHaveBeenLastCalledWith({ data: { type: 'stt', sessionId: 'sess-1', segmentId: 'seg-2', audioBase64: 'WAV2' } });
  });

  it('sendVad 节流：100ms 内多调只上行一次', async () => {
    jest.useFakeTimers();
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    act(() => {
      result.current.sendVad(0.5);
      result.current.sendVad(0.6);
      result.current.sendVad(0.7);
    });
    expect(audioFetch).toHaveBeenCalledTimes(1);
    expect(audioFetch).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'vad', sessionId: 'sess-1', level: 0.5 }) });
    act(() => {
      jest.advanceTimersByTime(120);
      result.current.sendVad(0.8);
    });
    expect(audioFetch).toHaveBeenCalledTimes(2);
  });

  it('sendVad 上行携带最近 asr-final 文本与时间戳（M7 backchannel 让位）', async () => {
    jest.useFakeTimers();
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    emit(es, { type: 'asr-final', segmentId: 'seg-1', text: '好的' });
    act(() => {
      result.current.sendVad(0.5);
    });
    expect(audioFetch).toHaveBeenCalledWith({
      data: expect.objectContaining({ type: 'vad', sessionId: 'sess-1', level: 0.5, lastText: '好的' }),
    });
    const firstCall = (audioFetch.mock.calls[0]?.[0] as { data: { lastTextTs: number; ts: number } }).data;
    expect(firstCall.lastTextTs).toBe(firstCall.ts);
    expect(typeof firstCall.lastTextTs).toBe('number');
    // info 节流后再次上行：lastText 仍携带最近转写
    act(() => {
      jest.advanceTimersByTime(120);
      result.current.sendVad(0.6);
    });
    expect(audioFetch).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ type: 'vad', sessionId: 'sess-1', level: 0.6, lastText: '好的' }),
    });
    jest.useRealTimers();
  });

  it('sendVad 无 asr-final 时不携带 lastText 字段', async () => {
    jest.useFakeTimers();
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    act(() => {
      result.current.sendVad(0.5);
    });
    const call = audioFetch.mock.calls[0]?.[0] as { data: Record<string, unknown> };
    expect(call.data.type).toBe('vad');
    expect(call.data.lastText).toBeUndefined();
    jest.useRealTimers();
  });

  it('agent-speaking 时 recorder 打断模式置 true；onLevel 仅此时上行 vad', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    const es = FakeEventSource.instances[0];
    expect(recorderApi.setInterruptMode).toHaveBeenLastCalledWith(false);
    // info listening 阶段 onLevel 不上行
    act(() => {
      recorderParams?.onLevel(0.9);
    });
    expect(audioFetch).not.toHaveBeenCalled();
    emit(es, { type: 'state', phase: 'agent-speaking', elapsedSec: 3 });
    expect(recorderApi.setInterruptMode).toHaveBeenLastCalledWith(true);
    act(() => {
      recorderParams?.onLevel(0.9);
    });
    expect(audioFetch).toHaveBeenCalledWith({ data: expect.objectContaining({ type: 'vad', sessionId: 'sess-1', level: 0.9 }) });
    emit(es, { type: 'state', phase: 'listening', elapsedSec: 4 });
    expect(recorderApi.setInterruptMode).toHaveBeenLastCalledWith(false);
  });

  it('elapsedSec 本地兜底：活跃阶段每秒 +1，state 事件覆盖基准', async () => {
    jest.useFakeTimers();
    sessionFetch.mockResolvedValue({
      data: { ok: true, sessionId: 'sess-1', snapshot: makeSnapshot({ elapsedSec: 10 }) },
    });
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    expect(result.current.elapsedSec).toBe(10);
    await act(async () => {
      jest.advanceTimersByTime(3000);
    });
    expect(result.current.elapsedSec).toBe(13);
    emit(FakeEventSource.instances[0], { type: 'state', phase: 'listening', elapsedSec: 20 });
    await act(async () => {
      jest.advanceTimersByTime(1000);
    });
    expect(result.current.elapsedSec).toBe(21);
  });

  it('setMuted → 本地置位 + recorder 镜像 + audio mute 上行', async () => {
    const { result } = renderHook(() => useDiscussionClient());
    await startSession(result);
    await act(async () => {
      await result.current.setMuted(true);
    });
    expect(result.current.muted).toBe(true);
    expect(recorderApi.setMuted).toHaveBeenCalledWith(true);
    expect(audioFetch).toHaveBeenCalledWith({ data: { type: 'mute', sessionId: 'sess-1', muted: true } });
  });
});
