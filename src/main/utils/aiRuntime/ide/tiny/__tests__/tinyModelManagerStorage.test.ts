/**
 * @jest-environment node
 */
/**
 * Tiny 模型管理器存储测试：残留清理、版本保留、空根、年龄过滤与安全枚举。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  cleanupTinyModelStaleDirs,
  computeTinyModelDirBytes,
  enumerateTinyModelVersionDirs,
} from '../tinyModelManagerStorageCore';
import { writeManagerVersion, writeStaleManagerDir } from './helpers/tinyModelManagerFixtures';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';

/** 临时根目录 */
let tempRoot = '';

/** 缓存根 */
let cacheRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-manager-storage-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('空缓存根清理与枚举均为空且不报错', () => {
  /** 清理结果 */
  const cleaned = cleanupTinyModelStaleDirs({ cacheRoot });

  expect(cleaned.removed).toEqual([]);
  expect(cleaned.failures).toEqual([]);
  expect(cleaned.reclaimedBytes).toBe(0);
  expect(enumerateTinyModelVersionDirs(cacheRoot)).toEqual([]);
});

it('清理暂存与备份目录并保留真实版本', () => {
  /** 版本目录 */
  const versionDir = writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });
  /** 模型目录 */
  const modelDir = path.join(cacheRoot, MODEL_KEY);
  /** 暂存残留目录 */
  const stagingDir = writeStaleManagerDir({ modelDir, name: '.staging-1.0.0-abc' });
  /** 备份残留目录 */
  const backupDir = writeStaleManagerDir({ modelDir, name: '1.0.0.bak-abc' });

  /** 清理结果 */
  const cleaned = cleanupTinyModelStaleDirs({ cacheRoot });

  expect(cleaned.failures).toEqual([]);
  expect(cleaned.removed).toHaveLength(2);
  expect(cleaned.reclaimedBytes).toBeGreaterThan(0);
  expect(fs.existsSync(stagingDir)).toBe(false);
  expect(fs.existsSync(backupDir)).toBe(false);
  expect(fs.existsSync(versionDir)).toBe(true);
});

it('年龄阈值未到时不清理新鲜残留目录', () => {
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });
  /** 模型目录 */
  const modelDir = path.join(cacheRoot, MODEL_KEY);
  /** 新鲜残留目录 */
  const stagingDir = writeStaleManagerDir({ modelDir, name: '.staging-1.0.0-abc' });

  /** 按较大年龄阈值清理 */
  const skipped = cleanupTinyModelStaleDirs({ cacheRoot, olderThanMs: 60_000 });
  expect(skipped.removed).toEqual([]);
  expect(fs.existsSync(stagingDir)).toBe(true);

  /** 允许清理全部残留 */
  const cleaned = cleanupTinyModelStaleDirs({ cacheRoot });
  expect(cleaned.removed).toHaveLength(1);
  expect(fs.existsSync(stagingDir)).toBe(false);
});

it('枚举跳过非法名称与残留目录并统计目录字节数', () => {
  /** 版本目录 */
  const versionDir = writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: '1.0.0' });
  /** 模型目录 */
  const modelDir = path.join(cacheRoot, MODEL_KEY);
  writeStaleManagerDir({ modelDir, name: '.staging-1.0.0-abc' });
  writeStaleManagerDir({ modelDir, name: 'bad name' });

  /** 版本引用 */
  const refs = enumerateTinyModelVersionDirs(cacheRoot);

  expect(refs).toEqual([{ modelKey: MODEL_KEY, version: '1.0.0', versionDir }]);
  expect(computeTinyModelDirBytes(versionDir)).toBeGreaterThan(0);
  expect(computeTinyModelDirBytes(path.join(cacheRoot, 'missing'))).toBe(0);
});
