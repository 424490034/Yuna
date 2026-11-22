/**
 * @jest-environment node
 */
/**
 * Tiny 下载清单校验测试：路径穿越、重复文件名、绝对路径、缺失摘要与非法模型键。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startTestHttpServer, type TestHttpServer } from '../../downloads/__tests__/helpers/httpTestServer';
import { downloadTinyModel } from '../tinyModelDownloadCore';
import type { TinyModelManifest } from '../tinyModelCacheTypes';
import { buildManifest, listStagingDirs, type FixtureFile } from './helpers/tinyModelDownloads';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';
/** 测试模型版本 */
const VERSION = '1.0.0';

/** 临时根目录 */
let tempRoot = '';
/** 已启动的测试服务器 */
const servers: TestHttpServer[] = [];

/** 启动并登记测试服务器 */
async function serve(handler: Parameters<typeof startTestHttpServer>[0]): Promise<TestHttpServer> {
  const server = await startTestHttpServer(handler);
  servers.push(server);
  return server;
}

/** 构造一个总是返回 200 的服务器 */
async function serveAny(): Promise<TestHttpServer> {
  return serve((_request, response) => {
    response.writeHead(200, { 'content-length': '2' });
    response.end('ok');
  });
}

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-validation-'));
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('拒绝包含路径穿越的文件名且不发起请求', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  const server = await serveAny();
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: '../escape.bin', content: 'evil' }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'invalid-manifest' });

  expect(server.requests).toHaveLength(0);
  expect(fs.existsSync(path.join(tempRoot, 'escape.bin'))).toBe(false);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});

it('拒绝绝对路径文件名', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  const server = await serveAny();
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: '/absolute.bin', content: 'evil' }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'invalid-manifest' });

  expect(server.requests).toHaveLength(0);
});

it('拒绝重复文件名', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  const server = await serveAny();
  /** 重复条目夹具 */
  const files: FixtureFile[] = [
    { name: 'model.onnx', content: 'first' },
    { name: 'model.onnx', content: 'second' },
  ];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'invalid-manifest' });

  expect(server.requests).toHaveLength(0);
});

it('拒绝清单中缺少 SHA-256 的条目', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  const server = await serveAny();
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content: 'model' }];
  /** 清单 */
  const manifest: TinyModelManifest = buildManifest(MODEL_KEY, VERSION, files);
  delete manifest.files[0].sha256;

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'invalid-manifest' });

  expect(server.requests).toHaveLength(0);
});

it('非法模型键在下载前被拒绝', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  const server = await serveAny();
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content: 'model' }];
  /** 清单 */
  const manifest = buildManifest('../evil', VERSION, files);

  await expect(
    downloadTinyModel({
      modelKey: '../evil',
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'invalid-path' });

  expect(server.requests).toHaveLength(0);
  expect(fs.existsSync(path.join(tempRoot, 'evil'))).toBe(false);
});
