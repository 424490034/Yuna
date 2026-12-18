/**
 * 语音文件转写服务测试：入参校验、可读提示、本地优先与云端回退
 *
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  describeVoiceTranscriptionError,
  transcribeVoiceFile,
  VoiceTranscriptionError,
} from '../voiceFileTranscription';

const mockSpeechToText = jest.fn();
const mockIsLocalSttAvailable = jest.fn();
const mockTranscribeWithLocalStt = jest.fn();
const mockResolveVoiceSttSettings = jest.fn();

jest.mock('../../../../aiAudio', () => ({
  AIAudioAgent: {
    getInstance: () => ({ speechToText: mockSpeechToText }),
  },
}));

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../../../config/folderAssets', () => ({
  CACHE_PATH: os.tmpdir(),
}));

jest.mock('../voiceSettingsCore', () => ({
  resolveVoiceSttSettings: (...args: unknown[]) => mockResolveVoiceSttSettings(...args),
  resolveVoiceSttLanguageCode: (language: string) =>
    language === 'auto' ? undefined : language,
  isDshSttEngine: (settings: { sttEngine: string }) => settings.sttEngine === 'dsh',
}));

// info dsh 语音服务含 electron/sherpa 原生依赖，测试内按替身注入（默认引擎不可用）
const mockTranscribeWithDshStt = jest.fn();
jest.mock('../../plugins/cordis/services/dshSpeechService', () => ({
  transcribeWithDshStt: (...args: unknown[]) => mockTranscribeWithDshStt(...args),
}));

jest.mock('../localSttRuntime', () => {  class LocalSttError extends Error {
    readonly code: string;

    constructor(code: string, message: string) {
      super(message);
      this.name = 'LocalSttError';
      this.code = code;
    }
  }
  return {
    isLocalSttAvailable: (...args: unknown[]) => mockIsLocalSttAvailable(...args),
    transcribeWithLocalStt: (...args: unknown[]) => mockTranscribeWithLocalStt(...args),
    LocalSttError,
  };
});

/** 读取被 mock 的 LocalSttError 构造器 */
function getLocalSttErrorCtor(): new (code: string, message: string) => Error & { code: string } {
  return (jest.requireMock('../localSttRuntime') as {
    LocalSttError: new (code: string, message: string) => Error & { code: string };
  }).LocalSttError;
}

describe('transcribeVoiceFile', () => {
  /** 真实临时音频文件 */
  let audioFile: string;

  beforeAll(() => {
    audioFile = path.join(os.tmpdir(), `voice-service-${process.pid}.wav`);
    fs.writeFileSync(audioFile, 'fake-audio');
  });

  afterAll(() => {
    fs.rmSync(audioFile, { force: true });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    mockResolveVoiceSttSettings.mockReturnValue({
      sttEngine: 'local',
      sttLocalModel: 'base',
      sttLanguage: 'auto',
    });
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('本地文本');
    mockSpeechToText.mockResolvedValue('云端文本');
  });

  it('缺少路径与 base64 时返回可照做提示', async () => {
    await expect(transcribeVoiceFile({})).rejects.toBeInstanceOf(VoiceTranscriptionError);
    await expect(transcribeVoiceFile({})).rejects.toThrow('缺少音频文件或音频数据');
  });

  it('文件不存在时提示确认路径', async () => {
    const missing = path.join(os.tmpdir(), 'not-exists-voice.wav');
    await expect(transcribeVoiceFile({ audioPath: missing })).rejects.toThrow(
      '音频文件不存在或不可读',
    );
  });

  it('格式不支持时提示可用格式', async () => {
    const unsupported = path.join(os.tmpdir(), 'voice.bin');
    fs.writeFileSync(unsupported, 'x');
    try {
      await expect(transcribeVoiceFile({ audioPath: unsupported })).rejects.toThrow(
        '不支持的音频格式',
      );
    } finally {
      fs.rmSync(unsupported, { force: true });
    }
  });

  it('本地模型就绪时优先本地并返回 engine=local', async () => {
    await expect(
      transcribeVoiceFile({ audioPath: audioFile, language: 'zh' }),
    ).resolves.toEqual({ text: '本地文本', engine: 'local' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledWith(audioFile, {
      tier: 'base',
      language: 'zh',
    });
    expect(mockSpeechToText).not.toHaveBeenCalled();
  });

  it('本地失败时回退云端并返回 engine=cloud', async () => {
    const LocalSttError = getLocalSttErrorCtor();
    mockTranscribeWithLocalStt.mockRejectedValue(new LocalSttError('LOCAL_STT_FAILED', 'boom'));
    await expect(transcribeVoiceFile({ audioPath: audioFile })).resolves.toEqual({
      text: '云端文本',
      engine: 'cloud',
    });
    expect(mockSpeechToText).toHaveBeenCalledWith(audioFile, {});
  });

  it('base64 音频写入临时文件并在完成后清理', async () => {
    const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
    await expect(
      transcribeVoiceFile({ audioBase64: 'YWJj', audioFileName: 'voice.webm' }),
    ).resolves.toEqual({ text: '本地文本', engine: 'local' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledWith(
      expect.stringContaining('ai-stt-'),
      { tier: 'base', language: undefined },
    );
    expect(unlinkSpy).toHaveBeenCalled();
  });

  it('错误整理为含下一步动作的提示', () => {
    expect(describeVoiceTranscriptionError(new Error('network down'))).toContain(
      '请确认音频文件可读',
    );
    expect(
      describeVoiceTranscriptionError(new VoiceTranscriptionError('missing-audio', '缺少音频')),
    ).toBe('缺少音频');
  });
});
