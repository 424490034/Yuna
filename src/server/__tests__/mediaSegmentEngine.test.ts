/**
 * @jest-environment node
 */
import { createHttpSegmentEngine } from '../core/media/segmentEngine';
import type { MediaSegmentRequest } from '../core/media';

/**
 * 构造分片请求
 * @param url 分片地址
 * @returns 分片请求
 */
const createRequest = (url: string): MediaSegmentRequest => ({
  url,
  headers: { accept: '*/*' },
  signal: new AbortController().signal,
  maxBytes: 1024,
  timeoutMs: 1000,
});

describe('headless media segment engine', () => {
  it('对初始地址和重定向地址执行安全校验', async () => {
    const guardUrl = jest.fn(async (url: string) => {
      if (url.includes('127.0.0.1')) {
        throw new Error('private host blocked');
      }
    });
    const fetchImpl = jest.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('master.m3u8')) {
        return new Response(null, {
          status: 302,
          headers: { location: 'http://127.0.0.1/secret.ts' },
        });
      }
      return new Response('ok', { status: 200 });
    });
    const engine = createHttpSegmentEngine({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      guardUrl,
    });

    await expect(
      engine.download(createRequest('https://cdn.example.com/master.m3u8')),
    ).rejects.toThrow('private host blocked');
    expect(guardUrl).toHaveBeenCalledWith('https://cdn.example.com/master.m3u8');
    expect(guardUrl).toHaveBeenCalledWith('http://127.0.0.1/secret.ts');
  });

  it('正常分片返回响应字节', async () => {
    const fetchImpl = jest.fn(async () => new Response('ok', { status: 200 }));
    const engine = createHttpSegmentEngine({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      guardUrl: async () => undefined,
    });

    const buffer = await engine.download(
      createRequest('https://cdn.example.com/segment.ts'),
    );
    expect(buffer.toString('utf8')).toBe('ok');
  });

  it('重定向次数超限时失败关闭', async () => {
    const fetchImpl = jest.fn(async () =>
      new Response(null, {
        status: 302,
        headers: { location: 'https://cdn.example.com/loop.ts' },
      }),
    );
    const engine = createHttpSegmentEngine({
      fetchImpl: fetchImpl as unknown as typeof fetch,
      guardUrl: async () => undefined,
      maxRedirects: 1,
    });

    await expect(
      engine.download(createRequest('https://cdn.example.com/loop.ts')),
    ).rejects.toThrow('重定向次数');
  });
});
