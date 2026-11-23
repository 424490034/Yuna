/**
 * @jest-environment node
 */
// info IDE 引擎版本清单测试：随 worker 同目录读取、缺失与空版本降级

import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { readBundledEngineVersion } from '../engineVersion';

/** 创建临时 worker 入口路径 */
function workerEntry(root: string): string {
  return path.join(root, 'ide-tool-worker.js');
}

describe('readBundledEngineVersion', () => {
  let root = '';

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'yuna-engine-version-'));
  });

  afterEach(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('读取 worker 同目录的引擎版本清单', async () => {
    await writeFile(
      path.join(root, 'engine-version.json'),
      `${JSON.stringify({ version: '18.20.2' }, null, 2)}\n`,
      'utf8',
    );

    await expect(readBundledEngineVersion(workerEntry(root))).resolves.toBe('18.20.2');
  });

  it('清单缺失时返回空串', async () => {
    await expect(readBundledEngineVersion(workerEntry(root))).resolves.toBe('');
  });

  it('版本为空或非字符串时返回空串', async () => {
    const manifestPath = path.join(root, 'engine-version.json');
    await writeFile(manifestPath, `${JSON.stringify({ version: '   ' })}\n`, 'utf8');
    await expect(readBundledEngineVersion(workerEntry(root))).resolves.toBe('');

    await writeFile(manifestPath, `${JSON.stringify({ version: 18.2 })}\n`, 'utf8');
    await expect(readBundledEngineVersion(workerEntry(root))).resolves.toBe('');
  });

  it('清单损坏时返回空串', async () => {
    await writeFile(path.join(root, 'engine-version.json'), '{not-json', 'utf8');
    await expect(readBundledEngineVersion(workerEntry(root))).resolves.toBe('');
  });
});
