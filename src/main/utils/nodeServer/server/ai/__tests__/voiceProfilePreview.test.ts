/**
 * 音色档案试听动作测试（tts-voice-profiles Task 5）
 *
 * 覆盖：edge 档案临时合成播放 / gptsovits 档案走 /preview / 缺参数报错 / 失败透出
 * @jest-environment node
 */
import { previewVoiceProfile, type VoiceProfilePreviewRequest } from '../voiceProfilePreview';

const mockEdgeWavFile = jest.fn(async (..._args: unknown[]) => undefined);
const mockPlayWav = jest.fn(async (_path: string) => undefined);
const mockCallServer = jest.fn(async (_route: string, _options?: unknown) => ({ ok: true }));
const mockEnsure = jest.fn(async () => true);

jest.mock('../../../../aiRuntime/ide/voice/ttsFileWriters', () => ({
  synthesizeEdgeWavFile: (...args: unknown[]) => mockEdgeWavFile(...(args as [string, unknown, string])),
}));
jest.mock('../../../../aiRuntime/ide/voice/ttsEngines/playAudio', () => ({
  playWavFile: (path: string) => mockPlayWav(path),
  stopWavPlayback: jest.fn(),
}));
jest.mock('../../../../aiRuntime/inference/gptsovits/gptsovitsServer', () => ({
  ensureGptSovitsServer: () => mockEnsure(),
  callGptSovitsServer: (route: string, options: unknown) => mockCallServer(route, options),
}));

/** 构造请求 */
function makeReq(patch: Partial<VoiceProfilePreviewRequest> = {}): VoiceProfilePreviewRequest {
  return { text: '试听文本', engine: 'edge', edgeVoice: 'zh-CN-YunxiNeural', ...patch };
}

describe('previewVoiceProfile 档案试听', () => {
  beforeEach(() => {
    mockEdgeWavFile.mockClear();
    mockPlayWav.mockClear();
    mockCallServer.mockClear();
    mockEnsure.mockClear();
  });

  it('edge 档案：落临时 wav 并播放（用档案音色与语速）', async () => {
    const result = await previewVoiceProfile(makeReq({ rate: 2, volume: 80 }));
    expect(result.ok).toBe(true);
    expect(mockEdgeWavFile).toHaveBeenCalledWith(
      '试听文本',
      expect.objectContaining({ edgeVoice: 'zh-CN-YunxiNeural', rate: 2, volume: 80 }),
      expect.stringMatching(/\.wav$/),
    );
    expect(mockPlayWav).toHaveBeenCalledWith(expect.stringMatching(/\.wav$/));
  });

  it('gptsovits 档案：确保服务在线后走 /preview', async () => {
    const result = await previewVoiceProfile(
      makeReq({ engine: 'gptsovits', gptsovitsVoiceId: 'voice-a', textLang: 'zh' }),
    );
    expect(result.ok).toBe(true);
    expect(mockEnsure).toHaveBeenCalledTimes(1);
    expect(mockCallServer).toHaveBeenCalledWith(
      '/preview',
      expect.objectContaining({
        body: expect.objectContaining({ voice: 'voice-a', text: '试听文本' }),
      }),
    );
  });

  it('缺音色参数：返回失败结果（不抛错）', async () => {
    const result = await previewVoiceProfile(makeReq({ edgeVoice: '' }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('音色');
    }
  });

  it('gptsovits 服务未就绪：透出失败原因', async () => {
    mockEnsure.mockResolvedValueOnce(false);
    const result = await previewVoiceProfile(
      makeReq({ engine: 'gptsovits', gptsovitsVoiceId: 'voice-a' }),
    );
    expect(result.ok).toBe(false);
  });
});
