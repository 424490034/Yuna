/**
 * @jest-environment node
 */
/**
 * Tiny 模型目录服务测试：组装校验、列表/获取、解析来源、默认离线与损坏条目计划。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTinyModelCatalogService } from '../tinyModelCatalogServiceCore';
import {
  CATALOG_MODEL_KEY,
  CATALOG_SOURCE_ID,
  buildCatalog,
  buildVersionedEntry,
} from './helpers/tinyModelCatalogFixtures';
import { writeCorruptManagerVersion } from './helpers/tinyModelManagerFixtures';

/** 临时根目录 */
let tempRoot = '';
/** 缓存根 */
let cacheRoot = '';

/** 目录夹具 */
const catalog = buildCatalog([
  buildVersionedEntry('1.0.0'),
  buildVersionedEntry('2.0.0', '2.0.0'),
]);

/** 来源夹具 */
const sources = [{ id: CATALOG_SOURCE_ID, baseUrl: 'http://127.0.0.1:9/tiny' }];

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-catalog-service-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('服务列出全部目录条目并按版本获取', () => {
  /** 目录服务 */
  const service = createTinyModelCatalogService({ cacheRoot, catalog, sources });

  expect(service.list().map((entry) => entry.version)).toEqual(['2.0.0', '1.0.0']);
  expect(service.get({ modelKey: CATALOG_MODEL_KEY })?.version).toBe('2.0.0');
  expect(service.get({ modelKey: CATALOG_MODEL_KEY, version: '1.0.0' })?.version).toBe('1.0.0');
  expect(service.get({ modelKey: CATALOG_MODEL_KEY, version: '9.9.9' })).toBeNull();
  expect(service.get({ modelKey: 'missing-model' })).toBeNull();
});

it('按运行时版本获取兼容条目', () => {
  /** 目录服务 */
  const service = createTinyModelCatalogService({ cacheRoot, catalog, sources });
  /** 兼容选择 */
  const entry = service.get({ modelKey: CATALOG_MODEL_KEY, runtimeVersion: '1.5.0' });

  expect(entry?.version).toBe('1.0.0');
});

it('非法目录与非法来源在创建服务时被拒绝', () => {
  /** 非法模型键目录 */
  const badCatalog = buildCatalog([buildVersionedEntry('1.0.0')]);
  badCatalog.entries[0].key = '../evil';
  /** 重复来源 */
  const duplicatedSources = [sources[0], { ...sources[0] }];

  expect(() => createTinyModelCatalogService({ cacheRoot, catalog: badCatalog })).toThrow(
    expect.objectContaining({ code: 'invalid-catalog' }),
  );
  expect(() =>
    createTinyModelCatalogService({ cacheRoot, catalog, sources: duplicatedSources }),
  ).toThrow(expect.objectContaining({ code: 'invalid-source' }));
  expect(() =>
    createTinyModelCatalogService({
      cacheRoot,
      catalog,
      sources: [{ id: CATALOG_SOURCE_ID, baseUrl: 'file:///tmp/models' }],
    }),
  ).toThrow(expect.objectContaining({ code: 'invalid-source' }));
});

it('解析条目时仅在调用方提供来源后才允许联网', () => {
  /** 无来源服务 */
  const offline = createTinyModelCatalogService({ cacheRoot, catalog });
  /** 有来源服务 */
  const online = createTinyModelCatalogService({ cacheRoot, catalog, sources });

  const offlineResolved = offline.resolve({ modelKey: CATALOG_MODEL_KEY });
  const onlineResolved = online.resolve({ modelKey: CATALOG_MODEL_KEY });

  expect(offlineResolved?.source).toBeNull();
  expect(offlineResolved?.networkAllowed).toBe(false);
  expect(onlineResolved?.source).toEqual(sources[0]);
  expect(onlineResolved?.networkAllowed).toBe(true);
  expect(onlineResolved?.manifest.files).toHaveLength(2);
});

it('目标版本损坏时计划为重装并保留目录信息', () => {
  writeCorruptManagerVersion({ cacheRoot, modelKey: CATALOG_MODEL_KEY, version: '1.0.0' });
  /** 目录服务 */
  const service = createTinyModelCatalogService({ cacheRoot, catalog, sources });

  /** 计划结果 */
  const plan = service.plan({ modelKey: CATALOG_MODEL_KEY, version: '1.0.0' });

  expect(plan.action).toBe('reinstall');
  expect(plan.targetStatus).toBe('corrupt');
  expect(plan.entry?.version).toBe('1.0.0');
  expect(plan.needsDownload).toBe(true);
});

it('默认离线且缺少来源时拒绝下载且不发起联网', async () => {
  /** 目录服务 */
  const service = createTinyModelCatalogService({ cacheRoot, catalog });

  await expect(service.download({ modelKey: CATALOG_MODEL_KEY, version: '1.0.0' })).rejects.toMatchObject({
    code: 'no-source',
  });
});

it('目录中缺少下载条目时拒绝并返回未知模型错误', async () => {
  /** 目录服务 */
  const service = createTinyModelCatalogService({ cacheRoot, catalog, sources });

  await expect(service.download({ modelKey: 'missing-model' })).rejects.toMatchObject({
    code: 'unknown-model',
  });
  await expect(
    service.download({ modelKey: CATALOG_MODEL_KEY, version: '9.9.9' }),
  ).rejects.toMatchObject({ code: 'unknown-version' });
});
