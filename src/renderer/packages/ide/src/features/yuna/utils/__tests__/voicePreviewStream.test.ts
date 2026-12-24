/**
 * 录音预览流测试：节奏节流、在途合并、慢预览停用与释放
 */
import { createVoicePreviewStream } from '../../../../../../agent-chat/src/utils/voicePreviewStream';

/** 生成音频片段 */
function makeBlob(): Blob {
  return new Blob(['audio'], { type: 'audio/webm' });
}

describe('createVoicePreviewStream', () => {
  /** 可控时钟 */
  let clock = 0;

  /** 构造预览流 */
  function build(send: jest.Mock, onText = jest.fn(), intervalMs = 700) {
    return createVoicePreviewStream({
      sessionId: 'voice-1',
      getLanguage: () => 'zh',
      send,
      onText,
      intervalMs,
      now: () => clock,
      readBase64: async () => 'YmFzZTY0',
    });
  }

  beforeEach(() => {
    clock = 0;
  });

  it('首次推送到点发送并回填预览文本', async () => {
    const send = jest.fn().mockResolvedValue({
      data: { ok: true, status: 'ok', text: ' 你好 ' },
    });
    const onText = jest.fn();
    const stream = build(send, onText);
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledWith({
      data: {
        sessionId: 'voice-1',
        audioBase64: 'YmFzZTY0',
        audioFileName: 'voice-preview.webm',
        language: 'zh',
      },
    });
    expect(onText).toHaveBeenCalledWith('你好');
  });

  it('未到节奏间隔的推送被忽略', async () => {
    const send = jest.fn().mockResolvedValue({
      data: { ok: true, status: 'ok', text: '第一段' },
    });
    const stream = build(send);
    await stream.push(makeBlob());
    clock = 100;
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledTimes(1);
    clock = 700;
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('在途请求期间的新推送被合并丢弃', async () => {
    /** 手动结算首个请求，后续请求直接成功 */
    let resolveSend: (value: { data: { ok: boolean; status: 'ok'; text: string } }) => void = () =>
      undefined;
    const send = jest.fn(() => {
      if (send.mock.calls.length > 1) {
        return Promise.resolve({ data: { ok: true, status: 'ok' as const, text: '' } });
      }
      return new Promise<{ data: { ok: boolean; status: 'ok'; text: string } }>((resolve) => {
        resolveSend = resolve;
      });
    });
    const stream = build(send);
    const first = stream.push(makeBlob());
    clock = 800;
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledTimes(1);
    resolveSend({ data: { ok: true, status: 'ok', text: '完成' } });
    await first;
    clock = 1_600;
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('慢预览返回 throttled 后彻底停用', async () => {
    const onText = jest.fn();
    const send = jest.fn().mockResolvedValue({
      data: { ok: true, status: 'throttled', text: '慢' },
    });
    const stream = build(send, onText);
    await stream.push(makeBlob());
    expect(onText).toHaveBeenCalledWith('慢');
    expect(stream.disabled).toBe(true);
    clock = 5_000;
    await stream.push(makeBlob());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('本地不可用或请求失败时静默停用', async () => {
    const unavailable = jest
      .fn()
      .mockResolvedValue({ data: { ok: true, status: 'unavailable', text: '' } });
    const stream = build(unavailable);
    await stream.push(makeBlob());
    expect(stream.disabled).toBe(true);

    const failing = jest.fn().mockRejectedValue(new Error('boom'));
    const second = build(failing);
    await second.push(makeBlob());
    expect(second.disabled).toBe(true);
  });

  it('释放后不再发送也不再回填', async () => {
    const send = jest.fn().mockResolvedValue({
      data: { ok: true, status: 'ok', text: '迟到' },
    });
    const onText = jest.fn();
    const stream = build(send, onText);
    stream.dispose();
    await stream.push(makeBlob());
    expect(send).not.toHaveBeenCalled();
    expect(onText).not.toHaveBeenCalled();
  });
});
