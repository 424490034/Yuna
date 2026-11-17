/**
 * streamingHtmlFetch 单测：流式成功、截断、超时、读取失败与整页回退
 * @jest-environment node
 */
import { readHtmlStreaming } from '../streamingHtmlFetch';
import type {
  StreamingHtmlExtractor,
  StreamingHtmlExtractResult,
} from '../streamingHtmlTypes';

// 文本编码器
const encoder = new TextEncoder();

// 用分块文本构造响应
function responseFromChunks(chunks: string[], contentType = 'text/html; charset=utf-8'): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': contentType } });
}

// 构造提取结果
function resultOf(patch: Partial<StreamingHtmlExtractResult>): StreamingHtmlExtractResult {
  return { text: '', truncated: false, timedOut: false, failed: false, chars: 0, ...patch };
}

// 构造固定结果的桩提取器
function stubExtractor(result: StreamingHtmlExtractResult): StreamingHtmlExtractor {
  return { feed: () => undefined, finish: () => result, stopped: false };
}

describe('readHtmlStreaming', () => {
  it('流式读取时增量提取正文与标题', async () => {
    const response = responseFromChunks(['<title>T</title><p>Hel', 'lo</p>']);
    const result = await readHtmlStreaming({
      response,
      contentType: 'text/html; charset=utf-8',
    });
    expect(result.mode).toBe('stream');
    expect(result.text).toBe('Hello');
    expect(result.title).toBe('T');
    expect(result.rawHtml).toContain('Hel');
    expect(result.timedOut).toBe(false);
  });

  it('提取器失败时返回整页回退标记', async () => {
    const response = responseFromChunks(['<p>raw</p>']);
    const result = await readHtmlStreaming({
      response,
      contentType: 'text/html',
      deps: {
        createExtractor: () => stubExtractor(resultOf({ failed: true, reason: 'boom' })),
      },
    });
    expect(result.mode).toBe('fallback');
    expect(result.reason).toBe('boom');
    expect(result.text).toBe('');
    expect(result.rawHtml).toContain('raw');
  });

  it('正文为空时返回整页回退标记', async () => {
    const response = responseFromChunks(['<p>raw</p>']);
    const result = await readHtmlStreaming({
      response,
      contentType: 'text/html',
      deps: { createExtractor: () => stubExtractor(resultOf({})) },
    });
    expect(result.mode).toBe('fallback');
    expect(result.reason).toBe('empty');
  });

  it('超出字符上限时提前停止并标记截断', async () => {
    const response = responseFromChunks(['<p>abcdef</p>', '<p>tail</p>']);
    const result = await readHtmlStreaming({
      response,
      contentType: 'text/html',
      limits: { maxChars: 3 },
    });
    expect(result.mode).toBe('stream');
    expect(result.truncated).toBe(true);
    expect(result.text.length).toBeLessThanOrEqual(3);
  });

  it('读取超过时间上限时返回已提取正文', async () => {
    let calls = 0;
    const now = () => {
      calls += 1;
      return calls <= 2 ? 0 : 10_000;
    };
    const response = responseFromChunks(['<p>first</p>', '<p>second</p>']);
    const result = await readHtmlStreaming({
      response,
      contentType: 'text/html',
      limits: { maxDurationMs: 100 },
      deps: { now },
    });
    expect(result.timedOut).toBe(true);
    expect(result.mode).toBe('stream');
    expect(result.text).toContain('first');
    expect(result.text).not.toContain('second');
  });

  it('读取流报错时回退并保留已读原始内容', async () => {
    let sent = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (!sent) {
          sent = true;
          controller.enqueue(encoder.encode('<p>partial</p>'));
          return;
        }
        controller.error(new Error('boom'));
      },
    });
    const response = new Response(stream, { headers: { 'content-type': 'text/html' } });
    const result = await readHtmlStreaming({ response, contentType: 'text/html' });
    expect(result.mode).toBe('fallback');
    expect(result.reason).toBe('boom');
    expect(result.rawHtml).toContain('partial');
  });

  it('不足嗅探窗口时按 meta 字符集解码', async () => {
    // GBK 编码的「中文」
    const gbk = Uint8Array.from([0xd6, 0xd0, 0xce, 0xc4]);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode('<html><head><meta charset="gbk"></head><body><p>'));
        controller.enqueue(gbk);
        controller.enqueue(encoder.encode('</p></body></html>'));
        controller.close();
      },
    });
    const response = new Response(stream, { headers: { 'content-type': 'text/html' } });
    const result = await readHtmlStreaming({ response, contentType: 'text/html' });
    expect(result.mode).toBe('stream');
    expect(result.text).toContain('中文');
  });

  it('响应无流式正文时走一次性读取并回退', async () => {
    const response = new Response(null, { headers: { 'content-type': 'text/html' } });
    const result = await readHtmlStreaming({ response, contentType: 'text/html' });
    expect(result.mode).toBe('fallback');
    expect(result.rawHtml).toBe('');
  });
});
