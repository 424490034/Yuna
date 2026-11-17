/**
 * 分享包导入导出接口单测
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSharePackage, readSharePackage } from '../sharePackageCore';
import { readSharePackageFile, writeSharePackageFile } from '../sharePackageFileCore';
import { SharePackageError } from '../shareSealCore';
import { createSampleSnapshot } from './helpers/shareFixtures';

/** 捕获可读错误 */
function captureError(run: () => unknown): SharePackageError {
  try {
    run();
  } catch (error) {
    if (error instanceof SharePackageError) return error;
    throw error;
  }
  throw new Error('预期抛出 SharePackageError');
}

describe('分享包导入导出接口', () => {
  it('创建后读回一致，并默认执行类型化脱敏', () => {
    const created = createSharePackage(createSampleSnapshot());
    const read = readSharePackage(created.text);

    expect(read.snapshot).toEqual(created.snapshot);
    expect(created.counts.paths).toBeGreaterThan(0);
    expect(created.counts.secrets).toBeGreaterThan(0);
    expect(created.text).not.toContain('alice');
    expect(created.text).not.toContain('super-secret-value');
    expect(created.text).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
  });

  it('口令加密创建后可读回一致', () => {
    const created = createSharePackage(createSampleSnapshot(), { passphrase: '分享口令' });
    const read = readSharePackage(created.text, { passphrase: '分享口令' });

    expect(created.encrypted).toBe(true);
    expect(read.encrypted).toBe(true);
    expect(read.snapshot).toEqual(created.snapshot);
    expect(created.text).not.toContain('排查登录问题');
  });

  it('可显式关闭脱敏以保留原始载荷', () => {
    const created = createSharePackage(createSampleSnapshot(), { redact: false });

    expect(created.snapshot.context.username).toBe('alice');
    expect(created.counts.secrets).toBe(0);
  });

  it('损坏包返回可读错误', () => {
    const created = createSharePackage(createSampleSnapshot());
    const lines = created.text.split('\n');
    const payload = lines[1];
    const changed = `${payload.slice(0, 4)}${payload[4] === 'A' ? 'B' : 'A'}${payload.slice(5)}`;
    const error = captureError(() => readSharePackage([lines[0], changed, lines[2]].join('\n')));

    expect(error.code).toBe('CHECKSUM_MISMATCH');
    expect(error.message).toContain('校验');
  });

  it('版本不兼容返回可读错误', () => {
    const created = createSharePackage(createSampleSnapshot());
    const lines = created.text.split('\n');
    lines[0] = lines[0].replace(/\/\d+$/, '/999');
    const error = captureError(() => readSharePackage(lines.join('\n')));

    expect(error.code).toBe('UNSUPPORTED_VERSION');
  });
});

describe('分享包文件导入导出', () => {
  it('写入文件后可读回一致', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'yuna-share-'));
    try {
      const filePath = join(dir, 'session.yshare');
      const written = await writeSharePackageFile({ filePath, snapshot: createSampleSnapshot() });
      const raw = await readFile(filePath, 'utf8');
      const read = await readSharePackageFile({ filePath });

      expect(raw).toBe(written.text);
      expect(read.snapshot).toEqual(written.snapshot);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
