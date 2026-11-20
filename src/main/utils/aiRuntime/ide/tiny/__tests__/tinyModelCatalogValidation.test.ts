/**
 * @jest-environment node
 */
/**
 * Tiny 模型目录校验测试：合法目录、重复条目、重复文件、字段缺失与路径安全。
 */

import { validateTinyModelCatalog } from '../tinyModelCatalogValidationCore';
import {
  CATALOG_MODEL_KEY,
  buildCatalog,
  buildCatalogEntry,
} from './helpers/tinyModelCatalogFixtures';

it('接受合法目录并归一化清单字段', () => {
  /** 校验结果 */
  const result = validateTinyModelCatalog(buildCatalog([buildCatalogEntry()]));

  expect(result.ok).toBe(true);
  expect(result.issues).toEqual([]);
  expect(result.catalog?.entries).toHaveLength(1);
  expect(result.catalog?.entries[0]).toMatchObject({
    key: CATALOG_MODEL_KEY,
    version: '1.0.0',
    displayName: 'Tiny Demo Model',
    license: 'Apache-2.0',
    sourceId: 'local-test-source',
  });
});

it('拒绝同一模型键与版本的重复条目', () => {
  /** 校验结果 */
  const result = validateTinyModelCatalog(
    buildCatalog([buildCatalogEntry(), buildCatalogEntry({ displayName: 'Duplicate' })]),
  );

  expect(result.ok).toBe(false);
  expect(result.catalog).toBeNull();
  expect(result.issues.some((issue) => issue.code === 'duplicate-entry')).toBe(true);
});

it('拒绝条目内重复文件与路径逃逸文件名', () => {
  /** 首条文件 */
  const first = buildCatalogEntry().files[0];
  /** 重复文件条目 */
  const duplicateFiles = buildCatalogEntry({ files: [first, first] });
  /** 路径逃逸文件条目 */
  const escapingFile = buildCatalogEntry({
    files: [{ ...first, name: '../escape.bin' }],
  });

  expect(validateTinyModelCatalog(buildCatalog([duplicateFiles])).issues[0]?.code).toBe('invalid-entry');
  expect(validateTinyModelCatalog(buildCatalog([escapingFile])).issues[0]?.code).toBe('invalid-entry');
});

it('拒绝缺失字段、非法摘要与总大小不一致', () => {
  /** 缺失显示名 */
  const missingName = buildCatalogEntry({ displayName: '   ' });
  /** 非法摘要 */
  const badHash = buildCatalogEntry({
    files: [{ ...buildCatalogEntry().files[0], sha256: 'not-a-hash' }],
  });
  /** 总大小不一致 */
  const badTotal = buildCatalogEntry({ totalBytes: 1 });

  expect(validateTinyModelCatalog(buildCatalog([missingName])).ok).toBe(false);
  expect(validateTinyModelCatalog(buildCatalog([badHash])).ok).toBe(false);
  expect(validateTinyModelCatalog(buildCatalog([badTotal])).ok).toBe(false);
});

it('拒绝非法模型键与版本路径段', () => {
  /** 非法模型键 */
  const badKey = buildCatalogEntry({ key: '../evil' });
  /** 非法版本 */
  const badVersion = buildCatalogEntry({ version: '..' });

  const keyResult = validateTinyModelCatalog(buildCatalog([badKey]));
  const versionResult = validateTinyModelCatalog(buildCatalog([badVersion]));

  expect(keyResult.ok).toBe(false);
  expect(keyResult.issues[0]?.path).toContain('entries[0].key');
  expect(versionResult.ok).toBe(false);
  expect(versionResult.issues[0]?.path).toContain('entries[0].version');
});

it('拒绝未知模式版本、空目录与非对象输入', () => {
  expect(validateTinyModelCatalog({ schemaVersion: 2, entries: [buildCatalogEntry()] }).ok).toBe(false);
  expect(validateTinyModelCatalog({ schemaVersion: 1, entries: [] }).ok).toBe(false);
  expect(validateTinyModelCatalog(null).ok).toBe(false);
  expect(validateTinyModelCatalog([]).ok).toBe(false);
});

it('拒绝非法的兼容版本区间', () => {
  /** 区间倒置条目 */
  const entry = buildCatalogEntry({
    minRuntimeVersion: '2.0.0',
    maxRuntimeVersion: '1.0.0',
  });

  /** 校验结果 */
  const result = validateTinyModelCatalog(buildCatalog([entry]));

  expect(result.ok).toBe(false);
  expect(result.issues[0]?.path).toContain('minRuntimeVersion');
});
