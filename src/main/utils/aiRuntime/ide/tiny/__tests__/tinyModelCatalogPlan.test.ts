/**
 * @jest-environment node
 */
/**
 * Tiny 模型目录计划测试：目录条目与既有管理器计划整合为 none/install/upgrade/blocked。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createTinyModelCatalogPlan } from '../tinyModelCatalogCore';
import {
  CATALOG_MODEL_KEY,
  buildCatalog,
  buildVersionedEntry,
} from './helpers/tinyModelCatalogFixtures';
import { writeManagerVersion } from './helpers/tinyModelManagerFixtures';

/** 临时根目录 */
let tempRoot = '';
/** 缓存根 */
let cacheRoot = '';
/** 目录夹具 */
const catalog = buildCatalog([
  buildVersionedEntry('1.0.0'),
  buildVersionedEntry('2.0.0'),
]);

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-catalog-plan-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('目标目录版本已就绪时计划为 none', () => {
  writeManagerVersion({ cacheRoot, modelKey: CATALOG_MODEL_KEY, version: '1.0.0' });

  /** 计划结果 */
  const plan = createTinyModelCatalogPlan({
    catalog,
    cacheRoot,
    modelKey: CATALOG_MODEL_KEY,
    version: '1.0.0',
  });

  expect(plan.action).toBe('none');
  expect(plan.entry?.version).toBe('1.0.0');
  expect(plan.displayName).toBe('Tiny Demo Model');
  expect(plan.sourceId).toBe('local-test-source');
  expect(plan.needsDownload).toBe(false);
});

it('无任何已安装版本时生成安装计划', () => {
  /** 计划结果 */
  const plan = createTinyModelCatalogPlan({
    catalog,
    cacheRoot,
    modelKey: CATALOG_MODEL_KEY,
    version: '2.0.0',
  });

  expect(plan.action).toBe('install');
  expect(plan.needsDownload).toBe(true);
  expect(plan.networkRequired).toBe(true);
  expect(plan.target).toBeNull();
  expect(plan.catalogReason).toBeNull();
});

it('存在旧版本时生成升级计划并记录来源版本', () => {
  writeManagerVersion({ cacheRoot, modelKey: CATALOG_MODEL_KEY, version: '1.0.0' });

  /** 计划结果 */
  const plan = createTinyModelCatalogPlan({
    catalog,
    cacheRoot,
    modelKey: CATALOG_MODEL_KEY,
    version: '2.0.0',
  });

  expect(plan.action).toBe('upgrade');
  expect(plan.upgradeFrom).toBe('1.0.0');
  expect(plan.installedVersions).toEqual(['1.0.0']);
  expect(plan.needsDownload).toBe(true);
});

it('未指定版本时按兼容选择最高版本并生成计划', () => {
  /** 计划结果 */
  const plan = createTinyModelCatalogPlan({
    catalog,
    cacheRoot,
    modelKey: CATALOG_MODEL_KEY,
    runtimeVersion: '1.0.0',
  });

  expect(plan.entry?.version).toBe('2.0.0');
  expect(plan.targetVersion).toBe('2.0.0');
  expect(plan.action).toBe('install');
});

it('目录中缺少目标条目时阻断并说明原因', () => {
  /** 计划结果 */
  const plan = createTinyModelCatalogPlan({
    catalog,
    cacheRoot,
    modelKey: CATALOG_MODEL_KEY,
    version: '9.9.9',
  });

  expect(plan.action).toBe('blocked');
  expect(plan.entry).toBeNull();
  expect(plan.needsDownload).toBe(false);
  expect(plan.catalogReason).toContain('9.9.9');
});
