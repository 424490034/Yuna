/**
 * blobChunkTransfer 测试：分片复制、断点续传与摘要校验
 */

import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { copyFileChunked, type CopyProgress } from '../blobChunkTransfer';

/** 临时目录 */
let dir = '';

/** 生成可重复内容 */
function makeBuffer(size: number): Buffer {
  const buffer = Buffer.alloc(size);
  for (let i = 0; i < size; i += 1) {
    buffer[i] = i % 251;
  }
  return buffer;
}

beforeAll(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'blob-chunk-'));
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('copyFileChunked 分片复制', () => {
  it('完整复制内容并校验摘要', async () => {
    const source = path.join(dir, 'source.bin');
    const target = path.join(dir, 'target.bin');
    const data = makeBuffer(700 * 1024);
    await fs.writeFile(source, data);
    const progress: CopyProgress[] = [];
    const result = await copyFileChunked(source, target, {
      chunkSize: 256 * 1024,
      onProgress: (item) => progress.push(item),
    });
    expect(await fs.readFile(target)).toEqual(data);
    expect(result.bytes).toBe(data.length);
    expect(result.sha256).toHaveLength(64);
    expect(progress.at(-1)?.percent).toBe(100);
    expect(progress.some((item) => item.phase === 'verify')).toBe(true);
  });

  it('目标已有整片数据时断点续传', async () => {
    const source = path.join(dir, 'resume-source.bin');
    const target = path.join(dir, 'resume-target.bin');
    const data = makeBuffer(600 * 1024);
    await fs.writeFile(source, data);
    await fs.writeFile(target, data.subarray(0, 256 * 1024));
    const result = await copyFileChunked(source, target, { chunkSize: 256 * 1024 });
    expect(result.bytes).toBe(data.length);
    expect(await fs.readFile(target)).toEqual(data);
  });

  it('空文件可复制并校验', async () => {
    const source = path.join(dir, 'empty.bin');
    const target = path.join(dir, 'empty-target.bin');
    await fs.writeFile(source, Buffer.alloc(0));
    const result = await copyFileChunked(source, target);
    expect(result.bytes).toBe(0);
    expect((await fs.stat(target)).size).toBe(0);
  });
});
