/**
 * STT 路由测试：本地成功 / 本地失败回退云端 / 未就绪回退 / 云端 401 / engine 字段
 * @jest-environment node
 */
import stt, { type AIAudioSTTRequest } from '../stt';
import type { VoiceSttSettings } from '../../../../../../../shared/ide/voiceSttSettings';

const mockSpeechToText = jest.fn();
const mockIsLocalSttAvailable = jest.fn();
const mockTranscribeWithLocalStt = jest.fn();
const mockResolveVoiceSttSettings = jest.fn();

jest.mock('../../../../../aiAudio', () => ({
  AIAudioAgent: {
    getInstance: () => ({ speechToText: mockSpeechToText }),
  },
}));

jest.mock('../../../../../aiRuntime/ide/voice/voiceSettingsCore', () => ({
  resolveVoiceSttSettings: (...args: unknown[]) => mockResolveVoiceSttSettings(...args),
  resolveVoiceSttLanguageCode: (language: string) =>
    language === 'auto' ? undefined : language,
  isDshSttEngine: (settings: { sttEngine: string }) => settings.sttEngine === 'dsh',
}));

// info dsh 语音服务含 electron/sherpa 原生依赖，测试内按替身注入（默认不可用）
const mockTranscribeWithDshStt = jest.fn();
jest.mock('../../../../../aiRuntime/ide/plugins/cordis/services/dshSpeechService', () => ({
  transcribeWithDshStt: (...args: unknown[]) => mockTranscribeWithDshStt(...args),
}));

jest.mock('../../../../../aiRuntime/ide/voice/localSttRuntime', () => {
  class LocalSttError extends Error {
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

jest.mock('../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

/** 本地错误替身构造器 */
type LocalSttErrorCtor = new (code: string, message: string) => Error & { code: string };

/** 读取被 mock 的 LocalSttError 构造器 */
function getLocalSttErrorCtor(): LocalSttErrorCtor {
  const mocked = jest.requireMock('../../../../../aiRuntime/ide/voice/localSttRuntime') as {
    LocalSttError: LocalSttErrorCtor;
  };
  return mocked.LocalSttError;
}

/** 读取被 mock 的日志器 */
function getLoggerMock(): { aiLogger: { info: jest.Mock; warn: jest.Mock } } {
  return jest.requireMock('../../../../../logger') as {
    aiLogger: { info: jest.Mock; warn: jest.Mock };
  };
}

/** 构造请求 */
function call(body: AIAudioSTTRequest) {
  return stt({
    requestBody: { body },
  } as unknown as Parameters<typeof stt>[0]);
}

/** 设置默认 voice 设置 */
function setSettings(overrides: Partial<VoiceSttSettings> = {}): void {
  mockResolveVoiceSttSettings.mockReturnValue({
    sttEngine: 'local',
    sttLocalModel: 'base',
    sttLanguage: 'auto',
    ...overrides,
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  setSettings();
  mockIsLocalSttAvailable.mockReturnValue(false);
  mockSpeechToText.mockResolvedValue('云端文本');
});

describe('STT 路由本地/云端分流', () => {
  it('本地就绪时走本地并返回 engine=local', async () => {
    setSettings({ sttEngine: 'local', sttLocalModel: 'base', sttLanguage: 'zh' });
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('你好');
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: '你好', engine: 'local' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledWith('/tmp/a.webm', {
      tier: 'base',
      language: 'zh',
    });
    expect(mockSpeechToText).not.toHaveBeenCalled();
  });

  it('请求显式语言优先于设置项', async () => {
    setSettings({ sttEngine: 'local', sttLocalModel: 'base', sttLanguage: 'zh' });
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('hello');
    await call({ audioPath: '/tmp/a.webm', language: 'en' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledWith('/tmp/a.webm', {
      tier: 'base',
      language: 'en',
    });
  });

  it('本地运行时失败记录 warn 并回退云端', async () => {
    mockIsLocalSttAvailable.mockReturnValue(true);
    const LocalSttErrorCtor = getLocalSttErrorCtor();
    mockTranscribeWithLocalStt.mockRejectedValue(
      new LocalSttErrorCtor('LOCAL_STT_FAILED', 'onnx boom'),
    );
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: '云端文本', engine: 'cloud' });
    expect(getLoggerMock().aiLogger.warn).toHaveBeenCalled();
    expect(mockSpeechToText).toHaveBeenCalledWith('/tmp/a.webm', {});
  });

  it('本地 NOT_READY 直接回退云端且不记录 warn', async () => {
    mockIsLocalSttAvailable.mockReturnValue(true);
    const LocalSttErrorCtor = getLocalSttErrorCtor();
    mockTranscribeWithLocalStt.mockRejectedValue(
      new LocalSttErrorCtor('LOCAL_STT_NOT_READY', 'not ready'),
    );
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: '云端文本', engine: 'cloud' });
    expect(getLoggerMock().aiLogger.warn).not.toHaveBeenCalled();
    expect(getLoggerMock().aiLogger.info).toHaveBeenCalledWith(
      expect.stringContaining('本地模型未就绪'),
    );
  });

  it('本地模型不可用时不调用本地转写，直接回退云端', async () => {
    mockIsLocalSttAvailable.mockReturnValue(false);
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: '云端文本', engine: 'cloud' });
    expect(mockTranscribeWithLocalStt).not.toHaveBeenCalled();
  });

  it('云端引擎保持原有 401 文案', async () => {
    setSettings({ sttEngine: 'cloud' });
    mockSpeechToText.mockRejectedValue(
      new Error('未配置 AI API Key，无法使用语音转写，请先在设置中完成 AI 服务配置'),
    );
    await expect(call({ audioPath: '/tmp/a.webm' })).rejects.toThrow(
      '未配置 AI API Key',
    );
    expect(mockIsLocalSttAvailable).not.toHaveBeenCalled();
  });

  it('云端成功返回 engine=cloud，并透传设置语言', async () => {
    setSettings({ sttEngine: 'cloud', sttLocalModel: 'base', sttLanguage: 'zh' });
    mockSpeechToText.mockResolvedValue('cloud text');
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: 'cloud text', engine: 'cloud' });
    expect(mockSpeechToText).toHaveBeenCalledWith('/tmp/a.webm', { language: 'zh' });
  });

  it('本地空文本原样返回空串（由调用方决定提示）', async () => {
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('');
    const result = await call({ audioPath: '/tmp/a.webm' });
    expect(result).toEqual({ text: '', engine: 'local' });
  });
});
