/**
 * @jest-environment node
 */
// info blob 存储异步流式读取与文件导入单测：分块读取、去重、非法输入拒绝

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type { Readable } from 'node:stream';

import { BlobRegistry } from '../../chat/blobRegistryCore';

// info 收集可读流内容
async function readAll(stream: Readable): Promise<{ chunks: number; text: string }> {
  const parts: Buffer[] = [];
  let chunks = 0;
  for await (const chunk of stream) {
    parts.push(Buffer.from(chunk as Buffer));
    chunks += 1;
  }
  return { chunks, text: Buffer.concat(parts).toString('utf8') };
}

describe('BlobRegistry 异步流读', () => {
  let dir = '';

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'blob-stream-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('大内容流式读取分多块且内容一致', async () => {
    const registry = new BlobRegistry({ dir });
    const content = 'blob流式内容'.repeat(60_000);
    const put = registry.putBytes(Buffer.from(content, 'utf8'));
    expect(put).not.toBeNull();
    const stream = await registry.getStream(put?.hash ?? '');
    expect(stream).not.toBeNull();
    const result = await readAll(stream as Readable);
    expect(result.text).toBe(content);
    expect(result.chunks).toBeGreaterThan(1);
  });

  it('缺失或非法哈希返回 null', async () => {
    const registry = new BlobRegistry({ dir });
    await expect(registry.getStream('f'.repeat(64))).resolves.toBeNull();
    await expect(registry.getStream('../escape')).resolves.toBeNull();
  });

  it('导入已校验文件写入并可去重', async () => {
    const registry = new BlobRegistry({ dir });
    const content = Buffer.from('外部导入内容', 'utf8');
    const source = path.join(dir, 'source.bin');
    writeFileSync(source, content);
    // info 期望哈希按内容计算（导入方已完成校验），此处不预写入以验证真实复制路径
    const hash = createHash('sha256').update(content).digest('hex');

    const first = await registry.importVerifiedFile(hash, source);
    expect(first?.deduped).toBe(false);
    expect(registry.get(hash)?.equals(content)).toBe(true);

    const second = await registry.importVerifiedFile(hash, source);
    expect(second?.deduped).toBe(true);
  });

  it('导入空文件或非法哈希返回 null', async () => {
    const registry = new BlobRegistry({ dir });
    const empty = path.join(dir, 'empty.bin');
    writeFileSync(empty, Buffer.alloc(0));
    await expect(registry.importVerifiedFile('f'.repeat(64), empty)).resolves.toBeNull();
    const content = Buffer.from('x');
    const source = path.join(dir, 'source.bin');
    writeFileSync(source, content);
    await expect(registry.importVerifiedFile('../escape', source)).resolves.toBeNull();
  });
});
