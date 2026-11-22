import { systemTtsHost, setSystemOutputGain } from '../../../../aiRuntime/ide/voice/systemTtsHost';
import {
  clearTtsCache,
  getTtsCacheUsage,
  resolveTtsCacheDir,
} from '../../../../aiRuntime/ide/voice/ttsEngines/ttsCache';
import ideVoiceSpeak, {
  ideVoiceCacheClear,
  ideVoiceCacheStats,
  ideVoiceDuck,
  ideVoiceStop,
  ideVoiceUnduck,
  splitSpeechChunks,
} from '../voiceRpc';

jest.mock('../../../../aiRuntime/ide/voice/systemTtsHost', () => ({
  systemTtsHost: {
    speak: jest.fn(),
    stop: jest.fn(),
    setGain: jest.fn(),
  },
  setSystemOutputGain: jest.fn(),
}));

jest.mock('../../../../aiRuntime/ide/voice/voiceSettingsCore', () => ({
  resolveTtsDuckGain: () => 0.25,
}));

jest.mock('../../../../aiRuntime/ide/voice/ttsEngines/ttsCache', () => ({
  resolveTtsCacheDir: jest.fn(() => '/tmp/tts-cache'),
  getTtsCacheUsage: jest.fn(),
  clearTtsCache: jest.fn(),
}));

jest.mock('../../../../aiRuntime/ide/voice/ttsCachePolicy', () => ({
  resolveTtsCachePolicy: jest.fn(() => ({ enabled: true, limitBytes: 4096 })),
}));

/** 朗读宿主替身 */
const speakMock = jest.mocked(systemTtsHost.speak);
const stopMock = jest.mocked(systemTtsHost.stop);
const setOutputGainMock = jest.mocked(setSystemOutputGain);

/** 构造路由处理入参（仅保留请求体） */
function buildProps(body: unknown): Parameters<typeof ideVoiceSpeak>[0] {
  return { requestBody: { body } } as unknown as Parameters<typeof ideVoiceSpeak>[0];
}

beforeEach(() => {
  jest.clearAllMocks();
  setOutputGainMock.mockResolvedValue(true);
});

