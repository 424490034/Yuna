/**
 * @jest-environment node
 */
/**
 * Tiny 模型管理器验证与删除测试：就绪校验、损坏问题、删除幂等、空间回收与路径安全。
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { deleteTinyModelVersionManaged, verifyTinyModelVersion } from '../tinyModelManagerCore';
import { writeCorruptManagerVersion, writeManagerVersion } from './helpers/tinyModelManagerFixtures';

/** 测试模型键 */
const MODEL_KEY = 'lfm2.5-230m';

/** 测试模型版本 */
const MODEL_VERSION = '1.0.0';

/** 临时根目录 */
let tempRoot = '';

/** 缓存根 */
let cacheRoot = '';

beforeEach(() => {
  tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-tiny-manager-verify-'));
  cacheRoot = path.join(tempRoot, 'cache');
});

afterEach(() => {
  fs.rmSync(tempRoot, { recursive: true, force: true });
});

it('就绪版本验证无问题并返回磁盘占用', () => {
  writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  /** 验证结果 */
  const result = verifyTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  expect(result.status).toBe('ready');
  expect(result.ready).toBe(true);
  expect(result.issues).toEqual([]);
  expect(result.diskBytes).toBeGreaterThan(0);
  expect(result.manifest?.files).toHaveLength(2);
});

it('损坏清单验证返回明确问题', () => {
  writeCorruptManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  /** 验证结果 */
  const result = verifyTinyModelVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  expect(result.status).toBe('corrupt');
  expect(result.ready).toBe(false);
  expect(result.issues.length).toBeGreaterThan(0);
  expect(result.needsDownload).toBe(true);
});

it('删除版本后回收空间且重复删除保持幂等', () => {
  /** 版本目录 */
  const versionDir = writeManagerVersion({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  /** 首次删除结果 */
  const first = deleteTinyModelVersionManaged({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  expect(first.ok).toBe(true);
  expect(first.deleted).toBe(true);
  expect(first.reclaimedBytes).toBeGreaterThan(0);
  expect(fs.existsSync(versionDir)).toBe(false);

  /** 再次删除结果 */
  const again = deleteTinyModelVersionManaged({ cacheRoot, modelKey: MODEL_KEY, version: MODEL_VERSION });

  expect(again.ok).toBe(true);
  expect(again.deleted).toBe(false);
  expect(again.reason).toBe('missing');
  expect(again.reclaimedBytes).toBe(0);
});

it('非法版本路径删除被拒绝且不触碰缓存根外目录', () => {
  /** 缓存根外目录 */
  const outsideDir = path.join(tempRoot, 'outside');
  fs.mkdirSync(outsideDir, { recursive: true });

  /** 删除结果 */
  const result = deleteTinyModelVersionManaged({ cacheRoot, modelKey: MODEL_KEY, version: '..' });

  expect(result.ok).toBe(false);
  expect(result.deleted).toBe(false);
  expect(result.reason).toBe('invalid-path');
  expect(result.reclaimedBytes).toBe(0);
  expect(fs.existsSync(outsideDir)).toBe(true);
});
