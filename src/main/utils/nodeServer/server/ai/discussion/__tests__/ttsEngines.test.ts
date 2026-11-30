/**
 * synthesizeSentence 引擎适配测试（task 5 + 最终审查修复 C2）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 5 个关键面：
 * - online 模式请求形态（URL/method/body/Authorization）
 * - 200 → 返回 bytes + audio/mp3
 * - 非 200 → 抛错含 status
 * - baseUrl 空 → 抛错
 * - system/local → 沿用「语音合成」页 profile 走落 wav 链产出 Buffer（mock 落文件引擎）
 */

import { stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
const { join } = path;
import type { DiscussionTtsSettings } from '../../../../../../../shared/ide/discussionVoiceSettings';
import type { TtsVoiceParams } from '../../../../../../../shared/ide/voiceTtsSettings';
import type { DiscussionSpeaker } from '../../../../../../../shared/ide/discussionSettings';
import { synthesizeSentence } from '../ttsEngines';
import { MODERATOR_VOICE_MAP } from '../moderatorVoices';

// info mock 通用语音设置解析：固定 profile 供 system/local 分支注入断言
const mockProfile: TtsVoiceParams = {
  engine: 'system',
  edgeVoice: 'zh-CN-XiaoxiaoNeural',
  localTtsModel: 'mms-en',
  localTtsVoice: '',
  systemVoice: 'Microsoft Huihui',
  rate: null,
  volume: 100,
};
const resolveProfileMock = jest.fn(() => mockProfile);
jest.mock('../../../../../aiRuntime/ide/voice/voiceSettingsCore', () => ({
  resolveTtsProfileForEntry: () => resolveProfileMock(),
}));

// info mock 落文件写入器：真实写出 3 字节 wav 假体并记录调用，读回链路走真实 fs
const synthSystemMock = jest.fn();
const synthLocalMock = jest.fn();
jest.mock('../../../../../aiRuntime/ide/voice/ttsFileWriters', () => ({
  synthesizeSystemWavFile: (...args: unknown[]) => synthSystemMock(...args),
  synthesizeLocalWavFile: (...args: unknown[]) => synthLocalMock(...args),
}));

/** 落文件替身实现：向目标路径写出 3 字节假 wav */
function stubWriterWrite(): void {
  const write = async (value: string, profile: TtsVoiceParams, outPath: string): Promise<void> => {
    const { writeFile } = await import('node:fs/promises');
    await writeFile(outPath, Buffer.from([1, 2, 3]));
    void value;
    void profile;
  };
  synthSystemMock.mockImplementation(write);
  synthLocalMock.mockImplementation(write);
}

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
    resolveProfileMock.mockClear();
    synthSystemMock.mockClear();
    synthLocalMock.mockClear();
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

  it('system 模式沿用语音合成页 profile 落 wav 并读回 Buffer（audio/wav）', async () => {
    stubWriterWrite();

    const result = await synthesizeSentence('句子', makeTts({ mode: 'system' }));

    expect(resolveProfileMock).toHaveBeenCalledTimes(1);
    expect(synthSystemMock).toHaveBeenCalledWith('句子', mockProfile, expect.stringMatching(/\.wav$/));
    expect(synthLocalMock).not.toHaveBeenCalled();
    expect(Buffer.isBuffer(result.audio)).toBe(true);
    expect(result.audio).toEqual(Buffer.from([1, 2, 3]));
    expect(result.mime).toBe('audio/wav');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('local 模式走本地模型落 wav 链产出 Buffer（audio/wav）', async () => {
    stubWriterWrite();

    const result = await synthesizeSentence('句子', makeTts({ mode: 'local' }));

    expect(synthLocalMock).toHaveBeenCalledWith('句子', mockProfile, expect.stringMatching(/\.wav$/));
    expect(synthSystemMock).not.toHaveBeenCalled();
    expect(result.audio).toEqual(Buffer.from([1, 2, 3]));
    expect(result.mime).toBe('audio/wav');
  });

  it('system/local 合成完成后清理临时目录；引擎失败抛错同样清理', async () => {
    stubWriterWrite();
    await synthesizeSentence('句子', makeTts({ mode: 'system' }));
    const usedDir = path.dirname(
      (synthSystemMock.mock.calls[0]?.[2] as string) ?? join(tmpdir(), 'missing.wav'),
    );
    // info 成功路径：合成所用的 discussion-tts- 临时目录已被清理（wav 已读回后目录不存在）
    expect(usedDir).toContain('discussion-tts-');
    await expect(stat(usedDir)).rejects.toThrow();

    synthSystemMock.mockRejectedValueOnce(new Error('TTS 落文件进程退出码 2'));
    await expect(synthesizeSentence('句子', makeTts({ mode: 'system' }))).rejects.toThrow('退出码');
    const failedDir = path.dirname(
      (synthSystemMock.mock.calls[1]?.[2] as string) ?? join(tmpdir(), 'missing.wav'),
    );
    // info 失败路径：finally 清理同样生效
    expect(failedDir).toContain('discussion-tts-');
    await expect(stat(failedDir)).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('主持人模式：带 speaker 时在线请求 voice 解析为角色音色', async () => {
    fetchMock.mockResolvedValue(makeAudioResponse([1, 2, 3]));

    const speaker: DiscussionSpeaker = { id: 'e1', name: '前端专家', roleType: 'frontend' };
    await synthesizeSentence('你好', makeTts({}), speaker);

    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string) as { voice: string };
    expect(body.voice).toBe(MODERATOR_VOICE_MAP.frontend);
  });

  it('主持人模式：speaker 音色映射缺失时回退配置默认音色', async () => {
    fetchMock.mockResolvedValue(makeAudioResponse([1, 2, 3]));

    const speaker: DiscussionSpeaker = { id: 'e1', name: '写手', roleType: 'custom' };
    await synthesizeSentence('你好', makeTts({}), speaker);

    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string) as { voice: string };
    expect(body.voice).toBe('alloy');
  });

  it('单助手路径：不传 speaker 时 voice 使用配置原值', async () => {
    fetchMock.mockResolvedValue(makeAudioResponse([1, 2, 3]));

    await synthesizeSentence('你好', makeTts({ voice: 'user-default' }));

    const body = JSON.parse((fetchMock.mock.calls[0]?.[1] as RequestInit).body as string) as { voice: string };
    expect(body.voice).toBe('user-default');
  });
});
