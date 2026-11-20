/**
 * transcribeSegment STT 引擎适配测试（task 7）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 6 个用例面：
 * - local 模式写临时文件转写并清理
 * - openai 协议：multipart 请求形态 + Bearer 头 + text 提取
 * - funasr 协议：octet-stream 原始 PCM（去 WAV 头）+ X-Max-Audio-Sec 头
 * - online 失败回退本地成功 → engine online-fallback-local
 * - online 失败本地不可用 → 抛原始在线错误
 * - ttsEngines Content-Type 头存在（task 5 遗留修复验证）
 */

import fs from 'node:fs';
import path from 'node:path';
import type { DiscussionSttSettings } from '../../../../../../../shared/ide/discussionVoiceSettings';
import { transcribeSegment } from '../sttEngines';
import { synthesizeSentence } from '../ttsEngines';

const mockIsLocalSttAvailable = jest.fn();
const mockTranscribeWithLocalStt = jest.fn();

jest.mock('../../../../../aiRuntime/ide/voice/localSttRuntime', () => ({
  isLocalSttAvailable: (...args: unknown[]) => mockIsLocalSttAvailable(...args),
  transcribeWithLocalStt: (...args: unknown[]) => mockTranscribeWithLocalStt(...args),
  LocalSttError: class LocalSttError extends Error {
    /** 错误码 */
    readonly code: string;
    constructor(code: string, message: string) {
      super(message);
      this.code = code;
    }
  },
}));

/** 构造 STT 生效配置（未指明字段取本地缺省值） */
function makeStt(overrides: Partial<DiscussionSttSettings>): DiscussionSttSettings {
  return {
    mode: 'local',
    protocol: 'openai',
    baseUrl: '',
    apiKey: '',
    model: '',
    language: 'zh',
    ...overrides,
  };
}

/** 构造一段 WAV 容器字节（44 字节头 + PCM 数据） */
function makeWavBytes(): Buffer {
  return Buffer.from(
    'RIFFxxxxWAVEfmt ' + 'x'.repeat(24) + 'data' + '\u0001\u0002\u0003\u0004',
    'binary',
  );
}

/** 构造 JSON 响应（openai/funasr 共用形状） */
function makeJsonResponse(text: string): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ text }),
  } as unknown as Response;
}

/** 递归收集目录下全部文件路径 */
function listFilesRecursively(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...listFilesRecursively(full));
    } else {
      out.push(full);
    }
  }
  return out;
}

