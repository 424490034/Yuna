/**
 * @jest-environment node
 */
import { createHash } from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  MAX_REMOTE_PACKAGE_BYTES,
  MAX_REMOTE_PACKAGE_REDIRECTS,
  buildRemotePackageFileName,
  downloadRemotePackage,
} from '../fetcher';
import type { MarketplaceIndexEntry } from '../types';
import { publicResolveHost, privateResolveHost } from './helpers/fakeDns';

/** 读取目录文件列表 */
const listFiles = async (directory: string): Promise<string[]> => {
  try {
    return await fsp.readdir(directory);
  } catch {
    return [];
  }
};

/** 创建索引条目 */
const createEntry = ({
  bytes,
  size,
  sha256,
  url = 'https://cdn.example.com/plugin.zip',
}: {
  bytes: Buffer;
  size?: number;
  sha256?: string;
  url?: string;
}): MarketplaceIndexEntry => ({
  id: 'yuna.remote-test',
  name: '远程测试插件',
  version: '1.0.0',
  description: '远程市场测试',
  author: 'Yuna',
  tags: [],
  package: {
    url,
    sha256: sha256 ?? createHash('sha256').update(bytes).digest('hex'),
    size: size ?? bytes.byteLength,
  },
  channel: 'stable',
});

describe('downloadRemotePackage', () => {
  let tempRoot = '';

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-remote-pkg-'));
  });

  afterEach(async () => {
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('校验通过后写入安全文件名', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(new Response(bytes, { status: 200 })) as unknown as typeof fetch;

    const result = await downloadRemotePackage({
      entry,
      stagingDir: tempRoot,
      fetchImpl,
      resolveHost: publicResolveHost,
    });

    expect(result.bytes).toBe(bytes.byteLength);
    expect(result.sha256).toBe(entry.package!.sha256);
    expect(path.basename(result.filePath)).toBe(
      buildRemotePackageFileName(entry.id, entry.version, entry.package!.url),
    );
    expect(await fsp.readFile(result.filePath)).toEqual(bytes);
  });

  it('摘要不一致时失败并清理文件', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes, sha256: 'b'.repeat(64) });
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(new Response(bytes, { status: 200 })) as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl, resolveHost: publicResolveHost }),
    ).rejects.toThrow('摘要校验失败');
    expect(await listFiles(tempRoot)).toEqual([]);
  });

  it('体积不一致时失败', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes, size: bytes.byteLength + 1 });
    const fetchImpl = jest
      .fn()
      .mockResolvedValue(new Response(bytes, { status: 200 })) as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl, resolveHost: publicResolveHost }),
    ).rejects.toThrow('体积与索引不一致');
  });

  it('仅跟随 HTTPS 重定向', async () => {
    const bytes = Buffer.from('redirected-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest
      .fn()
      .mockResolvedValueOnce(
        new Response(null, {
          status: 302,
          headers: { location: 'https://cdn2.example.com/plugin.zip' },
        }),
      )
      .mockResolvedValueOnce(new Response(bytes, { status: 200 })) as unknown as typeof fetch;

    const result = await downloadRemotePackage({
      entry,
      stagingDir: tempRoot,
      fetchImpl,
      resolveHost: publicResolveHost,
    });

    expect(result.filePath).toContain(tempRoot);
    const calls = (fetchImpl as unknown as jest.Mock).mock.calls;
    expect(calls[0][0]).toBe(entry.package!.url);
    expect(calls[1][0]).toBe('https://cdn2.example.com/plugin.zip');
  });

  it('重定向到 HTTP 时拒绝', async () => {
    const bytes = Buffer.from('redirected-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'http://cdn2.example.com/plugin.zip' },
      }),
    ) as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl, resolveHost: publicResolveHost }),
    ).rejects.toThrow('重定向必须使用 HTTPS');
  });

  it('重定向次数超过限制时拒绝', async () => {
    const bytes = Buffer.from('redirected-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://cdn2.example.com/plugin.zip' },
      }),
    ) as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl, resolveHost: publicResolveHost }),
    ).rejects.toThrow('重定向次数超过限制');
    const calls = (fetchImpl as unknown as jest.Mock).mock.calls;
    expect(calls).toHaveLength(MAX_REMOTE_PACKAGE_REDIRECTS + 1);
  });

  it('索引声明体积超限时不发起请求', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes, size: MAX_REMOTE_PACKAGE_BYTES + 1 });
    const fetchImpl = jest.fn() as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl, resolveHost: publicResolveHost }),
    ).rejects.toThrow('体积超过限制');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('拒绝私网字面地址且不发起请求', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({
      bytes,
      url: 'https://127.0.0.1/plugin.zip',
    });
    const fetchImpl = jest.fn() as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({ entry, stagingDir: tempRoot, fetchImpl }),
    ).rejects.toThrow('私有或本地地址');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('拒绝解析到私网的主机', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest.fn() as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({
        entry,
        stagingDir: tempRoot,
        fetchImpl,
        resolveHost: privateResolveHost,
      }),
    ).rejects.toThrow('私有或本地地址');
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('重定向到私网地址时拒绝', async () => {
    const bytes = Buffer.from('remote-package');
    const entry = createEntry({ bytes });
    const fetchImpl = jest.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: 'https://10.0.0.8/plugin.zip' },
      }),
    ) as unknown as typeof fetch;

    await expect(
      downloadRemotePackage({
        entry,
        stagingDir: tempRoot,
        fetchImpl,
        resolveHost: publicResolveHost,
      }),
    ).rejects.toThrow('私有或本地地址');
  });
});