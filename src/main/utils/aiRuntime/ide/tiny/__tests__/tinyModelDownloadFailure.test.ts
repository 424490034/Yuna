/**
 * @jest-environment node
 */
/**
 * Tiny 下载失败路径测试：校验和不符、文件缺失、大小上限、取消与旧版本保护。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startTestHttpServer, type TestHttpServer } from '../../downloads/__tests__/helpers/httpTestServer';
import { inspectTinyModelCache } from '../tinyModelCacheInspectCore';
import { downloadTinyModel, type TinyModelDownloadProgress } from '../tinyModelDownloadCore';
import { buildManifest, listStagingDirs, type FixtureFile } from './helpers/tinyModelDownloads';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';
/** 测试模型版本 */
const VERSION = '1.0.0';
/** 错误摘要（全零，必然不匹配） */
const ZERO_DIGEST = '0'.repeat(64);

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

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-failure-'));
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('校验和不匹配时失败并清理暂存目录', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content: 'checksum-body' }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);
  manifest.files[0].sha256 = ZERO_DIGEST;
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(files[0].content) });
    response.end(files[0].content);
  });

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'checksum-mismatch' });

  expect(fs.existsSync(path.join(cacheRoot, MODEL_KEY, VERSION))).toBe(false);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
  expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION }).status).toBe('missing');
});

it('服务端缺少清单文件时失败并清理暂存目录', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 夹具文件 */
  const files: FixtureFile[] = [
    { name: 'model.onnx', content: 'model-body' },
    { name: 'tokenizer.json', content: 'tokenizer-body' },
  ];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);
  const server = await serve((request, response) => {
    if (request.url === '/files/model.onnx') {
      response.writeHead(200, { 'content-length': Buffer.byteLength(files[0].content) });
      response.end(files[0].content);
      return;
    }
    response.writeHead(404);
    response.end();
  });

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'http-error' });

  expect(fs.existsSync(path.join(cacheRoot, MODEL_KEY, VERSION))).toBe(false);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});

it('清单总大小超过 maxBytes 时在上网前拒绝', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content: 'big-model-body' }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(files[0].content) });
    response.end(files[0].content);
  });

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
      maxBytes: manifest.totalBytes - 1,
    }),
  ).rejects.toMatchObject({ code: 'oversize' });

  expect(server.requests).toHaveLength(0);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});

it('实际内容超过声明大小时按 size-limit 中止', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content: 'larger-than-declared' }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);
  manifest.files[0].bytes = 4;
  manifest.totalBytes = 4;
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(files[0].content) });
    response.end(files[0].content);
  });

  await expect(
    downloadTinyModel({
      modelKey: MODEL_KEY,
      version: VERSION,
      baseUrl: `${server.url}/files`,
      manifest,
      cacheRoot,
    }),
  ).rejects.toMatchObject({ code: 'size-limit' });

  expect(fs.existsSync(path.join(cacheRoot, MODEL_KEY, VERSION))).toBe(false);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});

it('取消进行中的下载后不落盘', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 大文件内容 */
  const content = 'x'.repeat(200_000);
  /** 夹具文件 */
  const files: FixtureFile[] = [{ name: 'model.onnx', content }];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, files);
  const server = await serve((_request, response) => {
    response.writeHead(200, { 'content-length': Buffer.byteLength(content) });
    /** 定时分片写入 */
    const timer = setInterval(() => response.write(Buffer.alloc(4096, 'x')), 10);
    response.on('close', () => clearInterval(timer));
  });
  /** 取消控制器 */
  const controller = new AbortController();
  /** 标记已收到首个进度 */
  let markStarted: () => void = () => undefined;
  /** 首个进度承诺 */
  const started = new Promise<void>((resolve) => {
    markStarted = resolve;
  });
  /** 下载承诺 */
  const download = downloadTinyModel({
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest,
    cacheRoot,
    signal: controller.signal,
    onProgress: (item: TinyModelDownloadProgress) => {
      if (item.receivedBytes > 0) {
        markStarted();
      }
    },
  });

  await started;
  controller.abort();
  await expect(download).rejects.toMatchObject({ code: 'cancelled' });
  expect(fs.existsSync(path.join(cacheRoot, MODEL_KEY, VERSION))).toBe(false);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});