describe('transcribeSegment', () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.restoreAllMocks();
    mockIsLocalSttAvailable.mockClear();
    mockTranscribeWithLocalStt.mockClear();
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('本地识别文本');
    if (typeof globalThis.fetch !== 'function') {
      globalThis.fetch = jest.fn() as unknown as typeof fetch;
    }
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('local 模式：写临时文件转写并清理', async () => {
    // info 监听真实 CACHE_PATH（PROGRAM_DATA/cacheFolder）；记录目录基线，转写后不得残留新文件
    const cacheDir = path.join(
      process.env.ProgramData ?? process.env.SystemDrive ?? path.parse(process.cwd()).root,
      'YuanPlatform-Dev',
      'cacheFolder',
    );
    fs.mkdirSync(cacheDir, { recursive: true });
    const before = new Set(listFilesRecursively(cacheDir));

    const result = await transcribeSegment({
      audioBase64: Buffer.from('wav-bytes').toString('base64'),
      stt: makeStt({}),
      audioBuffer: makeWavBytes(),
    });

    expect(result).toEqual({ text: '本地识别文本', engine: 'local' });
    // info 转写入参：wav 临时文件路径 + 语言
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledTimes(1);
    const [audioPath, opts] = mockTranscribeWithLocalStt.mock.calls[0] as [string, { language?: string }];
    expect(audioPath.startsWith(cacheDir)).toBe(true);
    expect(path.basename(audioPath)).toMatch(/^disc-stt-.+\.wav$/);
    expect(opts.language).toBe('zh');
    // info finally 清理：目录不残留新文件
    expect(listFilesRecursively(cacheDir).filter((f) => !before.has(f))).toEqual([]);
  });

  it('openai 协议：multipart 请求形态 + Bearer 头 + text 提取', async () => {
    fetchMock.mockResolvedValue(makeJsonResponse('云端识别文本'));

    const result = await transcribeSegment({
      audioBase64: Buffer.from('wav-bytes').toString('base64'),
      stt: makeStt({ mode: 'online', protocol: 'openai', baseUrl: 'https://stt.example.com/v1', apiKey: 'sk-stt', model: 'whisper-1', language: 'zh' }),
      audioBuffer: makeWavBytes(),
    });

    expect(result).toEqual({ text: '云端识别文本', engine: 'online' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://stt.example.com/v1/audio/transcriptions');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-stt');
    // info multipart 形态：FormData body，含 file(Blob audio.wav)/model/language
    const form = init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    const file = form.get('file');
    expect(file).toBeInstanceOf(Blob);
    const fileBlob = file as Blob;
    expect(fileBlob.type).toBe('audio.wav');
    expect(Buffer.from(await fileBlob.arrayBuffer()).toString()).toBe(makeWavBytes().toString());
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('zh');
  });

  it('funasr 协议：octet-stream 原始 PCM（去 WAV 头）+ X-Max-Audio-Sec 头', async () => {
    fetchMock.mockResolvedValue(makeJsonResponse('funasr 文本'));

    const wav = makeWavBytes();
    const result = await transcribeSegment({
      audioBase64: wav.toString('base64'),
      stt: makeStt({ mode: 'online', protocol: 'funasr', baseUrl: 'https://asr.example.com', apiKey: '', model: '', language: 'zh' }),
      audioBuffer: wav,
    });

    expect(result).toEqual({ text: 'funasr 文本', engine: 'online' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://asr.example.com/api/stt');
    expect(init.headers).toEqual({
      'Content-Type': 'application/octet-stream',
      'X-Max-Audio-Sec': '30',
    });
    // info body 为去掉 44 字节 WAV 头的原始 PCM
    expect(Buffer.from(init.body as ArrayBuffer).toString()).toBe(wav.subarray(44).toString());
  });

  it('online 失败回退本地成功 → engine online-fallback-local', async () => {
    fetchMock.mockRejectedValue(new Error('net-down'));
    mockIsLocalSttAvailable.mockReturnValue(true);
    mockTranscribeWithLocalStt.mockResolvedValue('兜底文本');

    const result = await transcribeSegment({
      audioBase64: Buffer.from('x').toString('base64'),
      stt: makeStt({ mode: 'online', protocol: 'openai', baseUrl: 'https://stt.example.com', apiKey: 'k', model: 'm', language: 'zh' }),
      audioBuffer: makeWavBytes(),
    });

    expect(result).toEqual({ text: '兜底文本', engine: 'online-fallback-local' });
    expect(mockTranscribeWithLocalStt).toHaveBeenCalledTimes(1);
  });

  it('online 失败本地不可用 → 抛原始在线错误', async () => {
    fetchMock.mockRejectedValue(new Error('net-down'));
    mockIsLocalSttAvailable.mockReturnValue(false);

    await expect(
      transcribeSegment({
        audioBase64: Buffer.from('x').toString('base64'),
        stt: makeStt({ mode: 'online', protocol: 'openai', baseUrl: 'https://stt.example.com', apiKey: 'k', model: 'm', language: 'zh' }),
        audioBuffer: makeWavBytes(),
      }),
    ).rejects.toThrow('net-down');
    expect(mockTranscribeWithLocalStt).not.toHaveBeenCalled();
  });

  it('ttsEngines Content-Type 头存在（task 5 遗留修复验证）', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      arrayBuffer: async () => Uint8Array.from([1, 2]).buffer,
    } as unknown as Response);

    await synthesizeSentence('句子', {
      mode: 'online',
      baseUrl: 'https://tts.example.com/v1',
      apiKey: 'sk-tts',
      model: 'tts-1',
      voice: 'alloy',
      speed: 1,
    });

    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.headers).toEqual({
      Authorization: 'Bearer sk-tts',
      'Content-Type': 'application/json',
    });
  });
});
