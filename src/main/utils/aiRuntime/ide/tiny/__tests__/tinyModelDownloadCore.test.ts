/**
 * @jest-environment node
 */
/**
 * Tiny 下载主流程测试：真实 HTTP 服务、成功安装、就绪跳过与强制重装。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startTestHttpServer, type TestHttpServer } from '../../downloads/__tests__/helpers/httpTestServer';
import { inspectTinyModelCache } from '../tinyModelCacheInspectCore';
import { TINY_MODEL_MANIFEST_FILE } from '../tinyModelCacheTypes';
import { downloadTinyModel, type TinyModelDownloadProgress } from '../tinyModelDownloadCore';
import { buildManifest, listStagingDirs, writeExistingVersion, type FixtureFile } from './helpers/tinyModelDownloads';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';
/** 测试模型版本 */
const VERSION = '1.0.0';

/** 基础夹具文件 */
const BASE_FILES: FixtureFile[] = [
  { name: 'model.onnx', content: 'model-bytes-001' },
  { name: 'tokenizer.json', content: 'tokenizer-bytes-001' },
];

/** 临时根目录 */
let tempRoot = '';
/** 已启动的测试服务器 */
const servers: TestHttpServer[] = [];

/** 启动并登记测试服务器 */
async function serve(files: FixtureFile[], mutable: Map<string, string>): Promise<TestHttpServer> {
  const server = await startTestHttpServer((request, response) => {
    /** 请求内容 */
    const body = mutable.get(request.url ?? '');
    if (body === undefined) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-length': Buffer.byteLength(body) });
    response.end(body);
  });
  servers.push(server);
  return server;
}

/** 将夹具映射为可变更内容表 */
function toBodyMap(files: FixtureFile[]): Map<string, string> {
  return new Map(files.map((file) => [`/files/${file.name}`, file.content]));
}

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-download-'));
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('成功下载、校验并原子发布为 ready 版本', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 服务端内容表 */
  const bodies = toBodyMap(BASE_FILES);
  const server = await serve(BASE_FILES, bodies);
  /** 下载进度事件 */
  const progress: TinyModelDownloadProgress[] = [];
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, BASE_FILES);

  const result = await downloadTinyModel({
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest,
    cacheRoot,
    concurrency: 2,
    onProgress: (item) => progress.push(item),
  });

  expect(result.status).toBe('installed');
  expect(result.totalBytes).toBe(manifest.totalBytes);
  expect(fs.readFileSync(path.join(result.versionDir, 'model.onnx'), 'utf8')).toBe(BASE_FILES[0].content);
  expect(fs.readFileSync(path.join(result.versionDir, 'tokenizer.json'), 'utf8')).toBe(BASE_FILES[1].content);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
  expect(server.requests).toHaveLength(2);

  /** 落盘清单 */
  const stored = JSON.parse(fs.readFileSync(path.join(result.versionDir, TINY_MODEL_MANIFEST_FILE), 'utf8'));
  expect(stored.files.every((entry: { sha256?: string }) => typeof entry.sha256 === 'string')).toBe(true);

  /** 缓存检查结果 */
  const inspection = inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION });
  expect(inspection.status).toBe('ready');
  expect(inspection.totalBytes).toBe(manifest.totalBytes);

  /** 最终进度 */
  const last = progress.at(-1);
  expect(last).toMatchObject({
    receivedBytes: manifest.totalBytes,
    totalBytes: manifest.totalBytes,
    completedFiles: 2,
    totalFiles: 2,
    file: null,
  });
});

it('已就绪版本默认跳过且不发起请求', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 服务端内容表 */
  const bodies = toBodyMap(BASE_FILES);
  const server = await serve(BASE_FILES, bodies);
  /** 清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, BASE_FILES);
  /** 基础下载选项 */
  const baseOptions = {
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest,
    cacheRoot,
  };

  await downloadTinyModel(baseOptions);
  /** 首次安装后的请求数 */
  const requestsAfterInstall = server.requests.length;
  /** 第二次结果 */
  const second = await downloadTinyModel(baseOptions);

  expect(second.status).toBe('skipped');
  expect(server.requests).toHaveLength(requestsAfterInstall);
  expect(second.manifest.totalBytes).toBe(manifest.totalBytes);
});

it('损坏版本会被重新安装并检查为 ready', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 旧夹具文件 */
  const oldFiles: FixtureFile[] = [{ name: 'model.onnx', content: 'old-broken-model' }];
  /** 旧清单 */
  const oldManifest = buildManifest(MODEL_KEY, VERSION, oldFiles);
  /** 旧版本目录 */
  const oldVersionDir = writeExistingVersion(cacheRoot, oldManifest, oldFiles);
  fs.writeFileSync(path.join(oldVersionDir, 'model.onnx'), 'short', 'utf8');
  expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION }).status).toBe('corrupt');

  /** 服务端内容表 */
  const bodies = toBodyMap(BASE_FILES);
  const server = await serve(BASE_FILES, bodies);
  /** 新清单 */
  const manifest = buildManifest(MODEL_KEY, VERSION, BASE_FILES);
  /** 重装结果 */
  const result = await downloadTinyModel({
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest,
    cacheRoot,
  });

  expect(result.status).toBe('installed');
  expect(inspectTinyModelCache({ cacheRoot, modelKey: MODEL_KEY, version: VERSION }).status).toBe('ready');
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});

it('force 为真时覆盖已就绪版本', async () => {
  /** 缓存根 */
  const cacheRoot = path.join(tempRoot, 'cache');
  /** 服务端内容表 */
  const bodies = toBodyMap(BASE_FILES);
  const server = await serve(BASE_FILES, bodies);
  /** 首次清单 */
  const firstManifest = buildManifest(MODEL_KEY, VERSION, BASE_FILES);

  await downloadTinyModel({
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest: firstManifest,
    cacheRoot,
  });

  /** 第二版夹具 */
  const upgraded: FixtureFile[] = [
    { name: 'model.onnx', content: 'model-bytes-002' },
    { name: 'tokenizer.json', content: 'tokenizer-bytes-002' },
  ];
  for (const file of upgraded) {
    bodies.set(`/files/${file.name}`, file.content);
  }
  /** 第二版清单 */
  const secondManifest = buildManifest(MODEL_KEY, VERSION, upgraded);
  /** 强制重装结果 */
  const result = await downloadTinyModel({
    modelKey: MODEL_KEY,
    version: VERSION,
    baseUrl: `${server.url}/files`,
    manifest: secondManifest,
    cacheRoot,
    force: true,
  });

  expect(result.status).toBe('installed');
  expect(fs.readFileSync(path.join(result.versionDir, 'model.onnx'), 'utf8')).toBe(upgraded[0].content);
  expect(server.requests).toHaveLength(4);
  expect(listStagingDirs(cacheRoot)).toEqual([]);
});
