/**
 * @jest-environment node
 */
/**
 * 有界 JSON 读取单测
 *
 * 覆盖正文截断、声明的长度预检、空正文、严格 UTF-8 解码、非法 JSON、
 * 中止取消以及 UTF-8 字节计数边界。
 */
import {
  assertBoundedJsonSize,
  BoundedJsonReadError,
  readBoundedBody,
  readBoundedJson,
  utf8ByteLength,
} from '../boundedJson';

/** 构造按块产出的响应 */
function streamResponse(chunks: string[], headers: Record<string, string> = {}): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, { headers });
}

/** 构造保持打开、不会自行结束的响应 */
function openResponse(chunk: string): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(encoder.encode(chunk));
    },
  });
  return new Response(stream);
}

describe('readBoundedBody', () => {
  it('超过上限时截断并标记 truncated', async () => {
    const response = streamResponse(['12345', '67890']);
    const body = await readBoundedBody(response, 6);
    expect(body?.truncated).toBe(true);
    expect(new TextDecoder().decode(body?.bytes)).toBe('123456');
  });

  it('恰好等于上限时不标记截断', async () => {
    const response = streamResponse(['12345', '67890']);
    const body = await readBoundedBody(response, 10);
    expect(body?.truncated).toBe(false);
    expect(new TextDecoder().decode(body?.bytes)).toBe('1234567890');
  });

  it('无可读正文时返回 null', async () => {
    expect(await readBoundedBody(new Response(null), 16)).toBeNull();
  });

  it('中止时取消读取并拒绝', async () => {
    const controller = new AbortController();
    const pending = readBoundedBody(openResponse('partial'), 64, { signal: controller.signal });
    setTimeout(() => controller.abort(new Error('stop')), 10);
    await expect(pending).rejects.toThrow('stop');
  });
});

describe('readBoundedJson', () => {
  it('解析上限内的 JSON', async () => {
    const response = streamResponse(['{"ok":', 'true,"n":7}']);
    await expect(readBoundedJson(response, 64)).resolves.toEqual({ ok: true, n: 7 });
  });

  it('声明长度超限时直接拒绝', async () => {
    const response = streamResponse(['{}'], { 'content-length': '999999' });
    await expect(readBoundedJson(response, 64)).rejects.toMatchObject({ kind: 'size' });
  });

  it('正文被截断时拒绝', async () => {
    const response = streamResponse(['{"a":', '"0123456789"}']);
    await expect(readBoundedJson(response, 8)).rejects.toMatchObject({ kind: 'size' });
  });

  it.each(['streamed', 'declared'] as const)(
    '%s 超限报告不等待取消结算',
    async (overflow) => {
      // info 取消 Promise 永不结算：读取超限时必须立即报告，而不是挂在取消上
      let releaseCancel: (() => void) | undefined;
      const cancelPending = new Promise<void>((resolve) => {
        releaseCancel = resolve;
      });
      let cancelled = false;
      const encoder = new TextEncoder();
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          if (overflow === 'streamed') {
            controller.enqueue(encoder.encode('0 '));
          }
        },
        cancel() {
          cancelled = true;
          return cancelPending;
        },
      });
      const headers = overflow === 'declared' ? { 'content-length': '2' } : undefined;
      const settled = readBoundedJson(
        new Response(stream, headers ? { headers } : {}),
        1,
      ).then(
        () => 'resolved' as const,
        (error: unknown) => error,
      );
      let nextTurn: (() => void) | undefined;
      const turn = new Promise<'pending'>((resolve) => {
        nextTurn = () => resolve('pending');
      });
      setImmediate(() => nextTurn?.());
      try {
        const race = await Promise.race([settled, turn]);
        expect(race).not.toBe('pending');
        const error = await settled;
        expect(error).toBeInstanceOf(BoundedJsonReadError);
        expect((error as BoundedJsonReadError).kind).toBe('size');
        expect(cancelled).toBe(true);
      } finally {
        releaseCancel?.();
        await settled;
      }
    },
  );

  it('空正文与非法 JSON 分别归类', async () => {
    await expect(readBoundedJson(new Response(''), 64)).rejects.toMatchObject({ kind: 'empty-body' });
    await expect(readBoundedJson(new Response('{bad'), 64)).rejects.toMatchObject({ kind: 'invalid-json' });
    await expect(readBoundedJson(new Response(null), 64)).rejects.toMatchObject({ kind: 'missing-body' });
  });

  it('非 UTF-8 字节归类为非法 JSON', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([0xff, 0xfe]));
        controller.close();
      },
    });
    await expect(readBoundedJson(new Response(stream), 64)).rejects.toMatchObject({ kind: 'invalid-json' });
  });
});

describe('UTF-8 字节边界', () => {
  it('按码点正确计数', () => {
    expect(utf8ByteLength('abc')).toBe(3);
    expect(utf8ByteLength('中文')).toBe(6);
    expect(utf8ByteLength('😀')).toBe(4);
    expect(utf8ByteLength('a中😀')).toBe(8);
  });

  it('文本体超过上限时抛出 size 错误', () => {
    expect(() => assertBoundedJsonSize('{"a":1}', 6)).toThrow(BoundedJsonReadError);
    expect(() => assertBoundedJsonSize('{"a":1}', 6)).toThrow(/size/);
    expect(() => assertBoundedJsonSize('{"a":1}', 7)).not.toThrow();
  });
});
