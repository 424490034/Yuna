/**
 * 云端合成分流测试：非 xAI 返回 null、门控禁用与参数透传
 * @jest-environment node
 */
import { synthesizeXaiCloudSpeech } from '../voiceCloudSpeech';

const mockSynthesizeXaiVoice = jest.fn();

jest.mock('../xaiTtsRunner', () => ({
  synthesizeXaiVoice: (...args: unknown[]) => mockSynthesizeXaiVoice(...args),
}));

beforeEach(() => {
  jest.clearAllMocks();
});

describe('synthesizeXaiCloudSpeech', () => {
  it('非 xAI 提供方返回 null，交给既有链路', async () => {
    await expect(
      synthesizeXaiCloudSpeech({
        config: {
          provider: 'openai',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'k',
        },
        text: 'hello',
      }),
    ).resolves.toBeNull();
    expect(mockSynthesizeXaiVoice).not.toHaveBeenCalled();
  });

  it('xAI 缺凭据时明确禁用', async () => {
    await expect(
      synthesizeXaiCloudSpeech({
        config: { provider: 'xai', baseUrl: 'https://api.x.ai', apiKey: '' },
        text: 'hello',
      }),
    ).rejects.toMatchObject({ code: 'missing-credentials' });
    expect(mockSynthesizeXaiVoice).not.toHaveBeenCalled();
  });

  it('xAI 可用时透传 speed/pcm 并返回结果', async () => {
    mockSynthesizeXaiVoice.mockResolvedValue({
      audio: new Uint8Array([1, 2]),
      mimeType: 'audio/pcm',
      format: 'pcm',
      usage: { input: 0, output: 0, totalTokens: 0 },
    });
    const result = await synthesizeXaiCloudSpeech({
      config: { provider: 'xai', baseUrl: 'https://api.x.ai', apiKey: 'token' },
      text: 'hello',
      voiceId: 'eve',
      speed: 1.2,
      format: 'pcm',
      sampleRate: 16_000,
    });
    expect(result).toMatchObject({ format: 'pcm', mimeType: 'audio/pcm' });
    expect(mockSynthesizeXaiVoice).toHaveBeenCalledWith(
      expect.objectContaining({
        text: 'hello',
        voice: 'eve',
        speed: 1.2,
        format: 'pcm',
        sampleRate: 16_000,
      }),
      { baseUrl: 'https://api.x.ai/v1', apiKey: 'token' },
    );
  });
});
