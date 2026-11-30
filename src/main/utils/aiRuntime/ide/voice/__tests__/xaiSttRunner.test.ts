/**
 * xAI 语音转写 runner 测试：字段顺序、词级映射、秒数用量与错误分支
 * @jest-environment node
 */
import { XaiVoiceError } from '../xaiVoiceErrors';
import { resolveAudioMimeType, transcribeXaiVoice } from '../xaiSttRunner';

/** 采集到的请求信息 */
interface Captured {
  /** 请求地址 */
  url: string;
  /** 请求方法 */
  method: string | undefined;
  /** Authorization */
  authorization: string | null;
  /** multipart 字段（文件以占位名记录） */
  fields: Array<[string, string]>;
  /** 上传文件 */
  file: File;
}

/** 构造捕获请求的 fetch */
function makeFetch(
  body: unknown,
  status = 200,
): { fetchImpl: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    if (!(init?.body instanceof FormData)) {
      throw new Error('expected FormData body');
    }
    const fields: Array<[string, string]> = [];
    let file: File | undefined;
    for (const key of init.body.keys()) {
      const value = init.body.get(key);
      if (value instanceof File) {
        file = value;
        fields.push([key, `<file ${value.name}>`]);
      } else {
        fields.push([key, String(value)]);
      }
    }
    if (!file) {
      throw new Error('expected audio file');
    }
    calls.push({
      url: String(input),
      method: init.method,
      authorization: new Headers(init.headers).get('authorization'),
      fields,
      file,
    });
    return new Response(JSON.stringify(body), {
      status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

/** 默认选项 */
function makeOptions(fetchImpl: typeof fetch) {
  return {
    baseUrl: 'https://api.x.ai/v1',
    apiKey: 'xai-token',
    fetchImpl,
  };
}

describe('transcribeXaiVoice', () => {
  it('按 model/language/file 顺序提交并映射词级时间戳', async () => {
    const { fetchImpl, calls } = makeFetch({
      text: 'Hello brave world.',
      language: 'en',
      duration: 1.62,
      words: [
        { text: 'Hello', start: 0.1, end: 0.42 },
        { text: 'brave', start: 0.42, end: 0.8, speaker: 0 },
        { text: 'world.', start: 0.8, end: 1.3 },
      ],
    });
    const result = await transcribeXaiVoice(
      {
        audio: new Uint8Array([0x49, 0x44, 0x33]),
        mimeType: 'audio/mpeg',
        fileName: 'clip.mp3',
        language: 'en',
      },
      makeOptions(fetchImpl),
    );

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://api.x.ai/v1/stt');
    expect(calls[0].method).toBe('POST');
    expect(calls[0].authorization).toBe('Bearer xai-token');
    expect(calls[0].fields).toEqual([
      ['model', 'grok-voice-transcribe-2.0'],
      ['language', 'en'],
      ['file', '<file clip.mp3>'],
    ]);
    expect(result).toMatchObject({
      text: 'Hello brave world.',
      language: 'en',
      duration: 1.62,
      seconds: 1.62,
      usage: { seconds: 1.62 },
      words: [
        { word: 'Hello', start: 0.1, end: 0.42 },
        { word: 'brave', start: 0.42, end: 0.8, speaker: 0 },
        { word: 'world.', start: 0.8, end: 1.3 },
      ],
    });
  });

  it('转写用法 seconds 优先于顶层 duration', async () => {
    const { fetchImpl } = makeFetch({
      text: 'hi',
      duration: 9,
      usage: { seconds: 2 },
    });
    const result = await transcribeXaiVoice(
      { audio: new Uint8Array([1]), mimeType: 'audio/wav' },
      makeOptions(fetchImpl),
    );
    expect(result.seconds).toBe(2);
    expect(result.usage.seconds).toBe(2);
  });

  it('xAI 不支持的提示词在发请求前拒绝', async () => {
    const { fetchImpl, calls } = makeFetch({ text: 'unused' });
    await expect(
      transcribeXaiVoice(
        {
          audio: new Uint8Array([1]),
          mimeType: 'audio/wav',
          prompt: 'Names',
        },
        makeOptions(fetchImpl),
      ),
    ).rejects.toMatchObject({ code: 'unsupported-option' });
    expect(calls).toHaveLength(0);
  });

  it('HTTP 失败与畸形词时间戳均抛出可判定错误', async () => {
    const failing = makeFetch({ code: 'forbidden', error: 'no access' }, 403);
    await expect(
      transcribeXaiVoice(
        { audio: new Uint8Array([1]), mimeType: 'audio/wav' },
        makeOptions(failing.fetchImpl),
      ),
    ).rejects.toMatchObject({ code: 'http-error', status: 403 });

    const malformed = makeFetch({
      text: 'x',
      words: [{ text: 'x', start: '0' }],
    });
    await expect(
      transcribeXaiVoice(
        { audio: new Uint8Array([1]), mimeType: 'audio/wav' },
        makeOptions(malformed.fetchImpl),
      ),
    ).rejects.toBeInstanceOf(XaiVoiceError);
  });

  it('按扩展名解析 MIME', () => {
    expect(resolveAudioMimeType('a.webm')).toBe('audio/webm');
    expect(resolveAudioMimeType('a.unknown')).toBe('application/octet-stream');
  });
});
