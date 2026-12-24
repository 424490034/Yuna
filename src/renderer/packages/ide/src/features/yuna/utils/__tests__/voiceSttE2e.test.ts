/**
 * STT 端到端验收：有效语音转写后按策略提交、提交失败回退草稿、取消后忽略迟到结果
 */
import type { VoiceCapture } from '../../../../../../agent-chat/src/utils/voiceAudioCapture';
import { runVoiceStopFlow, type VoiceStopFlowParams } from '../../../../../../agent-chat/src/utils/voiceStopFlow';

jest.mock('../../../../../../agent-chat/src/utils/voiceConversationSupport', () => ({
  ...jest.requireActual('../../../../../../agent-chat/src/utils/voiceConversationSupport'),
  readBlobAsBase64: jest.fn(async () => 'YmFzZTY0'),
}));

/** 构造录音采集器替身 */
function makeCapture(overrides: Partial<VoiceCapture> = {}): VoiceCapture {
  return {
    start: jest.fn(async () => undefined),
    stop: jest.fn(async () => new Blob(['voice'], { type: 'audio/webm' })),
    cancel: jest.fn(),
    getMaxEnergy: () => 0.5,
    getElapsedMs: () => 2_000,
    ...overrides,
  };
}

/** 构造停止流程参数 */
function makeParams(
  overrides: Partial<VoiceStopFlowParams> = {},
): VoiceStopFlowParams {
  return {
    capture: makeCapture(),
    sessionId: 'voice-session',
    getLanguage: () => 'zh',
    getSubmitTrigger: () => 'release',
    isCurrent: () => true,
    waitEndpointTail: async () => undefined,
    pushEndpoint: jest.fn().mockResolvedValue({ data: { ok: true, events: [], speaking: false } }),
    transcribe: jest.fn().mockResolvedValue({ data: { text: '你好世界' } }),
    onTranscript: jest.fn().mockResolvedValue(undefined),
    onInsert: jest.fn().mockResolvedValue(undefined),
    setError: jest.fn(),
    updateStatus: jest.fn(),
    ...overrides,
  };
}

describe('STT 端到端验收', () => {
  it('有效语音转写后按提交策略发送并回收端点会话', async () => {
    const params = makeParams();
    await runVoiceStopFlow(params);
    expect(params.pushEndpoint).toHaveBeenCalledWith({
      data: { action: 'finish', sessionId: 'voice-session' },
    });
    expect(params.transcribe).toHaveBeenCalledWith({
      data: {
        audioBase64: expect.any(String),
        audioFileName: 'voice.webm',
        language: 'zh',
      },
    });
    expect(params.onTranscript).toHaveBeenCalledWith('你好世界');
    expect((params.updateStatus as jest.Mock).mock.calls.map(([next]) => next)).toEqual([
      'transcribing',
      'sending',
    ]);
  });

  it('提交失败回退草稿并提示提交错误', async () => {
    const params = makeParams({
      onTranscript: jest.fn().mockRejectedValue(new Error('send failed')),
    });
    await runVoiceStopFlow(params);
    expect(params.onInsert).toHaveBeenCalledWith('你好世界');
    expect(params.setError).toHaveBeenCalledWith({ key: 'app.voiceErrSubmit' });
  });

  it('取消后忽略迟到转写结果', async () => {
    /** 当前令牌是否有效 */
    let current = true;
    /** 手动结算的转写 */
    let resolveTranscribe: (value: { data: { text: string } }) => void = () => undefined;
    const params = makeParams({
      isCurrent: () => current,
      transcribe: jest.fn(
        () =>
          new Promise<{ data: { text: string } }>((resolve) => {
            resolveTranscribe = resolve;
          }),
      ),
    });
    const pending = runVoiceStopFlow(params);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    current = false;
    resolveTranscribe({ data: { text: '迟到文本' } });
    await pending;
    expect(params.onTranscript).not.toHaveBeenCalled();
    expect(params.onInsert).not.toHaveBeenCalled();
  });

  it('过短语音直接丢弃且不发起转写', async () => {
    const capture = makeCapture({ getElapsedMs: () => 100 });
    const params = makeParams({ capture });
    await runVoiceStopFlow(params);
    expect(capture.cancel).toHaveBeenCalled();
    expect(params.transcribe).not.toHaveBeenCalled();
    expect(params.setError).toHaveBeenCalledWith({ key: 'app.voiceErrEmpty' });
  });
});
