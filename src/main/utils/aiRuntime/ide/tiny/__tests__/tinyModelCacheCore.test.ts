/**
 * Tiny 本地模型缓存核心测试：缓存路径、清单校验、版本目录、大小限制、缺失/损坏与安全删除。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  DEFAULT_TINY_MODEL_MAX_BYTES,
  TINY_MODEL_CACHE_ENV,
  TINY_MODEL_MANIFEST_FILE,
  deleteTinyModelVersion,
  inspectTinyModelCache,
  resolveTinyModelCacheRoot,
  resolveTinyModelVersionDir,
} from '../tinyModelCacheCore';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';

/** 测试模型版本 */
const MODEL_VERSION = '1.0.0';

/** 写入一个合法模型版本目录 */
function writeModel(cacheRoot: string, totalBytes = 5): string {
  const versionDir = path.join(cacheRoot, MODEL_KEY, MODEL_VERSION);
  fs.mkdirSync(versionDir, { recursive: true });
  fs.writeFileSync(path.join(versionDir, 'model.onnx'), 'abc', 'utf8');
  fs.writeFileSync(path.join(versionDir, 'tokenizer.json'), 'de', 'utf8');
  fs.writeFileSync(
    path.join(versionDir, TINY_MODEL_MANIFEST_FILE),
    JSON.stringify({
      schemaVersion: 1,
      key: MODEL_KEY,
      version: MODEL_VERSION,
      files: [
        { name: 'model.onnx', bytes: 3 },
        { name: 'tokenizer.json', bytes: 2 },
      ],
      totalBytes,
    }),
    'utf8',
  );
  return versionDir;
}

describe('tinyModelCacheCore 缓存路径解析', () => {
  it('显式缓存根、环境变量与默认目录依次生效', () => {
    const explicit = resolveTinyModelCacheRoot({ cacheRoot: path.join(os.tmpdir(), 'explicit-cache') });
    const fromEnv = resolveTinyModelCacheRoot({
      env: { [TINY_MODEL_CACHE_ENV]: path.join(os.tmpdir(), 'env-cache') },
      homeDir: path.join(os.tmpdir(), 'home'),
    });
    const byDefault = resolveTinyModelCacheRoot({ env: {}, homeDir: path.join(os.tmpdir(), 'home') });

    expect(explicit).toBe(path.resolve(path.join(os.tmpdir(), 'explicit-cache')));
    expect(fromEnv).toBe(path.resolve(path.join(os.tmpdir(), 'env-cache')));
    expect(byDefault).toBe(path.resolve(path.join(os.tmpdir(), 'home', '.yuna', 'tiny-models')));
  });

  it('非法模型键与版本不允许逃逸缓存根', () => {
    const cacheRoot = path.join(os.tmpdir(), 'ws77-tiny-safe');

    expect(() => resolveTinyModelVersionDir({ cacheRoot, modelKey: '../evil', version: MODEL_VERSION })).toThrow();
    expect(() => resolveTinyModelVersionDir({ cacheRoot, modelKey: MODEL_KEY, version: '..' })).toThrow();
  });
});

describe('tinyModelCacheCore 清单校验与缺失/损坏处理', () => {
  /** 每个用例独立的临时缓存根 */
  let cacheRoot = '';

  beforeEach(() => {
    cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-'));
  });

  afterEach(() => {
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  });

  it('合法模型返回 ready 并带清单信息', () => {
    writeModel(cacheRoot);
    const inspection = inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

    expect(inspection.status).toBe('ready');
    expect(inspection.ready).toBe(true);
    expect(inspection.needsDownload).toBe(false);
    expect(inspection.totalBytes).toBe(5);
    expect(inspection.manifest?.files).toHaveLength(2);
  });

  it('缺失模型返回 missing 且明确需要下载', () => {
    const inspection = inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

    expect(inspection.status).toBe('missing');
    expect(inspection.ready).toBe(false);
    expect(inspection.needsDownload).toBe(true);
  });

  it('清单损坏或模型文件缺失返回 corrupt', () => {
    const versionDir = writeModel(cacheRoot);
    fs.writeFileSync(path.join(versionDir, TINY_MODEL_MANIFEST_FILE), '{bad-json', 'utf8');
    expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION }).status).toBe('corrupt');

    fs.rmSync(path.join(versionDir, TINY_MODEL_MANIFEST_FILE));
    fs.writeFileSync(
      path.join(versionDir, TINY_MODEL_MANIFEST_FILE),
      JSON.stringify({
        schemaVersion: 1,
        key: MODEL_KEY,
        version: MODEL_VERSION,
        files: [{ name: 'missing.onnx', bytes: 5 }],
        totalBytes: 5,
      }),
      'utf8',
    );
    expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION }).status).toBe('corrupt');
  });

  it('超过大小限制返回 oversize', () => {
    writeModel(cacheRoot, DEFAULT_TINY_MODEL_MAX_BYTES + 1);
    const inspection = inspectTinyModelCache({
      cacheRoot,
      modelKey: MODEL_KEY,
      version: MODEL_VERSION,
    });

    expect(inspection.status).toBe('oversize');
    expect(inspection.ready).toBe(false);
    expect(inspection.needsDownload).toBe(false);
  });
});

describe('tinyModelCacheCore 安全删除', () => {
  /** 每个用例独立的临时缓存根 */
  let cacheRoot = '';

  beforeEach(() => {
    cacheRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-del-'));
  });

  afterEach(() => {
    fs.rmSync(cacheRoot, { recursive: true, force: true });
  });

  it('删除指定版本后可再次确认缺失', () => {
    const versionDir = writeModel(cacheRoot);
    const deleted = deleteTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

    expect(deleted.ok).toBe(true);
    expect(deleted.deleted).toBe(true);
    expect(fs.existsSync(versionDir)).toBe(false);
    expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION }).status).toBe('missing');
  });

  it('重复删除保持幂等', () => {
    writeModel(cacheRoot);
    deleteTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });
    const again = deleteTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

    expect(again.ok).toBe(true);
    expect(again.deleted).toBe(false);
    expect(again.reason).toBe('missing');
  });

  it('非法版本目录删除被拒绝', () => {
    const result = deleteTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: '..' });

    expect(result.ok).toBe(false);
    expect(result.deleted).toBe(false);
    expect(result.reason).toBe('invalid-path');
  });
});
