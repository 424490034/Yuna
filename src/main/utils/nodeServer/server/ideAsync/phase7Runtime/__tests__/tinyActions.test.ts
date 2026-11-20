/**
 * @jest-environment node
 */
/**
 * Tiny 域动作测试 — 离线计划、本地来源下载、删除与路径安全。
 */

import fs from 'node:fs';
import path from 'node:path';

import {
  startTestHttpServer,
  type TestHttpServer,
} from '../../../../../aiRuntime/ide/downloads/__tests__/helpers/httpTestServer';
import {
  CATALOG_FILES,
  CATALOG_MODEL_KEY,
  CATALOG_SOURCE_ID,
  buildCatalog,
  buildCatalogEntry,
} from '../../../../../aiRuntime/ide/tiny/__tests__/helpers/tinyModelCatalogFixtures';
import {
  callFailure,
  callOk,
  makeTempDir,
  removeTempDir,
} from './helpers/rpcTestUtils';

/** 测试模型版本 */
const VERSION = '1.0.0';

/** 启动返回本地模型文件的测试服务器 */
async function serveCatalogFiles(): Promise<TestHttpServer> {
  return startTestHttpServer((request, response) => {
    /** 请求路径 */
    const url = request.url ?? '';
    /** 命中夹具文件 */
    const file = CATALOG_FILES.find((item) => url === `/tiny/${item.name}`);
    if (!file) {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'content-length': Buffer.byteLength(file.content) });
    response.end(file.content);
  });
}

describe('tiny 域动作', () => {
  jest.setTimeout(20_000);

  it('缺少目录或模型键时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-missing-');
    try {
      /** 合法目录 */
      const catalog = buildCatalog([buildCatalogEntry()]);
      await callFailure('tiny', 'plan', { cacheRoot: root }, 'invalid-payload');
      await callFailure('tiny', 'plan', { cacheRoot: root, catalog }, 'invalid-payload');
    } finally {
      removeTempDir(root);
    }
  });

  it('非法目录结构返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-catalog-');
    try {
      await callFailure(
        'tiny',
        'plan',
        {
          cacheRoot: root,
          catalog: { schemaVersion: 1, entries: [] },
          modelKey: CATALOG_MODEL_KEY,
        },
        'invalid-payload',
      );
    } finally {
      removeTempDir(root);
    }
  });

  it('默认离线生成安装计划', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-plan-');
    try {
      /** 合法目录 */
      const catalog = buildCatalog([buildCatalogEntry()]);
      /** 计划数据 */
      const data = await callOk('tiny', 'plan', {
        cacheRoot: root,
        catalog,
        modelKey: CATALOG_MODEL_KEY,
        version: VERSION,
      });
      expect(data.domain).toBe('tiny');
      /** 计划结果 */
      const plan = data.plan as {
        action: string;
        needsDownload: boolean;
        networkEnabled: boolean;
        sourceId: string | null;
      };
      expect(plan.action).toBe('install');
      expect(plan.needsDownload).toBe(true);
      expect(plan.networkEnabled).toBe(false);
      expect(plan.sourceId).toBe(CATALOG_SOURCE_ID);
    } finally {
      removeTempDir(root);
    }
  });

  it('未提供来源时下载返回 disabled', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-offline-');
    try {
      /** 合法目录 */
      const catalog = buildCatalog([buildCatalogEntry()]);
      await callFailure(
        'tiny',
        'download',
        { cacheRoot: root, catalog, modelKey: CATALOG_MODEL_KEY, version: VERSION },
        'disabled',
      );
    } finally {
      removeTempDir(root);
    }
  });

  it('来源地址非 HTTP(S) 时返回 invalid-payload', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-source-');
    try {
      /** 合法目录 */
      const catalog = buildCatalog([buildCatalogEntry()]);
      await callFailure(
        'tiny',
        'download',
        {
          cacheRoot: root,
          catalog,
          modelKey: CATALOG_MODEL_KEY,
          version: VERSION,
          sources: [{ id: CATALOG_SOURCE_ID, baseUrl: 'ftp://example.com/models' }],
        },
        'invalid-payload',
      );
    } finally {
      removeTempDir(root);
    }
  });

  it('从本地来源下载安装并可安全删除', async () => {
    /** 本地服务器 */
    const server = await serveCatalogFiles();
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-download-');
    try {
      /** 合法目录 */
      const catalog = buildCatalog([buildCatalogEntry()]);
      /** 下载数据 */
      const downloaded = await callOk('tiny', 'download', {
        cacheRoot: root,
        catalog,
        modelKey: CATALOG_MODEL_KEY,
        version: VERSION,
        sources: [{ id: CATALOG_SOURCE_ID, baseUrl: `${server.url}/tiny` }],
      });
      /** 下载结果 */
      const result = downloaded.result as { status: string; versionDir: string } | undefined;
      /** 版本目录 */
      const versionDir = path.join(root, CATALOG_MODEL_KEY, VERSION);
      expect(result?.status).toBe('installed');
      expect(result?.versionDir).toBe(versionDir);
      expect(fs.existsSync(path.join(versionDir, CATALOG_FILES[0].name))).toBe(true);

      /** 删除数据 */
      const deleted = await callOk('tiny', 'delete', {
        cacheRoot: root,
        modelKey: CATALOG_MODEL_KEY,
        version: VERSION,
      });
      /** 删除结果 */
      const deleteResult = deleted.result as { deleted: boolean; reclaimedBytes: number } | undefined;
      expect(deleteResult?.deleted).toBe(true);
      expect(deleteResult?.reclaimedBytes).toBeGreaterThan(0);
      expect(fs.existsSync(versionDir)).toBe(false);
    } finally {
      await server.close();
      removeTempDir(root);
    }
  });

  it('删除缺失版本返回未删除且非法模型键返回 unsafe-input', async () => {
    /** 临时根目录 */
    const root = makeTempDir('phase7-tiny-delete-');
    try {
      /** 缺失版本删除数据 */
      const missing = await callOk('tiny', 'delete', {
        cacheRoot: root,
        modelKey: CATALOG_MODEL_KEY,
        version: '9.9.9',
      });
      /** 缺失版本删除结果 */
      const missingResult = missing.result as { deleted: boolean; reason: string } | undefined;
      expect(missingResult?.deleted).toBe(false);
      expect(missingResult?.reason).toBe('missing');

      await callFailure(
        'tiny',
        'delete',
        { cacheRoot: root, modelKey: '../escape', version: VERSION },
        'unsafe-input',
      );
    } finally {
      removeTempDir(root);
    }
  });
});
