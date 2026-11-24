/**
 * @jest-environment node
 */
// info 下载摘要 worker 验收：1MB 阈值走线程、线程失败回退内联、小文件不拉起线程

import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  hashFileSha256OffMain,
  overrideDownloadHashWorkerEntryForTest,
} from '../downloadHashWorkerClient';
import { HASH_WORKER_THRESHOLD_BYTES, hashFileSha256Inline } from '../downloadHashCore';

/** 临时目录 */
let workDir = '';

/** 写入 worker 脚本并返回路径 */
function writeWorker(name: string, body: string): string {
  const file = path.join(workDir, name);
  writeFileSync(file, body, 'utf8');
  return file;
}

/** 计算摘要并写入标记的 worker 脚本 */
function digestWorkerScript(): string {
  return [
    "const { parentPort, workerData } = require('node:worker_threads');",
    "const { createHash } = require('node:crypto');",
    "const { createReadStream, writeFileSync } = require('node:fs');",
    "const hash = createHash('sha256');",
    "const stream = createReadStream(workerData.filePath);",
    "stream.on('data', (chunk) => hash.update(chunk));",
    "stream.on('end', () => {",
    "  writeFileSync(workerData.filePath + '.worker-ran', '1');",
    "  parentPort.postMessage({ ok: true, digest: hash.digest('hex') });",
    '});',
    "stream.on('error', (error) => parentPort.postMessage({ ok: false, error: String(error) }));",
  ].join('\n');
}

/** 直接抛错的 worker 脚本 */
const THROW_WORKER = "throw new Error('boom');\n";

describe('hashFileSha256OffMain', () => {
  beforeAll(() => {
    workDir = mkdtempSync(path.join(os.tmpdir(), 'download-hash-worker-'));
  });

  beforeEach(() => {
    overrideDownloadHashWorkerEntryForTest(null);
  });

  afterEach(() => {
    overrideDownloadHashWorkerEntryForTest(null);
  });

  afterAll(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('1MB 文件走线程并返回真实摘要', async () => {
    const filePath = path.join(workDir, 'large.bin');
    const payload = Buffer.alloc(HASH_WORKER_THRESHOLD_BYTES, 7);
    await fsp.writeFile(filePath, payload);
    overrideDownloadHashWorkerEntryForTest(writeWorker('digest-worker.cjs', digestWorkerScript()));

    const digest = await hashFileSha256OffMain(filePath);

    expect(digest).toBe(createHash('sha256').update(payload).digest('hex'));
    expect(existsSync(`${filePath}.worker-ran`)).toBe(true);
  });

  it('1MB 文件线程失败时回退内联并保留摘要语义', async () => {
    const filePath = path.join(workDir, 'fallback.bin');
    const payload = Buffer.alloc(HASH_WORKER_THRESHOLD_BYTES + 17, 3);
    await fsp.writeFile(filePath, payload);
    overrideDownloadHashWorkerEntryForTest(writeWorker('throw-worker.cjs', THROW_WORKER));

    const digest = await hashFileSha256OffMain(filePath);

    expect(digest).toBe(await hashFileSha256Inline(filePath));
    expect(digest).toBe(createHash('sha256').update(payload).digest('hex'));
  });

  it('小于阈值的文件直接内联，不拉起线程', async () => {
    const filePath = path.join(workDir, 'small.bin');
    const payload = Buffer.from('small payload');
    await fsp.writeFile(filePath, payload);
    const workerPath = writeWorker('small-worker.cjs', digestWorkerScript());
    overrideDownloadHashWorkerEntryForTest(workerPath);

    const digest = await hashFileSha256OffMain(filePath);

    expect(digest).toBe(createHash('sha256').update(payload).digest('hex'));
    expect(existsSync(`${filePath}.worker-ran`)).toBe(false);
  });
});
