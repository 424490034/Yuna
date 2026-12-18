/**
 * 语音文件转写 xAI 分支测试：禁用映射、失败映射与用量透出
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { VoiceCapabilityError } from '../xaiVoiceConfig';
import { XaiVoiceError } from '../xaiVoiceErrors';
import {
  VoiceTranscriptionError,
  transcribeVoiceFile,
} from '../voiceFileTranscription';

const mockTranscribeCloudVoice = jest.fn();
const mockResolveVoiceSttSettings = jest.fn();

jest.mock('../../../../aiAudio', () => ({
  AIAudioAgent: { getInstance: () => ({ speechToText: jest.fn() }) },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../../../config/folderAssets', () => ({
  CACHE_PATH: os.tmpdir(),
}));

jest.mock('../voiceSettingsCore', () => ({
  resolveVoiceSttSettings: (...args: unknown[]) =>
    mockResolveVoiceSttSettings(...args),
  resolveVoiceSttLanguageCode: (language: string) =>
    language === 'auto' ? undefined : language,
  isDshSttEngine: (settings: { sttEngine: string }) => settings.sttEngine === 'dsh',
}));

// info dsh 语音服务含 electron/sherpa 原生依赖，测试内按替身注入（默认不可用）
jest.mock('../../plugins/cordis/services/dshSpeechService', () => ({
  transcribeWithDshStt: jest.fn(async () => {
    throw new Error('dsh-stt-unavailable');
  }),
}));

jest.mock('../localSttRuntime', () => {
  class LocalSttError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
      super(message);
      this.name = 'LocalSttError';
      this.code = code;
    }
  }
  return {
    isLocalSttAvailable: () => false,
    transcribeWithLocalStt: jest.fn(),
    LocalSttError,
  };
});

jest.mock('../voiceTranscriptionScheduler', () => ({
  voiceTranscriptionScheduler: {
    run: (_options: unknown, task: () => Promise<unknown>) => task(),
  },
}));

jest.mock('../voiceCloudTranscription', () => ({
  transcribeCloudVoice: (...args: unknown[]) =>
    mockTranscribeCloudVoice(...args),
}));

/** 临时音频文件 */
let audioFile: string;

beforeAll(() => {
  audioFile = path.join(os.tmpdir(), `xai-file-stt-${process.pid}.wav`);
  fs.writeFileSync(audioFile, 'fake-audio');
});

afterAll(() => {
  fs.rmSync(audioFile, { force: true });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockResolveVoiceSttSettings.mockReturnValue({
    sttEngine: 'cloud',
    sttLocalModel: 'base',
    sttLanguage: 'auto',
  });
});

describe('transcribeVoiceFile xAI 分支', () => {
  it('能力禁用转为可展示转写错误', async () => {
    mockTranscribeCloudVoice.mockRejectedValue(
      new VoiceCapabilityError('missing-credentials', '未配置 xAI 语音转写 凭据'),
    );
    const error = await transcribeVoiceFile({ audioPath: audioFile }).catch(
      (err: unknown) => err,
    );
    expect(error).toBeInstanceOf(VoiceTranscriptionError);
    expect(error).toMatchObject({ code: 'cloud-disabled' });
  });

  it('runner 失败转为云端失败错误', async () => {
    mockTranscribeCloudVoice.mockRejectedValue(
      new XaiVoiceError('http-error', '401 unauthorized', 401),
    );
    await expect(
      transcribeVoiceFile({ audioPath: audioFile }),
    ).rejects.toMatchObject({ code: 'cloud-failed' });
  });

  it('云端用量随结果透出', async () => {
    mockTranscribeCloudVoice.mockResolvedValue({
      text: 'xai text',
      usage: { input: 0, output: 0, totalTokens: 0, seconds: 3.2 },
    });
    await expect(
      transcribeVoiceFile({ audioPath: audioFile }),
    ).resolves.toEqual({
      text: 'xai text',
      engine: 'cloud',
      usage: { input: 0, output: 0, totalTokens: 0, seconds: 3.2 },
    });
  });
});
