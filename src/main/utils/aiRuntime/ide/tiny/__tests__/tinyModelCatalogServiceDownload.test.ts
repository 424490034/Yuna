/**
 * @jest-environment node
 */
/**
 * Tiny 模型目录服务下载测试：本地 HTTP 来源、就绪跳过、损坏重装与缺失文件失败。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { startTestHttpServer, type TestHttpServer } from '../../downloads/__tests__/helpers/httpTestServer';
import { inspectTinyModelCache } from '../tinyModelCacheInspectCore';
import { createTinyModelCatalogService } from '../tinyModelCatalogServiceCore';
import {
  CATALOG_FILES,
  CATALOG_MODEL_KEY,
  CATALOG_SOURCE_ID,
  buildCatalog,
  buildCatalogEntry,
} from './helpers/tinyModelCatalogFixtures';
import { writeExistingVersion } from './helpers/tinyModelDownloads';

/** 模型版本 */
const VERSION = '1.0.0';

/** 临时根目录 */
let tempRoot = '';
/** 缓存根 */
let cacheRoot = '';
/** 已启动的测试服务器 */
const servers: TestHttpServer[] = [];

/**
 * 启动并登记本地来源服务器。
 * @param bodies 路径到响应内容的映射
 * @returns 测试服务器
 */
async function serve(bodies: Map<string, string>): Promise<TestHttpServer> {
  /** 本地测试服务器 */
  const server = await startTestHttpServer((request, response) => {
    /** 响应内容 */
    const body = bodies.get(request.url ?? '');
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

/**
 * 构造本地来源内容映射。
 * @returns 路径到内容的映射
 */
function buildBodies(): Map<string, string> {
  return new Map(CATALOG_FILES.map((file) => [`/tiny/${file.name}`, file.content]));
}

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-catalog-download-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(async () => {
  for (const server of servers.splice(0)) {
    await server.close();
  }
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('从本地来源下载目录条目并安装为就绪版本', async () => {
  /** 本地服务器 */
  const server = await serve(buildBodies());
  /** 目录 */
  const catalog = buildCatalog([buildCatalogEntry()]);
  /** 目录服务 */
  const service = createTinyModelCatalogService({
    cacheRoot,
    catalog,
    sources: [{ id: CATALOG_SOURCE_ID, baseUrl: `${server.url}/tiny` }],
  });

  /** 下载结果 */
  const result = await service.download({ modelKey: CATALOG_MODEL_KEY, version: VERSION });
  /** 缓存检查结果 */
  const inspection = inspectTinyModelCache({ cacheRoot, modelKey: CATALOG_MODEL_KEY, version: VERSION });

  expect(result.status).toBe('installed');
  expect(result.versionDir).toBe(path.join(cacheRoot, CATALOG_MODEL_KEY, VERSION));
  expect(inspection.status).toBe('ready');
  expect(server.requests).toHaveLength(2);
});

it('已就绪版本再次下载时跳过且不新增请求', async () => {
  /** 本地服务器 */
  const server = await serve(buildBodies());
  /** 目录服务 */
  const service = createTinyModelCatalogService({
    cacheRoot,
    catalog: buildCatalog([buildCatalogEntry()]),
    sources: [{ id: CATALOG_SOURCE_ID, baseUrl: `${server.url}/tiny` }],
  });

  await service.download({ modelKey: CATALOG_MODEL_KEY, version: VERSION });
  /** 首次请求数 */
  const firstRequests = server.requests.length;
  /** 第二次结果 */
  const second = await service.download({ modelKey: CATALOG_MODEL_KEY, version: VERSION });

  expect(second.status).toBe('skipped');
  expect(server.requests).toHaveLength(firstRequests);
});

it('损坏版本从本地来源重装后恢复就绪', async () => {
  /** 既有版本目录 */
  const existingDir = writeExistingVersion(
    cacheRoot,
    {
      schemaVersion: 1,
      key: CATALOG_MODEL_KEY,
      version: VERSION,
      files: [{ name: 'model.onnx', bytes: 3 }],
      totalBytes: 3,
    },
    [{ name: 'model.onnx', content: 'bad' }],
  );
  fs.writeFileSync(path.join(existingDir, 'model.onnx'), 'x', 'utf8');

  /** 本地服务器 */
  const server = await serve(buildBodies());
  /** 目录服务 */
  const service = createTinyModelCatalogService({
    cacheRoot,
    catalog: buildCatalog([buildCatalogEntry()]),
    sources: [{ id: CATALOG_SOURCE_ID, baseUrl: `${server.url}/tiny` }],
  });

  /** 重装结果 */
  const result = await service.download({ modelKey: CATALOG_MODEL_KEY, version: VERSION });
  /** 缓存检查结果 */
  const inspection = inspectTinyModelCache({ cacheRoot, modelKey: CATALOG_MODEL_KEY, version: VERSION });

  expect(result.status).toBe('installed');
  expect(inspection.status).toBe('ready');
  expect(inspection.totalBytes).toBe(buildCatalogEntry().totalBytes);
});

it('本地来源缺失文件时下载失败且不留下暂存目录', async () => {
  /** 缺少清单首个文件的来源 */
  const bodies = buildBodies();
  bodies.delete(`/tiny/${CATALOG_FILES[0].name}`);
  /** 本地服务器 */
  const server = await serve(bodies);
  /** 目录服务 */
  const service = createTinyModelCatalogService({
    cacheRoot,
    catalog: buildCatalog([buildCatalogEntry()]),
    sources: [{ id: CATALOG_SOURCE_ID, baseUrl: `${server.url}/tiny` }],
  });

  await expect(
    service.download({ modelKey: CATALOG_MODEL_KEY, version: VERSION }),
  ).rejects.toMatchObject({ name: 'DownloadError', code: 'http-error' });
  expect(
    fs.existsSync(path.join(cacheRoot, CATALOG_MODEL_KEY, VERSION)),
  ).toBe(false);
});
