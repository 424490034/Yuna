/**
 * @jest-environment node
 */
// info 插件 ZIP 流式解包验收：大归档落盘、worker 失败回退、小归档不拉起线程与路径穿越拒绝

import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

import { extractZip } from '../zipExtractor';
import {
  overrideZipExtractWorkerEntryForTest,
} from '../zipExtractWorkerClient';
import { ZIP_EXTRACT_WORKER_THRESHOLD_BYTES } from '../zipExtractWorkerProtocol';

/** 临时目录 */
let workDir = '';

/** 写入 worker 脚本并返回路径 */
function writeWorker(name: string, body: string): string {
  const file = path.join(workDir, name);
  writeFileSync(file, body, 'utf8');
  return file;
}

/** 写入标记后抛错的 worker 脚本 */
const MARK_THEN_THROW_WORKER = [
  "const { workerData } = require('node:worker_threads');",
  "const { writeFileSync } = require('node:fs');",
  "writeFileSync(workerData.archivePath + '.worker-ran', '1');",
  "throw new Error('boom');",
  '',
].join('\n');

/** 生成大归档（随机字节不可压缩，归档体积超过 worker 阈值） */
async function buildLargeArchive(fileName: string): Promise<{ archivePath: string; payloads: Buffer[] }> {
  const zip = new JSZip();
  const payloads = [randomBytes(2.5 * 1024 * 1024), randomBytes(2.5 * 1024 * 1024)];
  zip.file('a.bin', payloads[0]);
  zip.file('nested/b.bin', payloads[1]);
  const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  const archivePath = path.join(workDir, fileName);
  await fsp.writeFile(archivePath, buffer);
  return { archivePath, payloads };
}

/** 文件摘要 */
async function sha256Of(filePath: string): Promise<string> {
  return createHash('sha256').update(await fsp.readFile(filePath)).digest('hex');
}

describe('extractZip 流式解包', () => {
  beforeAll(() => {
    workDir = mkdtempSync(path.join(os.tmpdir(), 'zip-extract-stream-'));
  });

  beforeEach(() => {
    overrideZipExtractWorkerEntryForTest(null);
  });

  afterEach(() => {
    overrideZipExtractWorkerEntryForTest(null);
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('大归档超过 worker 阈值仍能逐条目落盘并保留内容', async () => {
    const { archivePath, payloads } = await buildLargeArchive('large.zip');
    const archiveStat = await fsp.stat(archivePath);
    expect(archiveStat.size).toBeGreaterThan(ZIP_EXTRACT_WORKER_THRESHOLD_BYTES);

    const destDir = path.join(workDir, 'large-out');
    const result = await extractZip(archivePath, destDir);

    expect(result.fileCount).toBe(3);
    expect(await sha256Of(path.join(destDir, 'a.bin'))).toBe(
      createHash('sha256').update(payloads[0]).digest('hex'),
    );
    expect(await sha256Of(path.join(destDir, 'nested', 'b.bin'))).toBe(
      createHash('sha256').update(payloads[1]).digest('hex'),
    );
  });

  it('worker 失败时回退内联流式解包且结果一致', async () => {
    const { archivePath, payloads } = await buildLargeArchive('fallback.zip');
    overrideZipExtractWorkerEntryForTest(
      writeWorker('mark-then-throw-worker.cjs', MARK_THEN_THROW_WORKER),
    );

    const destDir = path.join(workDir, 'fallback-out');
    const result = await extractZip(archivePath, destDir);

    expect(existsSync(`${archivePath}.worker-ran`)).toBe(true);
    expect(result.fileCount).toBe(3);
    expect(await sha256Of(path.join(destDir, 'nested', 'b.bin'))).toBe(
      createHash('sha256').update(payloads[1]).digest('hex'),
    );
  });

  it('小归档不拉起线程，直接内联解包', async () => {
    const zip = new JSZip();
    zip.file('small.txt', 'small archive');
    const archivePath = path.join(workDir, 'small.zip');
    await fsp.writeFile(archivePath, await zip.generateAsync({ type: 'nodebuffer' }));
    overrideZipExtractWorkerEntryForTest(
      writeWorker('small-worker.cjs', MARK_THEN_THROW_WORKER),
    );

    const destDir = path.join(workDir, 'small-out');
    const result = await extractZip(archivePath, destDir);

    expect(existsSync(`${archivePath}.worker-ran`)).toBe(false);
    expect(result.fileCount).toBe(1);
    await expect(fsp.readFile(path.join(destDir, 'small.txt'), 'utf8')).resolves.toBe('small archive');
  });

  it('拒绝路径穿越条目且不写出目标目录', async () => {
    const zip = new JSZip();
    zip.file('../escape.txt', 'evil');
    const archivePath = path.join(workDir, 'traversal.zip');
    await fsp.writeFile(archivePath, await zip.generateAsync({ type: 'nodebuffer' }));

    await expect(extractZip(archivePath, path.join(workDir, 'traversal-out'))).rejects.toThrow();
    expect(existsSync(path.join(workDir, 'escape.txt'))).toBe(false);
  });
});
