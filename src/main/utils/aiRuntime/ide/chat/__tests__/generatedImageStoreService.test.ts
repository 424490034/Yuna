/**
 * 生成图片落盘服务单测（远程下载、原子写入与错误分类）
 *
 * @jest-environment node
 */

import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { persistGeneratedImage } from '../generatedImageStoreService';

/** 1x1 PNG 字节 */
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

/** 最小 HEIC 文件头（ftyp + heic 主品牌） */
const TINY_HEIC = Buffer.concat([
  Buffer.from([0x00, 0x00, 0x00, 0x18]),
  Buffer.from('ftyp', 'ascii'),
  Buffer.from('heic', 'ascii'),
  Buffer.from([0x00, 0x00, 0x00, 0x00]),
  Buffer.from('mif1heic', 'ascii'),
]);

/** 临时目录 */
const created: string[] = [];

/** 创建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'yuna-generated-image-'));
  created.push(dir);
  return dir;
}

afterAll(async () => {
  await Promise.all(created.map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('persistGeneratedImage', () => {
  it('data URL 落盘为文件且扩展名按文件头确定', async () => {
    const dir = await makeTempDir();
    const result = await persistGeneratedImage({
      source: `data:image/jpeg;base64,${TINY_PNG.toString('base64')}`,
      dir,
      id: 'shot.jpg',
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/png');
      expect(path.basename(result.path).endsWith('.png')).toBe(true);
      const bytes = await readFile(result.path);
      expect(bytes.equals(TINY_PNG)).toBe(true);
    }
  });

  it('HEIC 成功路径：按文件头识别并落盘为 .heic', async () => {
    const dir = await makeTempDir();
    const result = await persistGeneratedImage({
      source: `data:image/heic;base64,${TINY_HEIC.toString('base64')}`,
      dir,
      id: 'shot',
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/heic');
      expect(path.basename(result.path).endsWith('.heic')).toBe(true);
      const bytes = await readFile(result.path);
      expect(bytes.equals(TINY_HEIC)).toBe(true);
    }
  });

  it('远程地址经注入下载器落盘', async () => {
    const dir = await makeTempDir();
    const fetchImpl = jest.fn(async () =>
      new Response(TINY_PNG, {
        status: 200,
        headers: { 'content-type': 'image/png', 'content-length': String(TINY_PNG.length) },
      }),
    );
    const result = await persistGeneratedImage({
      source: 'https://cdn.example.com/a.jpg',
      dir,
      id: 'remote',
      fetchImpl,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.mimeType).toBe('image/png');
      expect(path.basename(result.path).endsWith('.png')).toBe(true);
    }
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('下载失败返回可读错误且不残留临时文件', async () => {
    const dir = await makeTempDir();
    const result = await persistGeneratedImage({
      source: 'https://cdn.example.com/a.png',
      dir,
      id: 'failed',
      fetchImpl: jest.fn(async () => new Response('denied', { status: 403 })),
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('fetch-failed');
      expect(result.detail).toContain('403');
    }
    expect(await readdir(dir)).toEqual([]);
  });

  it('下载超时按中止信号返回错误', async () => {
    const dir = await makeTempDir();
    const fetchImpl = jest.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const result = await persistGeneratedImage({
      source: 'https://cdn.example.com/slow.png',
      dir,
      id: 'slow',
      timeoutMs: 10,
      fetchImpl,
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('fetch-failed');
      expect(result.detail).toContain('超时');
    }
  });

  it('未知格式返回明确错误且不落盘', async () => {
    const dir = await makeTempDir();
    const result = await persistGeneratedImage({
      source: Buffer.from('plain text bytes').toString('base64'),
      dir,
      id: 'bad',
    });

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('unsupported-format');
    }
    expect(await readdir(dir)).toEqual([]);
  });
});
