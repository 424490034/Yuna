/**
 * Tiny 模型目录测试夹具：构造合法目录条目、目录根与本地下载夹具文件。
 */

import type {
  TinyModelCatalog,
  TinyModelCatalogEntry,
  TinyModelCatalogFile,
} from '../../tinyModelCatalogTypes';
import { buildManifest, type FixtureFile } from './tinyModelDownloads';

/** 测试模型键 */
export const CATALOG_MODEL_KEY = 'tiny-demo';

/** 测试模型源标识 */
export const CATALOG_SOURCE_ID = 'local-test-source';

/** 默认夹具文件 */
export const CATALOG_FILES: FixtureFile[] = [
  { name: 'model.onnx', content: 'catalog-model-bytes-001' },
  { name: 'tokenizer.json', content: 'catalog-tokenizer-bytes-001' },
];

/**
 * 由夹具文件构造目录文件条目。
 * @param files 夹具文件
 * @returns 目录文件条目
 */
export function buildCatalogFiles(files: FixtureFile[] = CATALOG_FILES): TinyModelCatalogFile[] {
  /** 对应清单 */
  const manifest = buildManifest(CATALOG_MODEL_KEY, '1.0.0', files);
  return manifest.files.map((file) => ({
    name: file.name,
    bytes: file.bytes,
    sha256: file.sha256 ?? '',
  }));
}

/**
 * 构造一个合法目录版本条目。
 * @param overrides 需要覆盖的字段
 * @param files 夹具文件
 * @returns 目录版本条目
 */
export function buildCatalogEntry(
  overrides: Partial<TinyModelCatalogEntry> = {},
  files: FixtureFile[] = CATALOG_FILES,
): TinyModelCatalogEntry {
  /** 目录文件条目 */
  const entries = buildCatalogFiles(files);
  /** 文件总字节数 */
  const totalBytes = entries.reduce((sum, entry) => sum + entry.bytes, 0);
  return {
    key: CATALOG_MODEL_KEY,
    version: '1.0.0',
    displayName: 'Tiny Demo Model',
    totalBytes,
    files: entries,
    license: 'Apache-2.0',
    sourceId: CATALOG_SOURCE_ID,
    ...overrides,
  };
}

/**
 * 构造目录根对象。
 * @param entries 目录版本条目
 * @returns 目录根对象
 */
export function buildCatalog(entries: TinyModelCatalogEntry[]): TinyModelCatalog {
  return { schemaVersion: 1, entries };
}

/**
 * 构造版本条目，按给定版本与运行时兼容区间。
 * @param version 模型版本
 * @param minRuntimeVersion 最低运行时版本
 * @param maxRuntimeVersion 最高运行时版本
 * @returns 目录版本条目
 */
export function buildVersionedEntry(
  version: string,
  minRuntimeVersion?: string,
  maxRuntimeVersion?: string,
): TinyModelCatalogEntry {
  return buildCatalogEntry({
    version,
    minRuntimeVersion,
    maxRuntimeVersion,
  });
}
