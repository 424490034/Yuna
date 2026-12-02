/**
 * xAI 语音合成 runner 测试：speed/pcm 透传、默认值与错误分支
 * @jest-environment node
 */
import { synthesizeXaiVoice } from '../xaiTtsRunner';

/** 采集到的合成请求 */
interface Captured {
  /** 请求地址 */
  url: string;
  /** JSON 请求体 */
  payload: Record<string, unknown>;
  /** Accept 头 */
  accept: string | null;
  /** Authorization */
  authorization: string | null;
}

/** 构造捕获请求的 fetch */
function makeFetch(
  audio: number[],
  status = 200,
): { fetchImpl: typeof fetch; calls: Captured[] } {
  const calls: Captured[] = [];
  const fetchImpl = (async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    calls.push({
      url: String(input),
      payload: JSON.parse(String(init?.body)) as Record<string, unknown>,
      accept: new Headers(init?.headers).get('accept'),
      authorization: new Headers(init?.headers).get('authorization'),
    });
    return new Response(new Uint8Array(audio), { status });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

/** 默认选项 */
function makeOptions(fetchImpl: typeof fetch) {
  return { baseUrl: 'https://api.x.ai/v1', apiKey: 'xai-token', fetchImpl };
}

describe('synthesizeXaiVoice', () => {
  it('默认 mp3 不附带 output_format', async () => {
    const { fetchImpl, calls } = makeFetch([1, 2, 3]);
    const result = await synthesizeXaiVoice(
      { text: 'hello' },
      makeOptions(fetchImpl),
    );
    expect(calls[0].url).toBe('https://api.x.ai/v1/tts');
    expect(calls[0].authorization).toBe('Bearer xai-token');
    expect(calls[0].accept).toBe('audio/mpeg');
    expect(calls[0].payload).toEqual({
      text: 'hello',
      voice_id: 'eve',
      language: 'auto',
    });
    expect(result.format).toBe('mp3');
    expect(result.mimeType).toBe('audio/mpeg');
    expect(Array.from(result.audio)).toEqual([1, 2, 3]);
  });

  it('透传 speed 与 pcm 输出格式', async () => {
    const { fetchImpl, calls } = makeFetch([9]);
    const result = await synthesizeXaiVoice(
      { text: 'hello', format: 'pcm', speed: 1.2, sampleRate: 16_000 },
      makeOptions(fetchImpl),
    );
    expect(calls[0].accept).toBe('audio/pcm');
    expect(calls[0].payload).toEqual({
      text: 'hello',
      voice_id: 'eve',
      language: 'auto',
      speed: 1.2,
      output_format: { codec: 'pcm', sample_rate: 16_000 },
    });
    expect(result.format).toBe('pcm');
    expect(result.mimeType).toBe('audio/pcm');
  });

  it('mp3 自定义码率时附带 bit_rate', async () => {
    const { fetchImpl, calls } = makeFetch([7]);
    await synthesizeXaiVoice(
      { text: 'hello', bitRate: 64_000 },
      makeOptions(fetchImpl),
    );
    expect(calls[0].payload.output_format).toEqual({
      codec: 'mp3',
      sample_rate: 24_000,
      bit_rate: 64_000,
    });
  });

  it('空文本与超长文本在发请求前拒绝', async () => {
    const { fetchImpl, calls } = makeFetch([1]);
    await expect(
      synthesizeXaiVoice({ text: '   ' }, makeOptions(fetchImpl)),
    ).rejects.toMatchObject({ code: 'invalid-request' });
    await expect(
      synthesizeXaiVoice(
        { text: 'x'.repeat(60_001) },
        makeOptions(fetchImpl),
      ),
    ).rejects.toMatchObject({ code: 'invalid-request' });
    expect(calls).toHaveLength(0);
  });

  it('HTTP 失败抛出带状态的错误', async () => {
    const { fetchImpl } = makeFetch([1], 503);
    await expect(
      synthesizeXaiVoice({ text: 'hello' }, makeOptions(fetchImpl)),
    ).rejects.toMatchObject({ code: 'http-error', status: 503 });
  });
});
