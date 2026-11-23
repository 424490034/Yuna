/**
 * STT 预览路由测试：本地不可用、成功预览、慢解码节流与临时文件清理
 *
 * @jest-environment node
 */
import fs from 'fs';
import os from 'os';
import sttPreview, { type SttPreviewRequest } from '../sttPreview';

const mockIsLocalSttAvailable = jest.fn();
const mockTranscribeWithLocalStt = jest.fn();
const mockResolveVoiceSttSettings = jest.fn();

jest.mock('../../../../../../config/folderAssets', () => ({
  CACHE_PATH: os.tmpdir(),
}));

jest.mock('../../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn() },
}));

jest.mock('../../../../../aiRuntime/ide/voice/voiceSettingsCore', () => ({
  resolveVoiceSttSettings: (...args: unknown[]) => mockResolveVoiceSttSettings(...args),
  resolveVoiceSttLanguageCode: (language: string) =>
    language === 'auto' ? undefined : language,
}));

jest.mock('../../../../../aiRuntime/ide/voice/localSttRuntime', () => ({
  isLocalSttAvailable: (...args: unknown[]) => mockIsLocalSttAvailable(...args),
  transcribeWithLocalStt: (...args: unknown[]) => mockTranscribeWithLocalStt(...args),
}));

/** 构造请求 */
function call(body: Partial<SttPreviewRequest>) {
  return sttPreview({
    requestBody: { body: body as SttPreviewRequest },
  } as unknown as Parameters<typeof sttPreview>[0]);
}

describe('STT 预览路由', () => {
  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
    mockResolveVoiceSttSettings.mockReturnValue({
      sttEngine: 'local',
      sttLocalModel: 'base',
      sttLanguage: 'auto',
    });
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('预览文本');
  });

  it('缺少会话或音频时返回失败', async () => {
    await expect(call({ sessionId: '', audioBase64: 'x' })).resolves.toMatchObject({
      ok: false,
      status: 'failed',
      error: 'invalid-session-id',
    });
    await expect(call({ sessionId: 's1', audioBase64: '' })).resolves.toMatchObject({
      ok: false,
      status: 'failed',
      error: 'missing-audio',
    });
  });

  it('本地模型不可用时返回 unavailable 且不写临时文件', async () => {
    mockIsLocalSttAvailable.mockReturnValue(false);
    const writeSpy = jest.spyOn(fs.promises, 'writeFile');
    await expect(call({ sessionId: 's2', audioBase64: 'YWJj' })).resolves.toEqual({
      ok: true,
      status: 'unavailable',
      text: '',
    });
    expect(writeSpy).not.toHaveBeenCalled();
  });

  it('本地可用时返回预览文本并清理临时文件', async () => {
    const unlinkSpy = jest.spyOn(fs.promises, 'unlink').mockResolvedValue(undefined);
    await expect(
      call({ sessionId: 's3', audioBase64: 'YWJj', audioFileName: 'voice.webm' }),
    ).resolves.toEqual({ ok: true, status: 'ok', text: '预览文本' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledWith(
      expect.stringContaining('ai-stt-preview-'),
      { tier: 'base', language: undefined, windowMs: 8_000 },
    );
    expect(unlinkSpy).toHaveBeenCalled();
  });

  it('连续慢解码后关闭预览并返回 throttled', async () => {
    let clock = 1_000;
    jest.spyOn(Date, 'now').mockImplementation(() => clock);
    mockTranscribeWithLocalStt.mockImplementation(async () => {
      clock += 900;
      return '慢预览';
    });
    const first = await call({ sessionId: 's4', audioBase64: 'YWJj' });
    const second = await call({ sessionId: 's4', audioBase64: 'YWJj' });
    const third = await call({ sessionId: 's4', audioBase64: 'YWJj' });
    expect(first).toEqual({ ok: true, status: 'ok', text: '慢预览' });
    expect(second).toEqual({ ok: true, status: 'throttled', text: '慢预览' });
    expect(third).toEqual({ ok: true, status: 'throttled', text: '' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledTimes(2);
  });
});
