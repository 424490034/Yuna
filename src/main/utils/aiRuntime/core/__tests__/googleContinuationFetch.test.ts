/**
 * @jest-environment node
 *
 * googleContinuationFetch 单测：65,536 段续接、无重复段、用量按最后段归一。
 */
import { createGoogleContinuationFetch } from '../googleContinuationFetch';

/** 构造 SSE 响应（每个对象一帧） */
function sseResponse(chunks: Array<Record<string, unknown>>): Response {
  const body = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('');
  return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
}

/** 解析中继后的 SSE 数据帧 */
function parseFrames(text: string): Array<Record<string, unknown>> {
  const frames: Array<Record<string, unknown>> = [];
  for (const block of text.split('\n\n')) {
    const dataLine = block
      .split('\n')
      .find((line) => line.startsWith('data:'));
    if (!dataLine) {
      continue;
    }
    const payload = dataLine.slice('data:'.length).trim();
    if (!payload) {
      continue;
    }
    frames.push(JSON.parse(payload) as Record<string, unknown>);
  }
  return frames;
}

/** 读取帧内文本增量 */
function frameText(frame: Record<string, unknown>): string {
  const candidates = frame.candidates as
    | Array<{ content?: { parts?: Array<{ text?: string }> } }>
    | undefined;
  return (candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join('');
}

/** Gemini 流式端点 */
const STREAM_URL = 'https://gemini.example/v1beta/models/gemini-4:streamGenerateContent?alt=sse';

describe('createGoogleContinuationFetch', () => {
  it('长解码跨 65,536 段续接：无重复段、单终态、用量取最后段', async () => {
    const first = sseResponse([
      { candidates: [{ content: { parts: [{ text: 'A' }] } }] },
      {
        candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-1' }],
        usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 65536, totalTokenCount: 65546 },
      },
    ]);
    const second = sseResponse([
      { candidates: [{ content: { parts: [{ text: 'B' }] } }] },
      {
        candidates: [{ finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 65556, candidatesTokenCount: 12, totalTokenCount: 65568 },
      },
    ]);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
    });

    const response = await wrapped(STREAM_URL, {
      method: 'POST',
      body: JSON.stringify({ contents: [] }),
    });
    const text = await response.text();
    const frames = parseFrames(text);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const secondInit = fetchMock.mock.calls[1][1] as RequestInit;
    expect(JSON.parse(String(secondInit.body))).toEqual({
      contents: [],
      continuationToken: 'tok-1',
    });

    // info 续段控制帧不再出现在下游，文本按段各出现一次
    expect(text).not.toContain('CONTINUATION');
    expect(text).not.toContain('continuationToken');
    expect(frames.map(frameText).join('')).toBe('AB');

    // info 终态只有最后一段的 STOP
    const finishes = frames
      .map((frame) => (frame.candidates as Array<{ finishReason?: string }> | undefined)?.[0]?.finishReason)
      .filter((reason) => reason !== undefined);
    expect(finishes).toEqual(['STOP']);

    // info 用量以最后段为准，不累加两段请求
    const usageTotals = frames
      .map((frame) => (frame.usageMetadata as { totalTokenCount?: number } | undefined)?.totalTokenCount)
      .filter((total) => total !== undefined);
    expect(usageTotals[usageTotals.length - 1]).toBe(65568);
    expect(usageTotals[usageTotals.length - 1]).not.toBe(65546 + 65568);
  });

  it('Cloud Code Assist 信封的续段令牌写入 request 内', async () => {
    const first = sseResponse([
      { candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-cca' }] },
    ]);
    const second = sseResponse([{ candidates: [{ finishReason: 'STOP' }] }]);
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
    });

    const response = await wrapped(STREAM_URL, {
      method: 'POST',
      body: JSON.stringify({ model: 'gemini-4', project: 'p', request: { contents: [] } }),
    });
    await response.text();

    const secondInit = fetchMock.mock.calls[1][1] as RequestInit;
    const secondBody = JSON.parse(String(secondInit.body)) as Record<string, unknown>;
    expect(secondBody.continuationToken).toBeUndefined();
    expect(secondBody.request).toEqual({ contents: [], continuationToken: 'tok-cca' });
  });

  it('无令牌的 CONTINUATION 按长度终态结束且不再续段', async () => {
    const fetchMock = jest.fn().mockResolvedValueOnce(
      sseResponse([{ candidates: [{ finishReason: 'CONTINUATION' }] }]),
    );
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
    });

    const response = await wrapped(STREAM_URL, {
      method: 'POST',
      body: JSON.stringify({ contents: [] }),
    });
    const frames = parseFrames(await response.text());

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(frames[0].candidates).toEqual([{ finishReason: 'MAX_TOKENS' }]);
  });

  it('非流式端点原样透传', async () => {
    const passthrough = new Response('plain', { headers: { 'content-type': 'text/plain' } });
    const fetchMock = jest.fn().mockResolvedValueOnce(passthrough);
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
    });

    const response = await wrapped('https://gemini.example/v1beta/models/gemini-4:generateContent', {
      method: 'POST',
      body: JSON.stringify({ contents: [] }),
    });
    expect(await response.text()).toBe('plain');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('续段请求失败时以错误结束，不吞掉截断', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        sseResponse([{ candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-1' }] }]),
      )
      .mockResolvedValueOnce(new Response('upstream down', { status: 500 }));
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
    });

    const response = await wrapped(STREAM_URL, {
      method: 'POST',
      body: JSON.stringify({ contents: [] }),
    });
    await expect(response.text()).rejects.toThrow(/Gemini 续段请求失败/);
  });

  it('续段次数超过上限时快速失败', async () => {
    const continuation = (): Response =>
      sseResponse([{ candidates: [{ finishReason: 'CONTINUATION', continuationToken: 'tok-next' }] }]);
    const fetchMock = jest.fn().mockImplementation(async () => continuation());
    const wrapped = createGoogleContinuationFetch({
      baseFetch: fetchMock as unknown as typeof fetch,
      maxSegments: 2,
    });

    const response = await wrapped(STREAM_URL, {
      method: 'POST',
      body: JSON.stringify({ contents: [] }),
    });
    await expect(response.text()).rejects.toThrow(/续段次数超过上限/);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
