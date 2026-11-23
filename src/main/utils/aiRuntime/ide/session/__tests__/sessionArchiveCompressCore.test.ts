/**
 * @jest-environment node
 */
// info 会话归档压缩/摘要单测：流式摘要、流式压缩、worker 执行与失败回退

import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { createGunzip } from 'node:zlib';

import { compressArchive, sha256OfFile } from '../sessionArchiveCompressCore';

// info 临时目录
let fixtureDir = '';

// info 写入固定内容的源文件
async function writeSource(file: string, content: Buffer): Promise<void> {
  const stream = createWriteStream(file);
  // info 分块写入，覆盖流式读取多 chunk 场景
  for (let offset = 0; offset < content.length; offset += 64 * 1024) {
    stream.write(content.subarray(offset, offset + 64 * 1024));
  }
  await new Promise<void>((resolve, reject) => {
    stream.end(() => resolve());
    stream.once('error', reject);
  });
}

// info 读取 gzip 文件并解压
async function readGunzip(file: string): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of createReadStream(file).pipe(createGunzip())) {
    chunks.push(Buffer.from(chunk as Buffer));
  }
  return Buffer.concat(chunks);
}

describe('sessionArchiveCompressCore', () => {
  beforeAll(() => {
    fixtureDir = mkdtempSync(path.join(os.tmpdir(), 'archive-compress-'));
  });

  afterAll(() => {
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it('流式摘要与整块摘要一致', async () => {
    const content = Buffer.alloc(1024 * 1024 + 17, 'z');
    const file = path.join(fixtureDir, 'hash.bin');
    await writeSource(file, content);
    const expected = createHash('sha256').update(content).digest('hex');
    await expect(sha256OfFile(file)).resolves.toBe(expected);
  });

  it('主线程流式压缩产物可解压且摘要一致', async () => {
    const content = Buffer.from('归档内容'.repeat(50_000), 'utf8');
    const source = path.join(fixtureDir, 'stream.tar');
    const target = path.join(fixtureDir, 'stream.tar.gz');
    await writeSource(source, content);
    const result = await compressArchive({ sourceFile: source, targetFile: target, useWorker: false });
    expect(result.usedWorker).toBe(false);
    expect(result.bytes).toBe((await stat(target)).size);
    expect(result.sha256).toBe(await sha256OfFile(target));
    expect((await readGunzip(target)).equals(content)).toBe(true);
  });

  it('worker 线程压缩成功时标记 usedWorker', async () => {
    const content = Buffer.from('worker 压缩内容'.repeat(20_000), 'utf8');
    const source = path.join(fixtureDir, 'worker.tar');
    const target = path.join(fixtureDir, 'worker.tar.gz');
    await writeSource(source, content);
    const workerEntry = path.join(fixtureDir, 'compress-worker.cjs');
    writeFileSync(
      workerEntry,
      [
        "const { parentPort, workerData } = require('node:worker_threads');",
        "const { createReadStream, createWriteStream, statSync } = require('node:fs');",
        "const { createHash } = require('node:crypto');",
        "const { createGzip } = require('node:zlib');",
        "const { pipeline } = require('node:stream/promises');",
        'const run = async () => {',
        '  await pipeline(createReadStream(workerData.sourceFile), createGzip(), createWriteStream(workerData.targetFile));',
        "  const hash = createHash('sha256');",
        "  await new Promise((resolve, reject) => {",
        '    const stream = createReadStream(workerData.targetFile);',
        "    stream.on('data', (chunk) => hash.update(chunk));",
        "    stream.on('end', resolve);",
        "    stream.on('error', reject);",
        '  });',
        '  parentPort.postMessage({ ok: true, sha256: hash.digest("hex"), bytes: statSync(workerData.targetFile).size });',
        '};',
        "run().catch((error) => parentPort.postMessage({ ok: false, error: String(error && error.message ? error.message : error) }));",
        '',
      ].join('\n'),
      'utf8',
    );
    const result = await compressArchive({
      sourceFile: source,
      targetFile: target,
      workerFactory: (payload) => new Worker(workerEntry, { workerData: payload }),
    });
    expect(result.usedWorker).toBe(true);
    expect(result.sha256).toBe(await sha256OfFile(target));
    expect((await readGunzip(target)).equals(content)).toBe(true);
  });

  it('默认 worker 入口可压缩且标记 usedWorker', async () => {
    const content = Buffer.from('默认 worker 内容'.repeat(10_000), 'utf8');
    const source = path.join(fixtureDir, 'inline.tar');
    const target = path.join(fixtureDir, 'inline.tar.gz');
    await writeSource(source, content);
    const result = await compressArchive({ sourceFile: source, targetFile: target });
    expect(result.usedWorker).toBe(true);
    expect((await readGunzip(target)).equals(content)).toBe(true);
  });

  it('worker 启动失败时回退流式压缩', async () => {
    const content = Buffer.from('回退内容'.repeat(10_000), 'utf8');
    const source = path.join(fixtureDir, 'fallback.tar');
    const target = path.join(fixtureDir, 'fallback.tar.gz');
    await writeSource(source, content);
    const result = await compressArchive({
      sourceFile: source,
      targetFile: target,
      workerFactory: () => {
        throw new Error('worker unavailable');
      },
    });
    expect(result.usedWorker).toBe(false);
    expect((await readGunzip(target)).equals(content)).toBe(true);
  });

  it('worker 运行抛错时回退流式压缩', async () => {
    const content = Buffer.from('线程异常回退'.repeat(10_000), 'utf8');
    const source = path.join(fixtureDir, 'boom.tar');
    const target = path.join(fixtureDir, 'boom.tar.gz');
    await writeSource(source, content);
    const workerEntry = path.join(fixtureDir, 'boom-worker.cjs');
    writeFileSync(workerEntry, "throw new Error('boom');\n", 'utf8');
    const result = await compressArchive({
      sourceFile: source,
      targetFile: target,
      workerFactory: (payload) => new Worker(workerEntry, { workerData: payload }),
    });
    expect(result.usedWorker).toBe(false);
    expect((await readGunzip(target)).equals(content)).toBe(true);
    // info 回退后的源文件仍可读
    expect((await readFile(source)).equals(content)).toBe(true);
  });
});
