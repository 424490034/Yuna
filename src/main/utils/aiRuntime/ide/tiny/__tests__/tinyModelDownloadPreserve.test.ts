/**
 * @jest-environment node
 */
/**
 * Tiny 下载旧版本保护测试：强制重装失败时保留旧版本与 ready 状态。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startTestHttpServer, type TestHttpServer } from '../../downloads/__tests__/helpers/httpTestServer';
import { inspectTinyModelCache } from '../tinyModelCacheInspectCore';
import { downloadTinyModel } from '../tinyModelDownloadCore';
import {
  buildManifest,
  listStagingDirs,
  writeExistingVersion,
  type FixtureFile,
} from './helpers/tinyModelDownloads';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';
/** 测试模型版本 */
const VERSION = '1.0.0';
/** 错误摘要（全零，必然不匹配） */
const ZERO_DIGEST = '0'.repeat(64);

/** 临时根目录 */
let tempRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-preserve-'));
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('强制重装失败时保留上一版本内容与 ready 状态', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 旧夹具文件 */
  const oldFiles: FixtureFile[] = [{ name: 'model.onnx', content: 'old-model-body' }];
  /** 旧清单 */
  const oldManifest = buildManifest(MODEL_KEY, VERSION, oldFiles);
  writeExistingVersion(cacheRoot, oldManifest, oldFiles);
  expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION }).status).toBe('ready');

  /** 新夹具文件 */
  const newFiles: FixtureFile[] = [{ name: 'model.onnx', content: 'new-model-body' }];
  /** 新清单 */
  const newManifest = buildManifest(MODEL_KEY, VERSION, newFiles);
  newManifest.files[0].sha256 = ZERO_DIGEST;
  /** 测试服务器 */
  const server: TestHttpServer = await startTestHttpServer((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(newFiles[0].content) });
    response.end(newFiles[0].content);
  });

  try {
    await expect(
      downloadTinyModel({
        modelKey: MODEL_KEY,
        version: VERSION,
        baseUrl: `${server.url}/files`,
        manifest: newManifest,
        cacheRoot,
        force: true,
      }),
    ).rejects.toMatchObject({ code: 'checksum-mismatch' });
  } finally {
    await server.close();
  }

  /** 旧版本文件内容 */
  const kept = fs.readFileSync(path.join(cacheRoot, MODEL_KEY, VERSION, 'model.onnx'), 'utf8');
  expect(kept).toBe(oldFiles[0].content);
  expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION }).status).toBe('ready');
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});
