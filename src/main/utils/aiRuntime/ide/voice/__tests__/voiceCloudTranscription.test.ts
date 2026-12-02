/**
 * 云端转写分流测试：xAI 门控、用量回传与 OpenAI 兼容兜底
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VoiceCapabilityError } from '../xaiVoiceConfig';
import { transcribeCloudVoice } from '../voiceCloudTranscription';

const mockSpeechToText = jest.fn();
const mockGetVoiceCloudConfig = jest.fn();
const mockTranscribeXaiVoice = jest.fn();
const mockResolveAudioMimeType = jest.fn();

jest.mock('../../../../aiAudio', () => ({
  AIAudioAgent: {
    getInstance: () => ({
      speechToText: mockSpeechToText,
      getVoiceCloudConfig: mockGetVoiceCloudConfig,
    }),
  },
}));

jest.mock('../xaiSttRunner', () => ({
  transcribeXaiVoice: (...args: unknown[]) => mockTranscribeXaiVoice(...args),
  resolveAudioMimeType: (...args: unknown[]) =>
    mockResolveAudioMimeType(...args),
}));

/** 临时音频文件 */
let audioFile: string;

beforeAll(() => {
  audioFile = path.join(os.tmpdir(), `xai-cloud-stt-${process.pid}.wav`);
  fs.writeFileSync(audioFile, 'fake-audio');
});

afterAll(() => {
  fs.rmSync(audioFile, { force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveAudioMimeType.mockReturnValue('audio/wav');
});

describe('transcribeCloudVoice', () => {
  it('非 xAI 提供方保持 OpenAI 兼容链路', async () => {
    mockGetVoiceCloudConfig.mockReturnValue({
      provider: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'k',
    });
    mockSpeechToText.mockResolvedValue('cloud text');
    const result = await transcribeCloudVoice({
      audioPath: audioFile,
      language: 'zh',
      options: { prompt: 'names' },
    });
    expect(result).toEqual({ text: 'cloud text' });
    expect(mockSpeechToText).toHaveBeenCalledWith(audioFile, {
      prompt: 'names',
      language: 'zh',
    });
    expect(mockTranscribeXaiVoice).not.toHaveBeenCalled();
  });

  it('xAI 缺凭据时明确禁用且不发请求', async () => {
    mockGetVoiceCloudConfig.mockReturnValue({
      provider: 'xai',
      baseUrl: 'https://api.x.ai',
      apiKey: '',
    });
    await expect(
      transcribeCloudVoice({ audioPath: audioFile, options: {} }),
    ).rejects.toMatchObject({ code: 'missing-credentials' });
    expect(mockSpeechToText).not.toHaveBeenCalled();
    expect(mockTranscribeXaiVoice).not.toHaveBeenCalled();
  });

  it('xAI 可用时调用 runner 并回传秒数用量', async () => {
    mockGetVoiceCloudConfig.mockReturnValue({
      provider: 'xai',
      baseUrl: 'https://api.x.ai',
      apiKey: 'token',
    });
    mockTranscribeXaiVoice.mockResolvedValue({
      text: 'xai text',
      usage: { input: 0, output: 0, totalTokens: 0, seconds: 1.62 },
    });
    const result = await transcribeCloudVoice({
      audioPath: audioFile,
      language: 'en',
      options: { prompt: 'names' },
    });
    expect(result).toEqual({
      text: 'xai text',
      usage: { input: 0, output: 0, totalTokens: 0, seconds: 1.62 },
    });
    expect(mockTranscribeXaiVoice).toHaveBeenCalledWith(
      expect.objectContaining({
        language: 'en',
        prompt: 'names',
        mimeType: 'audio/wav',
      }),
      expect.objectContaining({
        baseUrl: 'https://api.x.ai/v1',
        apiKey: 'token',
      }),
    );
  });

  it('能力错误可直接判定', () => {
    expect(
      new VoiceCapabilityError('unsupported-api', '不支持'),
    ).toMatchObject({ code: 'unsupported-api' });
  });
});