describe('朗读接口 · speak', () => {
  it('文本为空或仅空白时拒绝受理', async () => {
    await expect(ideVoiceSpeak(buildProps({ text: '' }))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    await expect(ideVoiceSpeak(buildProps({ text: '   ' }))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    await expect(ideVoiceSpeak(buildProps({}))).resolves.toEqual({
      ok: false,
      error: 'empty-text',
    });
    expect(speakMock).not.toHaveBeenCalled();
  });

  it('正常文本去空白后入队并立即返回成功', async () => {
    speakMock.mockResolvedValue(undefined);

    const result = await ideVoiceSpeak(buildProps({ text: '  你好，世界  ' }));

    expect(result).toEqual({ ok: true });
    expect(speakMock).toHaveBeenCalledTimes(1);
    expect(speakMock).toHaveBeenCalledWith('你好，世界', 0, {
      entry: 'readAloud',
      sessionId: expect.any(String),
    });
  });

  it('入队异常时返回失败原因', async () => {
    speakMock.mockImplementation(() => {
      throw new Error('朗读通道不可用');
    });

    const result = await ideVoiceSpeak(buildProps({ text: '测试' }));

    expect(result).toEqual({ ok: false, error: '朗读通道不可用' });
  });

  it('awaitCompletion=true 时逐段等待并在失败后停止入队', async () => {
    speakMock.mockRejectedValueOnce(new Error('播放失败')).mockResolvedValueOnce(undefined);

    const result = await ideVoiceSpeak(
      buildProps({ text: '第一段\n第二段', awaitCompletion: true }),
    );

    expect(result).toEqual({ ok: false, error: '播放失败' });
    expect(speakMock).toHaveBeenCalledTimes(1);
  });

  it('awaitCompletion=true 时按分片顺序串行等待', async () => {
    speakMock.mockReset();
    /** 调用顺序 */
    const order: string[] = [];
    speakMock.mockImplementation(async (chunk: string) => {
      order.push(chunk);
    });

    // info 两段均明显超过最短片段长度，应各自独立串行朗读
    const result = await ideVoiceSpeak(
      buildProps({
        text: '这是第一段足够长的完整句子内容，用于验证串行等待行为是否符合预期。\n这是第二段足够长的完整句子内容，用于验证串行等待行为是否符合预期。',
        awaitCompletion: true,
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(order).toEqual([
      '这是第一段足够长的完整句子内容，用于验证串行等待行为是否符合预期。',
      '这是第二段足够长的完整句子内容，用于验证串行等待行为是否符合预期。',
    ]);
  });

  it('入口与等待语义透传给朗读宿主', async () => {
    speakMock.mockResolvedValue(undefined);

    await ideVoiceSpeak(
      buildProps({
        text: '你好',
        entry: 'pet',
        awaitCompletion: true,
      }),
    );

    expect(speakMock).toHaveBeenCalledWith('你好', 0, {
      entry: 'pet',
      awaitCompletion: true,
      sessionId: expect.any(String),
    });
  });

  it('非法入口回落缺省朗读入口', async () => {
    speakMock.mockResolvedValue(undefined);

    await ideVoiceSpeak(buildProps({ text: '你好', entry: 'unknown' }));

    expect(speakMock).toHaveBeenCalledWith('你好', 0, {
      entry: 'readAloud',
      sessionId: expect.any(String),
    });
  });
});

describe('朗读接口 · stop', () => {
  it('调用宿主停止并返回成功', async () => {
    const result = await ideVoiceStop();

    expect(result).toEqual({ ok: true });
    expect(stopMock).toHaveBeenCalledTimes(1);
  });
});

describe('朗读分片 · splitSpeechChunks', () => {
  it('按行切分并丢弃空行，短行合并到最短长度', () => {
    // info 单行不足最短片段长度时合并为一段，不再逐行碎片化
    const chunks = splitSpeechChunks('第一行\n\n第二行\n');
    expect(chunks).toEqual(['第一行 第二行']);
  });

  it('超长行按句末标点切分且每段不超过上限', () => {
    const line = `${'甲'.repeat(300)}。${'乙'.repeat(300)}。`;
    const chunks = splitSpeechChunks(line);
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(400);
    }
    expect(chunks.join('')).toBe(line);
  });

  it('无标点长文本硬切且保持顺序', () => {
    const line = '丙'.repeat(900);
    const chunks = splitSpeechChunks(line);
    expect(chunks.length).toBe(3);
    expect(chunks.join('')).toBe(line);
  });

  it('分片后逐段入队', async () => {
    speakMock.mockResolvedValue(undefined);
    const result = await ideVoiceSpeak(buildProps({ text: '甲'.repeat(900) }));
    expect(result).toEqual({ ok: true });
    expect(speakMock).toHaveBeenCalledTimes(3);
    expect(speakMock.mock.calls.map((call) => call[0].length)).toEqual([400, 400, 100]);
    const sessions = speakMock.mock.calls.map(
      (call) => (call[2] as { sessionId?: string }).sessionId,
    );
    expect(new Set(sessions).size).toBe(1);
  });
});

describe('voice cache rpc', () => {
  it('returns usage and clears cache', async () => {
    jest.mocked(getTtsCacheUsage).mockResolvedValue({ bytes: 2048, files: 3 });
    jest.mocked(clearTtsCache).mockResolvedValue({ clearedBytes: 2048, clearedFiles: 3 });

    const stats = await ideVoiceCacheStats();
    expect(stats).toMatchObject({
      ok: true,
      enabled: true,
      usedBytes: 2048,
      limitBytes: 4096,
      fileCount: 3,
    });

    const cleared = await ideVoiceCacheClear();
    expect(clearTtsCache).toHaveBeenCalledWith('/tmp/tts-cache');
    expect(resolveTtsCacheDir).toHaveBeenCalled();
    expect(cleared.ok).toBe(true);
  });
});

describe('朗读接口 · duck/unduck', () => {
  it('缺省使用设置避让音量并应用到活动播放进程', async () => {
    const result = await ideVoiceDuck(
      buildProps({}) as unknown as Parameters<typeof ideVoiceDuck>[0],
    );
    expect(result).toEqual({ ok: true, applied: true });
    expect(setOutputGainMock).toHaveBeenCalledWith(0.25);
  });

  it('显式增益优先于设置', async () => {
    await ideVoiceDuck(
      buildProps({ gain: 0.4 }) as unknown as Parameters<typeof ideVoiceDuck>[0],
    );
    expect(setOutputGainMock).toHaveBeenCalledWith(0.4);
  });

  it('恢复时还原为满增益', async () => {
    const result = await ideVoiceUnduck();
    expect(result).toEqual({ ok: true, applied: true });
    expect(setOutputGainMock).toHaveBeenCalledWith(1);
  });
});
