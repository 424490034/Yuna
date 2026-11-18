/**
 * synthesizeSentence 引擎适配测试（task 5）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 5 个关键面：
 * - online 模式请求形态（URL/method/body/Authorization）
 * - 200 → 返回 bytes + audio/mp3
 * - 非 200 → 抛错含 status
 * - baseUrl 空 → 抛错
 * - system/local → 抛 tts-mode-not-supported-yet
 */

import type { DiscussionTtsSettings } from '../../../../../../../shared/ide/discussionVoiceSettings';
import { synthesizeSentence } from '../ttsEngines';

/** 构造指定模式的 TTS 生效配置（未指明字段取在线缺省值） */
function makeTts(overrides: Partial<DiscussionTtsSettings>): DiscussionTtsSettings {
  return {
    mode: 'online',
    baseUrl: 'https://tts.example.com/v1',
    apiKey: 'sk-test',
    model: 'tts-1',
    voice: 'alloy',
    speed: 1.2,
    ...overrides,
  };
}

/** 构造 200 音频响应（arrayBuffer 返回指定字节） */
function makeAudioResponse(bytes: number[]): Response {
  const body = Uint8Array.from(bytes);
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () => body.buffer,
  } as unknown as Response;
}

describe('synthesizeSentence', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    // info jsdom 环境未内置 fetch，先挂载占位实现再替换为 mock
    if (typeof globalThis.fetch !== 'function') {
      globalThis.fetch = jest.fn() as unknown as typeof fetch;
    }
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('online 模式请求形态（URL/method/body/Authorization）', async () => {
    fetchMock.mockResolvedValue(makeAudioResponse([1, 2, 3]));

    await synthesizeSentence('你好世界', makeTts({}));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://tts.example.com/v1/audio/speech');
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ Authorization: 'Bearer sk-test', 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({
      model: 'tts-1',
      voice: 'alloy',
      speed: 1.2,
      input: '你好世界',
      response_format: 'mp3',
    });
  });

  it('200 返回 bytes + audio/mp3', async () => {
    fetchMock.mockResolvedValue(makeAudioResponse([255, 0, 128]));

    const result = await synthesizeSentence('句子', makeTts({}));

    expect(Buffer.isBuffer(result.audio)).toBe(true);
    expect(result.audio).toEqual(Buffer.from([255, 0, 128]));
    expect(result.mime).toBe('audio/mp3');
  });

  it('非 200 抛错含 status', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 503 } as unknown as Response);

    await expect(synthesizeSentence('句子', makeTts({}))).rejects.toThrow('503');
  });

  it('baseUrl 空串抛错', async () => {
    await expect(synthesizeSentence('句子', makeTts({ baseUrl: '' }))).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('system/local 模式抛 tts-mode-not-supported-yet', async () => {
    await expect(synthesizeSentence('句子', makeTts({ mode: 'system' }))).rejects.toThrow(
      'tts-mode-not-supported-yet',
    );
    await expect(synthesizeSentence('句子', makeTts({ mode: 'local' }))).rejects.toThrow(
      'tts-mode-not-supported-yet',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
