/**
 * STT 端点检测会话测试：逐帧能量驱动语音段边界与噪声丢弃
 */

import sttEndpoint, {
  type SttEndpointRequest,
  type SttEndpointResponse,
} from '../sttEndpoint';

/** 构造请求信封 */
function call(body: SttEndpointRequest): Promise<SttEndpointResponse> {
  return sttEndpoint({
    requestBody: { body },
  } as unknown as Parameters<typeof sttEndpoint>[0]);
}

describe('sttEndpoint 逐帧端点检测', () => {
  const options = { frameMs: 100, silenceMs: 300, minSpeechMs: 100 };

  it('语音后连续静音产出 speech-end', async () => {
    const start = await call({ action: 'start', sessionId: 's1', options });
    expect(start.ok).toBe(true);
    const pushed = await call({
      action: 'push',
      sessionId: 's1',
      energies: [0.9, 0.9, 0.01, 0.01, 0.01],
    });
    expect(pushed.events.map((event) => event.type)).toEqual(['speech-start', 'speech-end']);
    expect(pushed.speaking).toBe(false);
  });

  it('过短语音不产出 speech-end（噪声丢弃）', async () => {
    await call({ action: 'start', sessionId: 's2', options: { ...options, minSpeechMs: 500 } });
    const pushed = await call({
      action: 'push',
      sessionId: 's2',
      energies: [0.9, 0.01, 0.01, 0.01],
    });
    expect(pushed.events.some((event) => event.type === 'speech-end')).toBe(false);
    const finished = await call({ action: 'finish', sessionId: 's2' });
    expect(finished.events).toEqual([]);
  });

  it('finish 在说话中收尾并结束会话', async () => {
    await call({ action: 'start', sessionId: 's3', options });
    await call({ action: 'push', sessionId: 's3', energies: [0.9, 0.9] });
    const finished = await call({ action: 'finish', sessionId: 's3' });
    expect(finished.events.map((event) => event.type)).toEqual(['speech-end']);
    const missing = await call({ action: 'push', sessionId: 's3', energies: [0.9] });
    expect(missing.ok).toBe(false);
    expect(missing.error).toBe('session-not-found');
  });

  it('非法会话与非法能量安全处理', async () => {
    const missing = await call({ action: 'start', sessionId: '' });
    expect(missing.error).toBe('invalid-session-id');
    await call({ action: 'start', sessionId: 's4', options });
    const pushed = await call({
      action: 'push',
      sessionId: 's4',
      energies: [Number.NaN, 2, -1] as unknown as number[],
    });
    expect(pushed.ok).toBe(true);
    expect(pushed.events[0]?.type).toBe('speech-start');
  });
});
