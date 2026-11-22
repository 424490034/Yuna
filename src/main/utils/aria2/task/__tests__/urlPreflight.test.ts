import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { probeUrl } from '../urlPreflight';
import {
  findOutputConflict,
  parseContentDispositionFilename,
} from '../urlPreflightHeaders';

/** 构造响应对象 */
const createResponse = (
  status: number,
  headers: Record<string, string> = {},
): Response =>
  ({
    status,
    ok: status >= 200 && status < 300,
    headers: {
      get: (name: string) => headers[name.toLowerCase()] ?? null,
    },
    body: null,
  }) as unknown as Response;

/** 固定公网解析，避免测试访问真实 DNS */
const resolveHost = async (): Promise<string[]> => ['93.184.216.34'];

describe('urlPreflight', () => {
  it('HEAD 成功时返回大小、类型、来源文件名与最终地址', async () => {
    const fetcher = jest.fn(async () =>
      createResponse(200, {
        'content-length': '2048',
        'content-type': 'application/zip',
        'content-disposition': 'attachment; filename="package.zip"',
      }),
    );
    const result = await probeUrl('https://downloads.example.com/a', {
      fetcher: fetcher as unknown as typeof fetch,
      resolveHost,
    });

    expect(result.status).toBe('ok');
    expect(result.method).toBe('head');
    expect(result.contentLength).toBe(2048);
    expect(result.contentType).toBe('application/zip');
    expect(result.sourceFilename).toBe('package.zip');
    expect(result.finalUrl).toBe('https://downloads.example.com/a');
  });

  it('HEAD 不可用时回退 Range GET 并解析总长度', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(createResponse(405))
      .mockResolvedValueOnce(
        createResponse(206, {
          'content-range': 'bytes 0-0/4096',
          'content-type': 'application/octet-stream',
        }),
      );
    const result = await probeUrl('https://downloads.example.com/a', {
      fetcher: fetcher as unknown as typeof fetch,
      resolveHost,
    });

    expect(fetcher).toHaveBeenCalledTimes(2);
    expect(result.status).toBe('ok');
    expect(result.method).toBe('range');
    expect(result.contentLength).toBe(4096);
  });

  it('缺少 Content-Disposition 时从地址提取来源文件名', async () => {
    const fetcher = jest.fn(async () =>
      createResponse(200, { 'content-length': '10' }),
    );
    const result = await probeUrl(
      'https://downloads.example.com/files/report%20final.pdf?token=1',
      {
        fetcher: fetcher as unknown as typeof fetch,
        resolveHost,
      },
    );

    expect(result.status).toBe('ok');
    expect(result.sourceFilename).toBe('report final.pdf');
  });

  it('支持 RFC 5987 编码的文件名', () => {
    expect(
      parseContentDispositionFilename(
        "attachment; filename*=UTF-8''%E6%8A%A5%E5%91%8A.pdf",
      ),
    ).toBe('报告.pdf');
  });

  it('目标目录存在同名文件时返回冲突与自动改名建议', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-preflight-'));
    try {
      await fs.writeFile(path.join(dir, 'archive.zip'), 'exists');
      const conflict = await findOutputConflict(dir, 'archive.zip');

      expect(conflict).not.toBeNull();
      expect(conflict?.existingPath).toBe(path.join(dir, 'archive.zip'));
      expect(conflict?.suggestedFilename).toBe('archive (1).zip');
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('非法地址只标注未知，不抛出异常', async () => {
    const fetcher = jest.fn();
    const result = await probeUrl('not a valid url', {
      fetcher: fetcher as unknown as typeof fetch,
      resolveHost,
    });

    expect(result.status).toBe('unknown');
    expect(result.errorCode).toBe('INVALID_URL');
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('请求超时时降级为未知状态', async () => {
    const fetcher = jest.fn(
      () => new Promise<Response>(() => undefined),
    );
    const result = await probeUrl('https://downloads.example.com/a', {
      fetcher: fetcher as unknown as typeof fetch,
      timeoutMs: 10,
      resolveHost,
    });

    expect(result.status).toBe('unknown');
    expect(result.errorCode).toBe('REQUEST_TIMEOUT');
  });

  it('跟随重定向并暴露最终地址', async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce(
        createResponse(302, { location: 'https://cdn.example.com/final.bin' }),
      )
      .mockResolvedValueOnce(
        createResponse(200, {
          'content-length': '12',
          'content-type': 'application/octet-stream',
        }),
      );
    const result = await probeUrl('https://downloads.example.com/a', {
      fetcher: fetcher as unknown as typeof fetch,
      resolveHost,
    });

    expect(result.status).toBe('ok');
    expect(result.finalUrl).toBe('https://cdn.example.com/final.bin');
    expect(result.sourceFilename).toBe('final.bin');
  });
});
