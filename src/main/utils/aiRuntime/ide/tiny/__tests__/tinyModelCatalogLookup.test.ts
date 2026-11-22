/**
 * @jest-environment node
 */
/**
 * Tiny 模型目录查询测试：按模型键/版本查找、排序与运行时兼容版本选择。
 */

import {
  compareTinyModelVersions,
  findTinyModelCatalogEntry,
  listTinyModelCatalogEntries,
  selectCompatibleTinyModelVersion,
} from '../tinyModelCatalogCore';
import {
  CATALOG_MODEL_KEY,
  buildCatalog,
  buildVersionedEntry,
} from './helpers/tinyModelCatalogFixtures';

/** 目录夹具 */
const catalog = buildCatalog([
  buildVersionedEntry('1.0.0'),
  buildVersionedEntry('1.5.0', '1.0.0', '1.9.9'),
  buildVersionedEntry('2.0.0', '2.0.0'),
  buildVersionedEntry('3.0.0', '3.0.0'),
]);

it('按模型键与版本精确查找条目', () => {
  expect(findTinyModelCatalogEntry(catalog, CATALOG_MODEL_KEY, '1.5.0')?.version).toBe('1.5.0');
  expect(findTinyModelCatalogEntry(catalog, CATALOG_MODEL_KEY, '9.9.9')).toBeNull();
  expect(findTinyModelCatalogEntry(catalog, 'missing-model', '1.0.0')).toBeNull();
});

it('列出模型条目并按版本倒序排列', () => {
  /** 条目列表 */
  const entries = listTinyModelCatalogEntries(catalog, CATALOG_MODEL_KEY);

  expect(entries.map((entry) => entry.version)).toEqual(['3.0.0', '2.0.0', '1.5.0', '1.0.0']);
  expect(listTinyModelCatalogEntries(catalog, 'missing-model')).toEqual([]);
});

it('无运行时约束时选择最高非弃用版本', () => {
  /** 选择结果 */
  const selection = selectCompatibleTinyModelVersion(catalog, { modelKey: CATALOG_MODEL_KEY });

  expect(selection.entry?.version).toBe('3.0.0');
  expect(selection.reason).toBeNull();
  expect(selection.compatibleVersions).toEqual(['3.0.0', '2.0.0', '1.5.0', '1.0.0']);
});

it('按运行时版本过滤不兼容区间并选择最高兼容版本', () => {
  /** 选择结果 */
  const selection = selectCompatibleTinyModelVersion(catalog, {
    modelKey: CATALOG_MODEL_KEY,
    runtimeVersion: '1.6.0',
  });

  expect(selection.entry?.version).toBe('1.5.0');
  expect(selection.compatibleVersions).toEqual(['1.5.0', '1.0.0']);
});

it('按请求版本选择并在不兼容时说明原因', () => {
  /** 可兼容请求 */
  const compatible = selectCompatibleTinyModelVersion(catalog, {
    modelKey: CATALOG_MODEL_KEY,
    version: '1.5.0',
    runtimeVersion: '1.6.0',
  });
  /** 不兼容请求 */
  const incompatible = selectCompatibleTinyModelVersion(catalog, {
    modelKey: CATALOG_MODEL_KEY,
    version: '2.0.0',
    runtimeVersion: '1.6.0',
  });

  expect(compatible.entry?.version).toBe('1.5.0');
  expect(incompatible.entry).toBeNull();
  expect(incompatible.reason).toContain('不兼容');
});

it('默认忽略弃用版本，显式允许时才选择', () => {
  /** 含弃用版本的目录 */
  const deprecatedCatalog = buildCatalog([
    buildVersionedEntry('1.0.0'),
    buildVersionedEntry('2.0.0', undefined, undefined),
  ]);
  deprecatedCatalog.entries[1].deprecated = true;

  /** 默认选择 */
  const selection = selectCompatibleTinyModelVersion(deprecatedCatalog, { modelKey: CATALOG_MODEL_KEY });
  /** 允许弃用后的选择 */
  const allowed = selectCompatibleTinyModelVersion(deprecatedCatalog, {
    modelKey: CATALOG_MODEL_KEY,
    allowDeprecated: true,
  });

  expect(selection.entry?.version).toBe('1.0.0');
  expect(allowed.entry?.version).toBe('2.0.0');
});

it('版本比较支持数字段与预发布后缀', () => {
  expect(compareTinyModelVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
  expect(compareTinyModelVersions('2.0.0', '2.0.0')).toBe(0);
  expect(compareTinyModelVersions('2.0.0-beta.1', '2.0.0')).toBeLessThan(0);
});
