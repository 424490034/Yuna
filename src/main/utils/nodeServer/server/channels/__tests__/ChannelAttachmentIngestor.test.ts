/**
 * ChannelAttachmentIngestor 测试：图片 / 文件落盘、失败降级、大小与超时、重定向与 MIME 校验。
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import {
  ChannelAttachmentIngestor,
  type ChannelAttachmentInput,
} from '../ChannelAttachmentIngestor';
import { resolveYunaAttachmentAbsPath } from '../../ideAsync/yunaImageAttachmentCore';

/** 构造测试响应 */
function makeResponse(
  body: Buffer | null,
  init: { status?: number; headers?: Record<string, string> } = {},
): Response {
  const status = init.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(init.headers ?? {}),
    body: body
      ? new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(body));
            controller.close();
          },
        })
      : null,
    arrayBuffer: async () => {
      if (!body) return new ArrayBuffer(0);
      return body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) as ArrayBuffer;
    },
  } as unknown as Response;
}

/** 构造图片附件输入 */
function imageInput(overrides: Partial<ChannelAttachmentInput> = {}): ChannelAttachmentInput {
  return {
    url: 'https://cdn.example.com/cat.png',
    kind: 'image',
    name: 'cat.png',
    mimeType: 'image/png',
    ...overrides,
  };
}

describe('ChannelAttachmentIngestor 落盘', () => {
  let dir = '';
  let ingestor: ChannelAttachmentIngestor;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'channel-attach-'));
    ingestor = new ChannelAttachmentIngestor({ resolveDir: () => dir });
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('图片写入 yuna 附件目录并返回 image_ref + sha256', async () => {
    const bytes = Buffer.from('fake-png-bytes');
    const fetchMock = jest.fn(async () =>
      makeResponse(bytes, { headers: { 'content-type': 'image/png' } }),
    );
    ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await ingestor.ingest(imageInput());

    expect(result).toMatchObject({ kind: 'image_ref' });
    if (result.kind !== 'image_ref') throw new Error('expected image_ref');
    expect(result.sha256).toBe(createHash('sha256').update(bytes).digest('hex'));
    const absPath = resolveYunaAttachmentAbsPath(dir, result.relPath);
    expect(absPath).not.toBeNull();
    await expect(fs.readFile(absPath as string)).resolves.toEqual(bytes);
    expect(JSON.stringify(result)).not.toContain('base64');
  });

  it('文件写入落盘并返回 file_ref', async () => {
    const bytes = Buffer.from('%PDF-test');
    const fetchMock = jest.fn(async () =>
      makeResponse(bytes, { headers: { 'content-type': 'application/pdf' } }),
    );
    ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await ingestor.ingest({
      url: 'https://cdn.example.com/report.pdf',
      kind: 'file',
      name: 'report.pdf',
      mimeType: 'application/pdf',
    });

    expect(result).toEqual({ kind: 'file_ref', relPath: expect.any(String) });
    const absPath = resolveYunaAttachmentAbsPath(dir, result.kind === 'file_ref' ? result.relPath : '');
    await expect(fs.readFile(absPath as string)).resolves.toEqual(bytes);
  });

  it('下载失败降级为文本且不阻塞其他附件', async () => {
    const bytes = Buffer.from('img');
    const fetchMock = jest.fn(async (url: RequestInfo | URL) => {
      if (String(url).includes('bad')) {
        return makeResponse(null, { status: 500 });
      }
      return makeResponse(bytes, { headers: { 'content-type': 'image/png' } });
    });
    ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const results = await ingestor.ingestMany([
      imageInput(),
      imageInput({ url: 'https://cdn.example.com/bad.png', name: 'bad.png' }),
    ]);

    expect(results[0].kind).toBe('image_ref');
    expect(results[1]).toEqual({ kind: 'text', text: '[附件下载失败: bad.png]' });
  });

  it('MIME 校验拒绝伪装成图片的 HTML', async () => {
    const fetchMock = jest.fn(async () =>
      makeResponse(Buffer.from('<html></html>'), { headers: { 'content-type': 'text/html' } }),
    );
    ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await expect(ingestor.ingest(imageInput())).resolves.toEqual({
      kind: 'text',
      text: '[附件下载失败: cat.png]',
    });
  });
});

describe('ChannelAttachmentIngestor 限制', () => {
  let dir = '';

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'channel-attach-limit-'));
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('超过大小上限时降级为文本', async () => {
    const fetchMock = jest.fn(async () =>
      makeResponse(Buffer.alloc(10, 1), { headers: { 'content-type': 'image/png' } }),
    );
    const ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
      maxBytes: 4,
    });

    await expect(ingestor.ingest(imageInput())).resolves.toEqual({
      kind: 'text',
      text: '[附件下载失败: cat.png]',
    });
  });

  it('下载超时降级为文本', async () => {
    const fetchMock = jest.fn(
      (_url: RequestInfo | URL) => new Promise<Response>(() => undefined),
    );
    const ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
      timeoutMs: 10,
    });

    await expect(ingestor.ingest(imageInput())).resolves.toEqual({
      kind: 'text',
      text: '[附件下载失败: cat.png]',
    });
  });

  it('重定向次数超限时降级为文本', async () => {
    const fetchMock = jest.fn(async (url: RequestInfo | URL) =>
      makeResponse(null, {
        status: 302,
        headers: { location: `${String(url).replace(/\/\d$/, '')}/next` },
      }),
    );
    const ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
      maxRedirects: 1,
    });

    await expect(
      ingestor.ingest(imageInput({ url: 'https://cdn.example.com/0' })),
    ).resolves.toEqual({ kind: 'text', text: '[附件下载失败: cat.png]' });
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('透传平台鉴权头', async () => {
    const fetchMock = jest.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        makeResponse(Buffer.from('img'), { headers: { 'content-type': 'image/png' } }),
    );
    const ingestor = new ChannelAttachmentIngestor({
      resolveDir: () => dir,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    await ingestor.ingest(imageInput({ headers: { Authorization: 'Bearer token' } }));

    const init = fetchMock.mock.calls[0][1] as RequestInit | undefined;
    expect(init?.headers).toEqual({ Authorization: 'Bearer token' });
  });
});
