/**
 * xAI 语音配置与能力门控测试
 * @jest-environment node
 */
import {
  VoiceCapabilityError,
  assertVoiceCapability,
  isSpeechApi,
  isTranscriptionApi,
  isXaiProvider,
  resolveSpeechCapability,
  resolveTranscriptionCapability,
  resolveXaiVoiceConfig,
} from '../xaiVoiceConfig';

describe('xAI 语音能力门控', () => {
  it('转写/合成 API 标识识别', () => {
    expect(isTranscriptionApi('xai-stt')).toBe(true);
    expect(isTranscriptionApi('openai-transcriptions')).toBe(true);
    expect(isTranscriptionApi('openai-completions')).toBe(false);
    expect(isSpeechApi('xai-tts')).toBe(true);
    expect(isSpeechApi('openai-speech')).toBe(true);
    expect(isSpeechApi('xai-stt')).toBe(false);
  });

  it('提供方标识或 x.ai 主机命中 xAI', () => {
    expect(isXaiProvider({ provider: 'xai' })).toBe(true);
    expect(isXaiProvider({ provider: 'grok' })).toBe(true);
    expect(isXaiProvider({ provider: 'xai-oauth' })).toBe(true);
    expect(isXaiProvider({ baseUrl: 'https://api.x.ai/v1' })).toBe(true);
    expect(isXaiProvider({ provider: 'openai' })).toBe(false);
    expect(isXaiProvider({ baseUrl: 'https://api.openai.com/v1' })).toBe(false);
  });

  it('配置归一化：补齐 /v1 并选择专用 API', () => {
    expect(
      resolveXaiVoiceConfig({
        provider: 'xai',
        baseUrl: 'https://api.x.ai/',
        apiKey: ' key ',
      }),
    ).toEqual({
      isXai: true,
      baseUrl: 'https://api.x.ai/v1',
      apiKey: 'key',
      transcriptionApi: 'xai-stt',
      speechApi: 'xai-tts',
    });
    expect(
      resolveXaiVoiceConfig({
        provider: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        apiKey: 'k',
      }),
    ).toMatchObject({
      isXai: false,
      transcriptionApi: 'openai-transcriptions',
      speechApi: 'openai-speech',
    });
  });

  it('能力判定：缺凭据/缺地址/不支持 API 均禁用', () => {
    expect(
      resolveTranscriptionCapability({
        api: 'xai-stt',
        baseUrl: 'https://api.x.ai/v1',
        apiKey: '',
      }),
    ).toMatchObject({ enabled: false, code: 'missing-credentials' });
    expect(
      resolveTranscriptionCapability({
        api: 'xai-stt',
        baseUrl: '',
        apiKey: 'k',
      }),
    ).toMatchObject({ enabled: false, code: 'missing-base-url' });
    expect(
      resolveSpeechCapability({
        api: 'openai-completions',
        baseUrl: 'https://api.x.ai/v1',
        apiKey: 'k',
      }),
    ).toMatchObject({ enabled: false, code: 'unsupported-api' });
    expect(
      resolveTranscriptionCapability({
        api: 'xai-stt',
        baseUrl: 'https://api.x.ai/v1',
        apiKey: 'k',
      }),
    ).toMatchObject({ enabled: true, code: 'ok' });
  });

  it('断言禁用时给出可照做提示', () => {
    expect(() =>
      assertVoiceCapability(
        { enabled: false, code: 'missing-credentials', api: 'xai-stt' },
        'xAI 语音转写',
      ),
    ).toThrow(/未配置 xAI 语音转写 凭据/);
    expect(() =>
      assertVoiceCapability(
        { enabled: false, code: 'unsupported-api', api: 'chat' },
        'xAI 语音合成',
      ),
    ).toThrow(VoiceCapabilityError);
  });
});
